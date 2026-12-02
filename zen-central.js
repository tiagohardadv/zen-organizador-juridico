/* ZEN — Fundação da Central compartilhada e ativação de dispositivos.
   Etapa 1: estrutura da pasta, manifesto, convites e solicitações de autorização.
   Ainda não sincroniza tarefas nem substitui a autenticação local. */
(function () {
  "use strict";

  const DB = "zen_central_device_v1";
  const STORE = "handles";
  const VERSION = 1;
  const ROOT = "ZEN_CENTRAL";
  let directory = null;
  let currentUser = null;
  let busy = false;

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function current() {
    try { return window.ZEN_AUTH && ZEN_AUTH.getCurrentUser ? ZEN_AUTH.getCurrentUser() : null; }
    catch (_) { return null; }
  }
  function isAdmin() {
    try { return !!(window.ZEN_AUTH && ZEN_AUTH.isAdmin && ZEN_AUTH.isAdmin()); }
    catch (_) { return false; }
  }
  function id() {
    return "PC-" + Array.from(crypto.getRandomValues(new Uint8Array(8))).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Não foi possível abrir o armazenamento da central."));
    });
  }
  async function saveHandle(handle,deviceId) {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,"readwrite");
      tx.objectStore(STORE).put({key:"central",handle,deviceId:deviceId||null,centralKey:centralKey||null});
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
    });
  }
  async function loadHandle() {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const req=db.transaction(STORE,"readonly").objectStore(STORE).get("central");
      req.onsuccess=()=>{const value=req.result||null;if(value&&value.centralKey)centralKey=value.centralKey;resolve(value);};
      req.onerror=()=>reject(req.error);
    });
  }
  function b64(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }
  function fromB64(value) {
    return Uint8Array.from(atob(value), c => c.charCodeAt(0));
  }
  async function sha256(value) {
    return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
  }
  async function readJson(dir, name) {
    const file=await (await dir.getFileHandle(name)).getFile(),value=JSON.parse(await file.text());
    return value&&value.format===CENTRAL_ENVELOPE?decryptCentralJson(name,value):value;
  }
  async function writeJson(dir,name,value) {
    const payload=centralKey?await encryptCentralJson(name,value):value;
    const file=await dir.getFileHandle(name,{create:true}),w=await file.createWritable();
    await w.write(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));await w.close();
  }
  async function ensureDir(parent, name) {
    return parent.getDirectoryHandle(name, { create: true });
  }
  async function buildStructure(root) {
    const dirs = ["CENTRAL", "ADMIN", "ADMIN/DISPOSITIVOS", "OPERACOES", "DADOS", "DADOS/tarefas", "DADOS/lembretes", "DADOS/tipos-pecas", "DADOS/compartilhamentos", "HISTORICO", "CONFLITOS", "BACKUPS"];
    for (const path of dirs) {
      let node = root;
      for (const part of path.split("/")) node = await ensureDir(node, part);
    }
  }

  let centralKey = null;
  const SECURITY_FILE = "seguranca.json";
  const CENTRAL_ENVELOPE = "ZEN-CENTRAL-ENCRYPTED";
  async function deriveCentralKey(password, salt) {
    const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function rawReadJson(dir,name) {
    const file=await (await dir.getFileHandle(name)).getFile();
    return JSON.parse(await file.text());
  }
  async function rawWriteJson(dir,name,value) {
    const file=await dir.getFileHandle(name,{create:true}),w=await file.createWritable();
    await w.write(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));await w.close();
  }
  async function makeSecurityRecord(password,centralId) {
    if(typeof password!=="string"||password.length<12)throw new Error("A senha da Central deve ter pelo menos 12 caracteres.");
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await deriveCentralKey(password,salt);
    const check=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode("ZEN-CENTRAL-KEY-CHECK|"+centralId)},key,encoder.encode("ZEN-CENTRAL-UNLOCKED|"+centralId));
    centralKey=key;
    return {format:"ZEN-CENTRAL-SECURITY",version:1,centralId,kdf:"PBKDF2-SHA-256",iterations:310000,algorithm:"AES-256-GCM",salt:b64(salt),iv:b64(iv),check:b64(new Uint8Array(check)),createdAt:new Date().toISOString()};
  }
  async function unlockWithPassword(record,password) {
    if(!record||record.format!=="ZEN-CENTRAL-SECURITY"||record.version!==1||record.kdf!=="PBKDF2-SHA-256"||record.algorithm!=="AES-256-GCM"||!record.centralId||record.iterations!==310000)throw new Error("Arquivo de segurança da Central inválido ou incompatível.");
    const key=await deriveCentralKey(password,fromB64(record.salt));
    try {
      const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(record.iv),additionalData:encoder.encode("ZEN-CENTRAL-KEY-CHECK|"+record.centralId)},key,fromB64(record.check));
      if(decoder.decode(plain)!=="ZEN-CENTRAL-UNLOCKED|"+record.centralId)throw new Error("Senha inválida.");
    } catch(_) { throw new Error("Senha da Central incorreta."); }
    centralKey=key;
    return key;
  }
  async function encryptCentralJson(name,value) {
    if(!centralKey)return value;
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=encoder.encode("ZEN-CENTRAL-FILE|"+name);
    const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},centralKey,encoder.encode(JSON.stringify(value,null,2)));
    return {format:CENTRAL_ENVELOPE,version:1,algorithm:"AES-256-GCM",iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))};
  }
  async function decryptCentralJson(name,envelope) {
    if(!centralKey)throw new Error("A Central está bloqueada. Informe a senha de segurança.");
    if(!envelope||envelope.format!==CENTRAL_ENVELOPE||envelope.version!==1||envelope.algorithm!=="AES-256-GCM")throw new Error("Arquivo criptografado da Central inválido.");
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(envelope.iv),additionalData:encoder.encode("ZEN-CENTRAL-FILE|"+name)},centralKey,fromB64(envelope.ciphertext));
    return JSON.parse(decoder.decode(plain));
  }
  async function migrateJsonFiles(dir) {
    for await(const [name,entry] of dir.entries()) {
      if(entry.kind==="directory"){await migrateJsonFiles(entry);continue;}
      if(entry.kind!=="file"||!name.toLowerCase().endsWith(".json")||name===SECURITY_FILE)continue;
      const raw=await rawReadJson(dir,name);
      if(raw&&raw.format===CENTRAL_ENVELOPE)continue;
      await writeJson(dir,name,raw);
    }
  }
  async function saveCentralAuthorization(handle,deviceId) {
    await saveHandle(handle,deviceId);
  }
  async function askNewCentralPassword() {
    const pass=prompt("Defina a senha de segurança da Central ZEN (mínimo de 12 caracteres). Ela será necessária para conectar novos computadores:");
    if(pass===null)return null;
    if(pass.length<12)throw new Error("A senha deve ter pelo menos 12 caracteres.");
    const confirmPass=prompt("Confirme a senha de segurança da Central:");
    if(confirmPass===null)return null;
    if(pass!==confirmPass)throw new Error("As senhas não conferem.");
    return pass;
  }
  async function createNewCentral() {
    if(!window.showDirectoryPicker)throw new Error("Utilize Chrome ou Edge atualizado para selecionar a pasta.");
    const parent=await window.showDirectoryPicker({id:"zen-central-root",mode:"readwrite"});
    const root=await parent.getDirectoryHandle(ROOT,{create:true});
    const central=await root.getDirectoryHandle("CENTRAL",{create:true});
    for await(const [existingName] of central.entries())throw new Error("A pasta selecionada já contém arquivos na área CENTRAL. Escolha outra pasta ou use Conectar-se a uma Central.");
    await buildStructure(root);
    const centralId="ZEN-"+crypto.randomUUID(),now=new Date().toISOString();
    const password=await askNewCentralPassword();if(password===null)return false;
    const security=await makeSecurityRecord(password,centralId);
    await unlockWithPassword(security,password);
    await rawWriteJson(central,SECURITY_FILE,security);
    await writeJson(central,"identificacao.json",{product:"ZEN",schemaVersion:2,centralId,createdAt:now,storageModel:"google-drive-synced-folder",operationModel:"append-only-per-device",encryption:"AES-256-GCM"});
    await writeJson(central,"configuracao.json",{schemaVersion:2,syncIntervalSeconds:10,hybridRecords:true,administratorUserId:null,createdAt:now,encryption:"AES-256-GCM"});
    const admin=await root.getDirectoryHandle("ADMIN");
    await writeJson(admin,"dispositivos.json",{schemaVersion:2,devices:[]});
    await writeJson(admin,"usuarios.json",{schemaVersion:3,updatedAt:now,users:[]});
    directory=root;await saveCentralAuthorization(root,null);
    await ensureLocalDeviceIdentity({centralId});
    renderStatus("Nova Central criada e protegida por senha. Cadastre o primeiro administrador.");
    return true;
  }
  async function connectCentral() {
    if(!window.showDirectoryPicker)throw new Error("Utilize Chrome ou Edge atualizado para selecionar a pasta.");
    const selected=await window.showDirectoryPicker({id:"zen-central-root",mode:"readwrite"});
    let root=selected;
    try { await selected.getDirectoryHandle("CENTRAL"); }
    catch(_) { root=await selected.getDirectoryHandle(ROOT); }
    const central=await root.getDirectoryHandle("CENTRAL");
    const previous=await loadHandle();
    let sameSavedFolder=false;
    if(previous&&previous.handle&&previous.centralKey){try{sameSavedFolder=await previous.handle.isSameEntry(root);}catch(_){}}
    if(sameSavedFolder)centralKey=previous.centralKey;
    let security=null,manifest=null;
    try { security=await rawReadJson(central,SECURITY_FILE); } catch(_) {}
    if(security) {
      if(!sameSavedFolder){const pass=prompt("Informe a senha de segurança desta Central ZEN:");if(pass===null)return false;await unlockWithPassword(security,pass);}
    } else {
      manifest=await rawReadJson(central,"identificacao.json");
      if(!manifest||manifest.product!=="ZEN"||!manifest.centralId)throw new Error("A pasta selecionada não contém uma Central ZEN válida.");
      if(!confirm("Esta Central foi criada por uma versão anterior. O ZEN converterá os arquivos JSON existentes para criptografia, preservando a estrutura e os dados. Antes de continuar, faça uma cópia independente da pasta ZEN_CENTRAL. Deseja prosseguir?"))return false;
      const pass=await askNewCentralPassword();if(pass===null)return false;
      security=await makeSecurityRecord(pass,manifest.centralId);
      await rawWriteJson(central,SECURITY_FILE,security);
    }
    directory=root;
    await migrateJsonFiles(root);
    manifest=await readJson(central,"identificacao.json");
    await ensureLocalDeviceIdentity(manifest);
    const saved=await loadHandle();
    await saveHandle(root,saved&&saved.deviceId?saved.deviceId:null);
    const admin=await directory.getDirectoryHandle("ADMIN");
    let usersFile=null;try{usersFile=await readJson(admin,"usuarios.json");}catch(_){}
    let records=usersFile&&Array.isArray(usersFile.users)?usersFile.users:[];
    if(records.length&&!records[0].passwordHash) {
      const local=window.ZEN_AUTH&&ZEN_AUTH.exportCredentialRecords?ZEN_AUTH.exportCredentialRecords():[];
      const publicIds=new Map(records.map(u=>[u.id,u.username]));
      if(local.length&&local.every(u=>publicIds.get(u.id)===u.username)&&local.some(u=>u.active&&u.role==="admin")) {
        records=local;
        await writeJson(admin,"usuarios.json",{schemaVersion:3,updatedAt:new Date().toISOString(),users:records});
      } else {
        throw new Error("Central conectada e criptografada. Para liberar o login neste computador, abra o ZEN no computador administrador uma vez para publicar a base de usuários atualizada e depois conecte novamente.");
      }
    }
    if(records.length&&window.ZEN_AUTH&&ZEN_AUTH.importCentralUsers){ZEN_AUTH.importCentralUsers(records);localStorage.setItem("zen_central_users_rev_"+manifest.centralId,String(usersFile.updatedAt||""));}
    const config=await readJson(central,"configuracao.json");
    if(!records.length&&config.administratorUserId)throw new Error("A Central ainda não recebeu a base criptografada de usuários. Abra o computador administrador e conecte novamente.");
    renderStatus("Central conectada e desbloqueada. Este computador foi registrado automaticamente.");
    return {connected:true,users:records};
  }
  async function restoreLocalCentral() {
    const saved=await loadHandle();
    if(!saved||!saved.handle||!saved.centralKey)return false;
    directory=saved.handle;centralKey=saved.centralKey;
    if(directory.queryPermission&&await directory.queryPermission({mode:"readwrite"})!=="granted")return false;
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    await ensureLocalDeviceIdentity(manifest);
    await refreshCentralUsers();
    return true;
  }

  async function loadDeviceSecrets(deviceId) {
    const db=await openDB();
    return new Promise((resolve,reject)=>{const req=db.transaction(STORE,"readonly").objectStore(STORE).get("device-private-"+deviceId);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);});
  }
  async function reconnectCentral(){
    const saved=await loadHandle();
    if(!saved||!saved.handle)throw new Error("Este computador ainda não tem uma pasta Central ZEN vinculada. Conecte a pasta novamente.");
    directory=saved.handle;
    if(!centralKey){const security=await rawReadJson(await directory.getDirectoryHandle("CENTRAL"),SECURITY_FILE);const password=prompt("Desbloqueie a Central ZEN para sincronizar e consultar os registros:");if(password===null)return false;await unlockWithPassword(security,password);await saveHandle(directory,saved.deviceId);}
    if(directory.requestPermission){
      let permission=await directory.queryPermission({mode:"readwrite"});
      if(permission!=="granted")permission=await directory.requestPermission({mode:"readwrite"});
      if(permission!=="granted")throw new Error("Permissão de leitura e gravação na pasta central não concedida.");
    }
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    if(!saved.deviceId&&isAdmin())await ensureLocalDeviceIdentity(manifest);
    if(typeof tasks!=="undefined"&&Array.isArray(tasks))await publishTasks(tasks.filter(t=>!t._sharedOwnerId));
    await flushAuditQueue();
    await publishLocalAuditHistory();
    const result=await syncNow();
    startBackgroundSync();
    renderStatus("Diagnóstico: "+result.received+" recebida(s) · "+result.jsonFiles+" arquivo(s) · "+result.authorizedSenders+" remetente(s) autorizado(s) · "+result.unknownSenders+" remetente(s) desconhecido(s) · "+result.signatureInvalid+" assinatura(s) inválida(s) · "+result.decryptErrors+" falha(s) de descriptografia · "+result.alreadyProcessed+" já processada(s)"+(result.reason?" · "+result.reason:"")+(result.permissionRequired?" · permissão pendente":""));
    return result;
  }
  const AUDIT_QUEUE_KEY="zen_audit_pending_v1";
  function queueAuditEvent(event){
    try{const q=JSON.parse(localStorage.getItem(AUDIT_QUEUE_KEY)||"[]");if(!q.some(x=>x.id===event.id)){q.push(event);localStorage.setItem(AUDIT_QUEUE_KEY,JSON.stringify(q.slice(-3000)));}}catch(e){console.warn("ZEN: não foi possível guardar atividade pendente.",e);}
  }
  async function publishLocalAuditHistory(){
    if(!current()||!centralKey)return {sent:0};
    const saved=await loadHandle();if(!saved||!saved.handle||!saved.deviceId)return {sent:0};
    let local=[];try{local=JSON.parse(localStorage.getItem("zen_admin_logs_v1")||"[]");}catch(_){}
    if(!Array.isArray(local)||!local.length)return {sent:0};
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    const key="zen_audit_uploaded_"+manifest.centralId+"_"+saved.deviceId;
    let uploaded=[];try{uploaded=JSON.parse(localStorage.getItem(key)||"[]");}catch(_){}
    const known=new Set(uploaded),done=[];
    for(const event of local){
      if(!event||!event.id||known.has(event.id))continue;
      try{if(await publishAuditLog(event))done.push(event.id);}catch(error){console.warn("ZEN: histórico local ainda não publicado:",error);}
    }
    if(done.length)localStorage.setItem(key,JSON.stringify([...uploaded,...done].slice(-5000)));
    return {sent:done.length};
  }
  async function flushAuditQueue(){
    if(!current()||!centralKey)return {sent:0,pending:0};
    const saved=await loadHandle();if(!saved||!saved.handle||!saved.deviceId)return {sent:0,pending:0};
    directory=saved.handle;
    if(directory.queryPermission&&await directory.queryPermission({mode:"readwrite"})!=="granted")return {sent:0,pending:(JSON.parse(localStorage.getItem(AUDIT_QUEUE_KEY)||"[]")).length,permissionRequired:true};
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    const base=await directory.getDirectoryHandle("HISTORICO",{create:true});
    const root=await base.getDirectoryHandle("ATIVIDADES",{create:true});
    const deviceDir=await root.getDirectoryHandle(saved.deviceId,{create:true});
    let queue=[];try{queue=JSON.parse(localStorage.getItem(AUDIT_QUEUE_KEY)||"[]");}catch(_){}
    let sent=0,remaining=[];
    for(const event of queue){
      try{const stamped={...event,deviceId:saved.deviceId,recordedAt:event.recordedAt||new Date().toISOString(),centralId:manifest.centralId};await writeJson(deviceDir,stamped.id+".json",stamped);sent++;}
      catch(error){remaining.push(event);console.warn("ZEN: atividade permanece pendente:",error);}
    }
    localStorage.setItem(AUDIT_QUEUE_KEY,JSON.stringify(remaining));
    return {sent,pending:remaining.length};
  }
  async function publishAuditLog(entry) {
    if(!entry||!current())return false;
    const event={...entry,id:entry.id||("evt-"+Date.now()+"-"+Math.random().toString(36).slice(2))};
    try{
      const saved=await loadHandle();
      if(!saved||!saved.handle||!saved.deviceId||!centralKey){queueAuditEvent(event);return false;}
      directory=saved.handle;
      if(directory.queryPermission&&await directory.queryPermission({mode:"readwrite"})!=="granted"){queueAuditEvent(event);return false;}
      const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
      const base=await directory.getDirectoryHandle("HISTORICO",{create:true});
      const root=await base.getDirectoryHandle("ATIVIDADES",{create:true});
      const deviceDir=await root.getDirectoryHandle(saved.deviceId,{create:true});
      await writeJson(deviceDir,event.id+".json",{...event,deviceId:saved.deviceId,recordedAt:new Date().toISOString(),centralId:manifest.centralId});
      return true;
    }catch(error){queueAuditEvent(event);throw error;}
  }
  async function getAuditLogs() {
    if(!isAdmin())throw new Error("Acesso restrito a administradores.");
    const saved=await loadHandle();
    if(!saved||!saved.handle||!centralKey)return [];
    directory=saved.handle;
    let base,root;try{base=await directory.getDirectoryHandle("HISTORICO");root=await base.getDirectoryHandle("ATIVIDADES");}catch(_){return [];}
    const logs=[];
    for await(const [deviceId,deviceDir] of root.entries()){
      if(deviceDir.kind!=="directory")continue;
      for await(const [name,file] of deviceDir.entries()){
        if(file.kind!=="file"||!name.endsWith(".json"))continue;
        try{const event=await readJson(deviceDir,name);if(event&&event.id)logs.push(event);}catch(error){console.warn("ZEN: registro de atividade ilegível:",name,error);}
      }
    }
    logs.sort((a,b)=>String(b.at||b.recordedAt||"").localeCompare(String(a.at||a.recordedAt||"")));
    return logs.slice(0,5000);
  }

  async function createAdminRecoveryFile(userId){if(!isAdmin()||!centralKey)throw Error("Central bloqueada ou sessão sem privilégio administrativo.");const list=ZEN_AUTH.exportCredentialRecords(),u=list.find(x=>x.id===userId&&x.role==="admin"&&x.active&&!x.deleted);if(!u)throw Error("Administrador inválido.");const token=b64(crypto.getRandomValues(new Uint8Array(32))).replace(/=+$/,""),admin=await directory.getDirectoryHandle("ADMIN"),folder=await admin.getDirectoryHandle("RECUPERACAO",{create:true});await writeJson(folder,userId+".json",{userId,tokenHash:await sha256(token),used:false,createdAt:new Date().toISOString()});return encryptCentralJson("ZEN-ADMIN-RECOVERY.zen",{schemaVersion:1,userId,token});}
  async function consumeAdminRecoveryFile(raw){if(!centralKey)throw Error("Desbloqueie a Central para validar o arquivo .zen.");const envelope=JSON.parse(raw),payload=await decryptCentralJson("ZEN-ADMIN-RECOVERY.zen",envelope);if(!payload||payload.schemaVersion!==1||typeof payload.userId!=="string"||typeof payload.token!=="string")throw Error("Arquivo de recuperação inválido.");const folder=await (await directory.getDirectoryHandle("ADMIN")).getDirectoryHandle("RECUPERACAO"),record=await readJson(folder,payload.userId+".json");if(!record||record.used||await sha256(payload.token)!==record.tokenHash)throw Error("Chave inválida, revogada ou já utilizada.");record.used=true;record.usedAt=new Date().toISOString();await writeJson(folder,payload.userId+".json",record);return payload.userId;}
  async function publishUsers(users) {
    if(!isAdmin()||!Array.isArray(users))return;
    if(!directory){const saved=await loadHandle();if(!saved||!saved.handle)return;directory=saved.handle;}
    const adminDir=await directory.getDirectoryHandle("ADMIN"),updatedAt=new Date().toISOString();
    await writeJson(adminDir,"usuarios.json",{schemaVersion:3,updatedAt,users:users});
    const central=await directory.getDirectoryHandle("CENTRAL"),config=await readJson(central,"configuracao.json");
    if(!config.administratorUserId){const admin=users.find(u=>u.active&&u.role==="admin");if(admin){config.administratorUserId=admin.id;config.updatedAt=updatedAt;await writeJson(central,"configuracao.json",config);}}
    const manifest=await readJson(central,"identificacao.json");
    localStorage.setItem("zen_central_users_rev_"+manifest.centralId,updatedAt);
  }
  async function refreshCentralUsers() {
    if(!window.ZEN_AUTH||!ZEN_AUTH.importCentralUsers)return false;
    const central=await directory.getDirectoryHandle("CENTRAL");
    const manifest=await readJson(central,"identificacao.json");
    const admin=await directory.getDirectoryHandle("ADMIN");
    const data=await readJson(admin,"usuarios.json");
    if(!data||!Array.isArray(data.users)||!data.users.length||!data.users[0].passwordHash)return false;
    const key="zen_central_users_rev_"+manifest.centralId,known=localStorage.getItem(key)||"",remoteRevision=String(data.updatedAt||"");
    if(known===remoteRevision)return false;
    const knownTime=Date.parse(known),remoteTime=Date.parse(remoteRevision);
    if(Number.isFinite(knownTime)&&Number.isFinite(remoteTime)&&remoteTime<knownTime)return false;
    const session=localStorage.getItem("zen_auth_session_v1");
    ZEN_AUTH.importCentralUsers(data.users);
    localStorage.setItem(key,String(data.updatedAt||""));
    if(session&&data.users.some(u=>u.id===session&&u.active===true))localStorage.setItem("zen_auth_session_v1",session);
    else if(session){localStorage.removeItem("zen_auth_session_v1");window.dispatchEvent(new CustomEvent("zen-central-session-revoked"));}
    return true;
  }

  async function readDeviceRegistry() {
    const admin=await directory.getDirectoryHandle("ADMIN");
    let base={devices:[]};try{base=await readJson(admin,"dispositivos.json");}catch(_){}
    const map=new Map((Array.isArray(base.devices)?base.devices:[]).filter(d=>d&&d.deviceId).map(d=>[d.deviceId,d]));
    try {
      const dir=await admin.getDirectoryHandle("DISPOSITIVOS");
      for await(const [name,entry] of dir.entries()) {
        if(entry.kind!=="file"||!name.endsWith(".json"))continue;
        try {const device=await readJson(dir,name);if(device&&device.deviceId)map.set(device.deviceId,device);}catch(_){}
      }
    } catch(_){}
    return {...base,devices:[...map.values()]};
  }
  async function writeDeviceRecord(device) {
    const admin=await directory.getDirectoryHandle("ADMIN");
    const dir=await admin.getDirectoryHandle("DISPOSITIVOS",{create:true});
    await writeJson(dir,device.deviceId+".json",device);
  }

  async function ensureLocalDeviceIdentity(manifest){
    const saved=await loadHandle();
    if(saved&&saved.handle&&saved.deviceId){
      let same=false;try{same=await saved.handle.isSameEntry(directory);}catch(_){}
      const existing=await loadDeviceSecrets(saved.deviceId);
      if(same&&existing&&existing.centralId===manifest.centralId){directory=saved.handle;return saved.deviceId;}
    }
    const deviceId=id(),signing=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]),exchange=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]);
    const publicKey=await crypto.subtle.exportKey("jwk",signing.publicKey),exchangePublicKey=await crypto.subtle.exportKey("jwk",exchange.publicKey),db=await openDB();
    await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put({key:"device-private-"+deviceId,signingPrivateKey:signing.privateKey,exchangePrivateKey:exchange.privateKey,exchangePublicKey,centralId:manifest.centralId});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
    await writeDeviceRecord({deviceId,deviceLabel:"Computador "+deviceId.slice(-6),publicKey,exchangePublicKey,authorizedAt:new Date().toISOString(),status:"active",adminDevice:true});
    await saveHandle(directory,deviceId);return deviceId;
  }
  async function taskOpKey(privateKey,publicJwk,salt,centralId,deviceId){
    const pub=await crypto.subtle.importKey("jwk",publicJwk,{name:"ECDH",namedCurve:"P-256"},false,[]),bits=await crypto.subtle.deriveBits({name:"ECDH",public:pub},privateKey,256),mat=await crypto.subtle.importKey("raw",bits,"HKDF",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt,info:encoder.encode("ZEN-TASKS|"+centralId+"|"+deviceId)},mat,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function writeTaskOp(payload,device,manifest,secrets,senderId){
    const eph=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const key=await taskOpKey(eph.privateKey,device.exchangePublicKey,salt,manifest.centralId,device.deviceId),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(JSON.stringify(payload)));
    const env={schemaVersion:1,centralId:manifest.centralId,operationId:crypto.randomUUID(),senderDeviceId:senderId,recipientDeviceId:device.deviceId,createdAt:new Date().toISOString(),ephemeralPublicKey:await crypto.subtle.exportKey("jwk",eph.publicKey),salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))};
    env.signature=b64(new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},secrets.signingPrivateKey,encoder.encode(JSON.stringify(env)))));
    const ops=await directory.getDirectoryHandle("OPERACOES",{create:true}),from=await ops.getDirectoryHandle(senderId,{create:true}),to=await from.getDirectoryHandle(device.deviceId,{create:true});
    await writeJson(to,env.operationId+".json",env);
  }
  function taskCache(){try{return JSON.parse(localStorage.getItem("zen_central_shared_tasks_v1")||'{"entries":{}}');}catch(_){return {entries:{}};}}
  async function publishTasks(records){
    const saved=await loadHandle();if(!saved||!saved.handle||!saved.deviceId)return;directory=saved.handle;
    const secrets=await loadDeviceSecrets(saved.deviceId);if(!secrets||!secrets.signingPrivateKey)return;
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json"),reg=await readDeviceRegistry(),user=current();
    if(!user)return;const devices=(reg.devices||[]).filter(d=>d.status==="active"&&d.deviceId!==saved.deviceId&&d.exchangePublicKey),stateKey="zen_central_task_outbox_"+manifest.centralId+"_"+saved.deviceId;
    let prev={};try{prev=JSON.parse(localStorage.getItem(stateKey)||"{}");}catch(_){}const next={};
    for(const record of (records||[]).filter(r=>r&&r.id&&!r._sharedOwnerId&&Array.isArray(r.sharedWith)&&r.sharedWith.length)){
      const grants=record.sharedWith.filter(x=>x&&x.userId).map(x=>({userId:x.userId,permission:x.permission==="edit"?"edit":"view"}));const targets=grants.map(x=>x.userId);if(!targets.length)continue;
      for(const device of devices){const k=record.id+"|"+device.deviceId,fp=await sha256(JSON.stringify({record,grants,schema:2}));next[k]={recordId:record.id,deviceId:device.deviceId,fingerprint:fp};
        if(!prev[k]||prev[k].fingerprint!==fp)await writeTaskOp({kind:"task.snapshot",recordId:record.id,ownerUserId:user.id,ownerName:user.name||user.username,ownerDeviceId:saved.deviceId,targetUserIds:targets,targetPermissions:grants,record},device,manifest,secrets,saved.deviceId);
      }
    }
    for(const k of Object.keys(prev)){if(next[k])continue;const old=prev[k],device=devices.find(d=>d.deviceId===old.deviceId);if(device)await writeTaskOp({kind:"task.revoke",recordId:old.recordId,ownerUserId:user.id,ownerName:user.name||user.username,targetUserIds:[]},device,manifest,secrets,saved.deviceId);}
    localStorage.setItem(stateKey,JSON.stringify(next));
  }
  async function submitTaskEdit(record){
    if(!record||!record._centralRemote||record._sharedPermission!=="edit")return false;
    const saved=await loadHandle();if(!saved||!saved.handle||!saved.deviceId)return false;directory=saved.handle;
    const user=current();if(!user)return false;
    if(record.updatedAt&&record._centralBaseUpdatedAt&&record.updatedAt===record._centralBaseUpdatedAt)return false;
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    const secrets=await loadDeviceSecrets(saved.deviceId);if(!secrets||!secrets.signingPrivateKey)return false;
    const reg=await readDeviceRegistry();
    const ownerDevice=(reg.devices||[]).find(d=>d.deviceId===record._centralOwnerDeviceId&&d.status==="active"&&d.exchangePublicKey);
    if(!ownerDevice)throw new Error("O computador proprietário da tarefa não está disponível na Central.");
    const clean={...record};["_sharedOwnerId","_sharedOwnerName","_sharedPermission","_centralRemote","_centralOwnerDeviceId","_centralBaseUpdatedAt"].forEach(k=>delete clean[k]);
    const fingerprint=await sha256(JSON.stringify({record:clean,base:record._centralBaseUpdatedAt||null,userId:user.id}));
    const key="zen_central_edit_outbox_"+manifest.centralId+"_"+saved.deviceId;
    let sent={};try{sent=JSON.parse(localStorage.getItem(key)||"{}");}catch(_){}
    const itemKey=record._sharedOwnerId+"|"+record.id;
    if(sent[itemKey]===fingerprint)return false;
    await writeTaskOp({kind:"task.edit.request",requestId:crypto.randomUUID(),recordId:record.id,ownerUserId:record._sharedOwnerId,editorUserId:user.id,baseUpdatedAt:record._centralBaseUpdatedAt||null,record:clean},ownerDevice,manifest,secrets,saved.deviceId);
    sent[itemKey]=fingerprint;localStorage.setItem(key,JSON.stringify(sent));
    return true;
  }
  async function syncNow(){
    const stats={deviceId:null,centralId:null,senderFolders:0,authorizedSenders:0,unknownSenders:0,recipientFolders:0,missingRecipientFolders:0,jsonFiles:0,jsonReadErrors:0,alreadyProcessed:0,centralMismatch:0,recipientMismatch:0,senderMismatch:0,signatureInvalid:0,decryptErrors:0,invalidPayload:0,received:0};
    const saved=await loadHandle();
    if(!saved||!saved.handle||!saved.deviceId)return {...stats,reason:"dispositivo-nao-vinculado"};
    directory=saved.handle;stats.deviceId=saved.deviceId;
    if(directory.queryPermission&&await directory.queryPermission({mode:"readwrite"})!=="granted")return {...stats,permissionRequired:true};
    const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
    stats.centralId=manifest.centralId;
    const secrets=await loadDeviceSecrets(saved.deviceId);
    const reg=await readDeviceRegistry();
    if(!secrets||!secrets.exchangePrivateKey)return {...stats,reason:"chave-privada-do-dispositivo-ausente"};
    const cache=taskCache();cache.entries=cache.entries||{};
    const pkey="zen_central_processed_"+saved.deviceId;
    let processed=[];try{processed=JSON.parse(localStorage.getItem(pkey)||"[]");}catch(_){}
    const ops=await directory.getDirectoryHandle("OPERACOES",{create:true});
    for await(const [senderId,from] of ops.entries()){
      if(from.kind!=="directory"||senderId===saved.deviceId)continue;
      stats.senderFolders++;
      const sender=(reg.devices||[]).find(d=>d.deviceId===senderId&&d.status==="active");
      if(!sender||!sender.publicKey){stats.unknownSenders++;continue;}
      stats.authorizedSenders++;
      let to;try{to=await from.getDirectoryHandle(saved.deviceId);stats.recipientFolders++;}
      catch(_){stats.missingRecipientFolders++;continue;}
      for await(const [filename,entry] of to.entries()){
        if(entry.kind!=="file"||!filename.endsWith(".json"))continue;
        stats.jsonFiles++;
        let env;try{env=await readJson(to,filename);}catch(_){stats.jsonReadErrors++;continue;}
        if(processed.includes(env.operationId)){stats.alreadyProcessed++;continue;}
        if(env.centralId!==manifest.centralId){stats.centralMismatch++;continue;}
        if(env.recipientDeviceId!==saved.deviceId){stats.recipientMismatch++;continue;}
        if(env.senderDeviceId!==senderId){stats.senderMismatch++;continue;}
        const unsigned={...env};delete unsigned.signature;
        let signatureOK=false;
        try{
          const pub=await crypto.subtle.importKey("jwk",sender.publicKey,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
          signatureOK=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pub,fromB64(env.signature),encoder.encode(JSON.stringify(unsigned)));
        }catch(_){}
        if(!signatureOK){stats.signatureInvalid++;continue;}
        let p;
        try{
          const key=await taskOpKey(secrets.exchangePrivateKey,env.ephemeralPublicKey,fromB64(env.salt),manifest.centralId,saved.deviceId);
          const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(env.iv)},key,fromB64(env.ciphertext));
          p=JSON.parse(decoder.decode(plain));
        }catch(e){stats.decryptErrors++;console.warn("ZEN Central: falha ao descriptografar operação.",e);continue;}
        if(p.kind==="task.edit.request"){
          if(!p.recordId||!p.ownerUserId||!p.editorUserId||!p.record||p.record.id!==p.recordId){stats.invalidPayload++;continue;}
          if(typeof window.ZEN_APPLY_CENTRAL_EDIT!=="function")continue;
          let applied=false;try{applied=await window.ZEN_APPLY_CENTRAL_EDIT(p);}catch(e){console.warn("ZEN Central: não foi possível aplicar edição compartilhada.",e);}
          if(!applied)continue;
          processed.push(env.operationId);stats.received++;continue;
        }
        if(!p.recordId||!p.ownerUserId||(p.kind==="task.snapshot"&&(!p.record||!Array.isArray(p.targetUserIds)))){stats.invalidPayload++;continue;}
        const ck=p.ownerUserId+"|"+p.recordId,old=cache.entries[ck];
        if(!old||new Date(env.createdAt).getTime()>=new Date(old.updatedAt||0).getTime()){
          cache.entries[ck]=p.kind==="task.snapshot"
            ?{record:p.record,ownerUserId:p.ownerUserId,ownerName:p.ownerName,ownerDeviceId:p.ownerDeviceId,targetUserIds:p.targetUserIds,targetPermissions:Array.isArray(p.targetPermissions)?p.targetPermissions:[],updatedAt:env.createdAt,deleted:false}
            :{ownerUserId:p.ownerUserId,targetUserIds:[],targetPermissions:[],updatedAt:env.createdAt,deleted:true};
        }
        processed.push(env.operationId);stats.received++;
      }
    }
    localStorage.setItem("zen_central_shared_tasks_v1",JSON.stringify(cache));
    localStorage.setItem(pkey,JSON.stringify(processed.slice(-5000)));
    if(stats.received)window.dispatchEvent(new CustomEvent("zen-central-updated",{detail:{received:stats.received}}));
    return stats;
  }

  let centralBackupPassword = null;
  let centralBackupUserId = null;
  let centralBackupSnapshot = null;
  let centralBackupTimer = null;
  let centralBackupBusy = false;
  let centralBackupPending = false;
  const CENTRAL_BACKUP_FORMAT = "ZEN-ENCRYPTED-BACKUP";
  const CENTRAL_BACKUP_ITERATIONS = 310000;

  function centralBackupStatus(message, warning) {
    const el = document.getElementById("zen-central-backup-status");
    if (el) el.textContent = message;
    const warn = document.getElementById("zen-central-backup-warning");
    if (warn) {
      warn.textContent = warning || "";
      warn.classList.toggle("hidden", !warning);
    }
  }
  async function centralBackupContext() {
    const user = current();
    if (!user || !user.id) throw new Error("Entre no ZEN para acessar os backups.");
    const saved = await loadHandle();
    if (!saved || !saved.handle || !saved.deviceId) throw new Error("Este computador ainda não está conectado à Central ZEN.");
    directory = saved.handle;
    if (directory.queryPermission && await directory.queryPermission({mode:"readwrite"}) !== "granted") {
      throw new Error("A Central ZEN precisa ser reconectada com permissão de leitura e gravação antes de acessar os backups.");
    }
    const backups = await directory.getDirectoryHandle("BACKUPS", {create:true});
    const userDir = await backups.getDirectoryHandle(user.id, {create:true});
    const deviceDir = await userDir.getDirectoryHandle(saved.deviceId, {create:true});
    return {user,deviceId:saved.deviceId,userDir,deviceDir};
  }
  async function deriveCentralBackupKey(password,salt,iterations,usages) {
    const material = await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,usages);
  }
  async function encryptCentralBackup(data,password) {
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const key=await deriveCentralBackupKey(password,salt,CENTRAL_BACKUP_ITERATIONS,["encrypt"]);
    const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(JSON.stringify(data)));
    return {format:CENTRAL_BACKUP_FORMAT,version:1,algorithm:"AES-256-GCM",kdf:"PBKDF2-SHA-256",iterations:CENTRAL_BACKUP_ITERATIONS,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))};
  }
  async function decryptCentralBackup(envelope,password) {
    if(!envelope||envelope.format!==CENTRAL_BACKUP_FORMAT||envelope.version!==1||envelope.algorithm!=="AES-256-GCM"||envelope.kdf!=="PBKDF2-SHA-256"||!Number.isInteger(envelope.iterations)||envelope.iterations<100000||envelope.iterations>1000000)throw new Error("Formato de backup central incompatível.");
    const salt=fromB64(envelope.salt),iv=fromB64(envelope.iv),ciphertext=fromB64(envelope.ciphertext);
    if(salt.length!==16||iv.length!==12||ciphertext.length<16)throw new Error("Estrutura criptográfica do backup inválida.");
    const key=await deriveCentralBackupKey(password,salt,envelope.iterations,["decrypt"]);
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,ciphertext);
    return JSON.parse(decoder.decode(plain));
  }
  async function listCentralUserBackups(userDir) {
    const found=[];
    for await(const [deviceId,entry] of userDir.entries()) {
      if(entry.kind!=="directory"||!/^PC-[A-F0-9]{8,}$/i.test(deviceId))continue;
      for await(const [name,fileEntry] of entry.entries()) {
        const match=/^zen_(PC-[A-F0-9]{8,})_(\d{4}-\d{2}-\d{2})\.zen$/i.exec(name);
        if(fileEntry.kind==="file"&&match&&match[1]===deviceId)found.push({deviceId,date:match[2],name,folder:entry});
      }
    }
    found.sort((a,b)=>b.date.localeCompare(a.date)||b.name.localeCompare(a.name));
    return found;
  }
  async function captureCentralBackup(reason) {
    if(!centralBackupPassword||!centralBackupSnapshot||!current())return false;
    if(centralBackupBusy){centralBackupPending=true;return false;}
    centralBackupBusy=true;
    try {
      const ctx=await centralBackupContext();
      if(centralBackupUserId!==ctx.user.id)throw new Error("A conta mudou. Desbloqueie novamente o backup central.");
      const data=centralBackupSnapshot();
      if(!data||!Array.isArray(data.tasks)||!Array.isArray(data.reminders)||!Array.isArray(data.pieceTypes))throw new Error("Os dados para backup são inválidos.");
      const day=new Date().toISOString().slice(0,10);
      const payload={version:5.1,backupType:"ZEN-CENTRAL-USER",userId:ctx.user.id,deviceId:ctx.deviceId,reason:String(reason||"automatico"),exportDate:new Date().toISOString(),tasks:data.tasks,reminders:data.reminders,pieceTypes:data.pieceTypes};
      const envelope=await encryptCentralBackup(payload,centralBackupPassword);
      const name="zen_"+ctx.deviceId+"_"+day+".zen";
      const file=await ctx.deviceDir.getFileHandle(name,{create:true});
      const writable=await file.createWritable();
      await writable.write(new Blob([JSON.stringify(envelope,null,2)],{type:"application/json"}));
      await writable.close();
      const files=[];
      for await(const [filename,entry] of ctx.deviceDir.entries()) {
        const m=/^zen_PC-[A-F0-9]{8,}_(\d{4}-\d{2}-\d{2})\.zen$/i.exec(filename);
        if(entry.kind==="file"&&m)files.push({name:filename,date:m[1]});
      }
      files.sort((a,b)=>b.date.localeCompare(a.date));
      for(const old of files.slice(7))await ctx.deviceDir.removeEntry(old.name);
      centralBackupStatus("Backup central atualizado em "+new Date().toLocaleString("pt-BR")+" · "+ctx.deviceId+" · até 7 versões diárias.");
      return true;
    } catch(e) {
      console.warn("ZEN Central: falha no backup:",e);
      centralBackupStatus("Backup central não foi concluído.",e.message||String(e));
      return false;
    } finally {
      centralBackupBusy=false;
      if(centralBackupPending){centralBackupPending=false;Promise.resolve().then(()=>captureCentralBackup("alteracao-pendente"));}
    }
  }
  async function activateCentralBackup() {
    const ctx=await centralBackupContext();
    const pass=prompt("Defina uma senha exclusiva para os backups da Central ZEN (mínimo de 12 caracteres). Ela não será armazenada:");
    if(pass===null)return false;
    if(pass.length<12)throw new Error("A senha deve ter pelo menos 12 caracteres.");
    const confirmation=prompt("Confirme a senha dos backups centrais:");
    if(confirmation===null)return false;
    if(pass!==confirmation)throw new Error("As senhas não conferem.");
    const existing=await listCentralUserBackups(ctx.userDir);
    if(existing.length) {
      const latest=existing[0],file=await latest.folder.getFileHandle(latest.name),envelope=JSON.parse(await (await file.getFile()).text());
      const payload=await decryptCentralBackup(envelope,pass);
      if(!payload||payload.userId!==ctx.user.id)throw new Error("O backup encontrado não pertence a esta conta.");
    }
    centralBackupPassword=pass;
    centralBackupUserId=ctx.user.id;
    const ok=await captureCentralBackup("ativacao");
    if(ok)alert("Backup automático da Central ZEN ativado. Os arquivos ficam criptografados na pasta BACKUPS. Guarde a senha: ela não pode ser recuperada.");
    return ok;
  }
  async function unlockCentralBackup() {
    const ctx=await centralBackupContext();
    const files=await listCentralUserBackups(ctx.userDir);
    if(!files.length)return activateCentralBackup();
    const pass=prompt("Informe a senha dos backups desta conta para desbloquear a proteção automática:");
    if(pass===null)return false;
    const latest=files[0],file=await latest.folder.getFileHandle(latest.name),envelope=JSON.parse(await (await file.getFile()).text());
    const payload=await decryptCentralBackup(envelope,pass);
    if(!payload||payload.userId!==ctx.user.id)throw new Error("A senha ou a identificação da conta não corresponde ao backup.");
    centralBackupPassword=pass;
    centralBackupUserId=ctx.user.id;
    const ok=await captureCentralBackup("desbloqueio");
    if(ok)centralBackupStatus("Backup central desbloqueado e ativo nesta sessão. "+files.length+" cópia(s) histórica(s) encontrada(s).");
    return ok;
  }
  async function restoreCentralBackup() {
    const ctx=await centralBackupContext();
    if(!centralBackupPassword||centralBackupUserId!==ctx.user.id)await unlockCentralBackup();
    if(!centralBackupPassword||centralBackupUserId!==ctx.user.id)return false;
    const files=await listCentralUserBackups(ctx.userDir);
    if(!files.length)throw new Error("Nenhum backup central foi encontrado para esta conta.");
    const options=files.map((x,i)=>(i+1)+". "+x.date+" · "+x.deviceId).join("\n");
    const choice=prompt("Escolha a cópia que deseja restaurar:\n\n"+options+"\n\nInforme o número:");
    if(choice===null)return false;
    const selected=files[Number(choice)-1];
    if(!selected)throw new Error("Número de backup inválido.");
    const file=await selected.folder.getFileHandle(selected.name);
    const envelope=JSON.parse(await (await file.getFile()).text());
    const payload=await decryptCentralBackup(envelope,centralBackupPassword);
    if(!payload||payload.userId!==ctx.user.id||!Array.isArray(payload.tasks)||!Array.isArray(payload.reminders)||!Array.isArray(payload.pieceTypes))throw new Error("O conteúdo do backup não corresponde a esta conta ou está inválido.");
    if(!confirm("Restaurar a cópia de "+selected.date+" criada no dispositivo "+selected.deviceId+"? Os registros serão mesclados com os dados atuais, sem apagar a base existente."))return false;
    const input=document.getElementById("file-import");
    if(!input||typeof importJSON!=="function")throw new Error("A área de importação não está disponível.");
    const transfer=new DataTransfer();
    transfer.items.add(new File([JSON.stringify(payload)],"backup-central.json",{type:"application/json"}));
    input.files=transfer.files;
    importJSON();
    centralBackupStatus("Backup de "+selected.date+" enviado para restauração por mesclagem.");
    return true;
  }
  function startCentralBackup(snapshot) {
    const user=current();
    if(!user)return;
    if(centralBackupUserId&&centralBackupUserId!==user.id)centralBackupPassword=null;
    centralBackupUserId=user.id;
    centralBackupSnapshot=snapshot;
    if(centralBackupTimer)clearInterval(centralBackupTimer);
    centralBackupTimer=setInterval(async()=>{
      if(!centralBackupPassword||!centralBackupSnapshot||!current()||current().id!==centralBackupUserId)return;
      try {
        const ctx=await centralBackupContext(),day=new Date().toISOString().slice(0,10);
        const fileName="zen_"+ctx.deviceId+"_"+day+".zen";
        try{await ctx.deviceDir.getFileHandle(fileName);}
        catch(e){if(e.name==="NotFoundError")await captureCentralBackup("rotina-diaria");}
      } catch(e){console.warn("ZEN Central backup timer:",e);}
    },30*60*1000);
    refreshCentralBackupStatus().catch(()=>{});
  }
  async function refreshCentralBackupStatus() {
    try {
      const ctx=await centralBackupContext(),files=await listCentralUserBackups(ctx.userDir);
      if(centralBackupPassword&&centralBackupUserId===ctx.user.id)centralBackupStatus("Backup automático ativo nesta sessão · "+files.length+" cópia(s) histórica(s) na Central.");
      else if(files.length)centralBackupStatus(files.length+" cópia(s) criptografada(s) encontrada(s). Desbloqueie para retomar os backups automáticos.");
      else centralBackupStatus("Nenhum backup central encontrado. Ative a proteção para criar a primeira cópia.");
    } catch(e) {
      centralBackupStatus("Central indisponível para backup.",e.message||String(e));
    }
  }

  function getSharedTasks(userId){if(!userId)return [];return Object.values(taskCache().entries||{}).filter(x=>!x.deleted&&x.record&&Array.isArray(x.targetUserIds)&&x.targetUserIds.includes(userId)).map(x=>{const grant=(x.targetPermissions||[]).find(g=>g.userId===userId);return {...x.record,_sharedOwnerId:x.ownerUserId,_sharedOwnerName:x.ownerName||"Usuário",_sharedPermission:grant&&grant.permission==="edit"?"edit":"view",_centralRemote:true,_centralOwnerDeviceId:x.ownerDeviceId||null,_centralBaseUpdatedAt:x.record.updatedAt||null};});}
  function startBackgroundSync(){
    if(window.__ZEN_CENTRAL_SYNC_TIMER)return;
    const run=async()=>{
      if(!current())return;
      try{
        const saved=await loadHandle();
        if(saved&&saved.handle&&!saved.deviceId&&isAdmin()){
          directory=saved.handle;
          const manifest=await readJson(await directory.getDirectoryHandle("CENTRAL"),"identificacao.json");
          await ensureLocalDeviceIdentity(manifest);
        }
        await refreshCentralUsers();
        await flushAuditQueue();
        await publishLocalAuditHistory();
        if(typeof tasks!=="undefined"&&Array.isArray(tasks))await publishTasks(tasks.filter(t=>!t._sharedOwnerId));
        await syncNow();
      }catch(e){console.warn("ZEN Central sync:",e);}
    };
    run();
    window.__ZEN_CENTRAL_SYNC_TIMER=setInterval(run,10000);
  }

  async function forgetLocalAuthorization(){
    const saved=await loadHandle();
    if(saved&&saved.handle&&saved.deviceId&&centralKey){
      directory=saved.handle;
      try{const registry=await readDeviceRegistry(),device=(registry.devices||[]).find(d=>d.deviceId===saved.deviceId);if(device)await writeDeviceRecord({...device,status:"revoked",revokedAt:new Date().toISOString()});}catch(e){console.warn("ZEN: não foi possível registrar a revogação na Central; a autorização local será removida.",e);}
    }
    const db=await openDB();
    await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete("central");if(saved&&saved.deviceId)tx.objectStore(STORE).delete("device-private-"+saved.deviceId);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
    directory=null;centralKey=null;window.__ZEN_CENTRAL_SYNC_TIMER&&clearInterval(window.__ZEN_CENTRAL_SYNC_TIMER);window.__ZEN_CENTRAL_SYNC_TIMER=null;
  }

  function renderStatus(message) {
    const el = document.getElementById("zen-central-status");
    if (el) el.textContent = message;
  }
  function mount() {
    if (document.getElementById("zen-central-entry")) return;
    const header = document.querySelector(".header-actions");
    if (!header) return;
    const button = document.createElement("button");
    button.id = "zen-central-entry";
    button.className = "btn btn-ghost zen-central-trigger";
    button.textContent = "☁ Central ZEN";
    button.style.fontSize = ".8rem";
    button.onclick = openPanel;
    header.appendChild(button);
  }
  function openPanel() {
    if (document.getElementById("zen-central-modal")) return;
    const admin = isAdmin();
    const modal = document.createElement("div");
    modal.id = "zen-central-modal";
    modal.className = "zen-central-overlay";
    modal.innerHTML = '<section class="zen-central-dialog" role="dialog" aria-modal="true" aria-labelledby="zen-central-title">' +
      '<div class="zen-central-heading"><div><span class="zen-central-eyebrow">SINCRONIZAÇÃO E PROTEÇÃO DE DADOS</span><h2 id="zen-central-title">Central ZEN</h2></div><button class="btn btn-ghost" id="zen-central-close" type="button">Fechar</button></div>' +
      '<p class="zen-central-intro">Gerencie a Central criptografada, a sincronização entre computadores e os backups da sua conta.</p>' +
      '<div id="zen-central-status" class="zen-central-status" role="status">Verificando conexão com a Central...</div>' +
      '<div class="zen-central-backup-card"><div class="zen-central-section-heading"><div><h3>Backup automático</h3><p>Proteção individual da conta, armazenada na pasta compartilhada.</p></div><span class="zen-central-lock-icon">🔐</span></div><p id="zen-central-backup-status" class="zen-central-backup-status">Verificando backups...</p><p id="zen-central-backup-warning" class="hidden zen-central-warning" role="status"></p><div class="zen-central-button-row"><button class="btn btn-primary" id="zen-central-backup-unlock" type="button">Ativar / desbloquear</button><button class="btn btn-ghost" id="zen-central-backup-now" type="button">Criar backup agora</button><button class="btn btn-ghost" id="zen-central-backup-restore" type="button">Restaurar backup</button></div><p class="zen-central-help">Até 7 versões diárias por computador. A senha não é armazenada e precisa ser informada novamente em cada sessão.</p></div>' +
      '<div class="zen-central-actions">' +
      (admin ? '<button class="btn btn-primary" id="zen-central-sync" type="button">Reconectar / sincronizar agora</button><button class="btn btn-ghost" id="zen-central-disconnect" type="button">Remover autorização deste computador</button>' : '<button class="btn btn-primary" id="zen-central-sync" type="button">Reconectar / sincronizar agora</button><button class="btn btn-ghost" id="zen-central-disconnect" type="button">Remover autorização deste computador</button>') +
      '</div><p class="zen-central-footnote">O acesso aos arquivos também depende das permissões concedidas no Google Drive. Restrinja a pasta central a pessoas e computadores confiáveis.</p></section>';
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector("#zen-central-close").onclick = close;
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
    const run = async fn => {
      if (busy) return;
      busy = true;
      try { await fn(); }
      catch (e) { console.error("ZEN Central:", e); alert(e.message || "Não foi possível concluir a operação."); }
      finally { busy = false; }
    };
    const disconnect=modal.querySelector("#zen-central-disconnect");
    if(disconnect)disconnect.onclick=()=>run(async()=>{if(!confirm("Remover a autorização local deste navegador? Os dados da Central no Drive não serão apagados."))return;await forgetLocalAuthorization();modal.remove();});
    const sync = modal.querySelector("#zen-central-sync");
    if (sync) sync.onclick = () => run(reconnectCentral);
    const backupUnlock = modal.querySelector("#zen-central-backup-unlock");
    if (backupUnlock) backupUnlock.onclick = () => run(async()=>{await unlockCentralBackup();await refreshCentralBackupStatus();});
    const backupNow = modal.querySelector("#zen-central-backup-now");
    if (backupNow) backupNow.onclick = () => run(async()=>{if(!centralBackupPassword)await unlockCentralBackup();await captureCentralBackup("manual");});
    const backupRestore = modal.querySelector("#zen-central-backup-restore");
    if (backupRestore) backupRestore.onclick = () => run(restoreCentralBackup);
    refreshCentralBackupStatus();
    (async () => {
      try {
        const saved = await loadHandle();
        if (saved && saved.handle) {
          directory = saved.handle;
          const manifest = await readJson(await directory.getDirectoryHandle("CENTRAL"), "identificacao.json");
          renderStatus("Central reconhecida e desbloqueada: " + manifest.centralId + (saved.deviceId ? " · Dispositivo: " + saved.deviceId : ""));
        }
      } catch (_) { renderStatus("Pasta não autorizada ou indisponível. Reconecte a central."); }
    })();
  }
  function boot() {
    const user = current();
    if (!user) return;
    currentUser = user;
    mount();
    startBackgroundSync();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  const watcher = setInterval(() => {
    const user = current();
    if (user && (!currentUser || currentUser.id !== user.id)) { currentUser = user; mount(); startBackgroundSync(); }
    if (!user) { currentUser = null; const b = document.getElementById("zen-central-entry"); if (b) b.remove(); }
  }, 1200);

  async function publishSuperCalcRecords(records) {
    if(!directory||!centralKey)throw new Error("Conecte e desbloqueie a Central ZEN para sincronizar o histórico.");
    const user=current();if(!user)throw new Error("Usuário não autenticado.");
    const saved=await loadHandle(),deviceId=saved&&saved.deviceId?saved.deviceId:"PC-LOCAL";
    const root=await directory.getDirectoryHandle("DADOS");
    const area=await ensureDir(root,"supercalc");
    const userDir=await ensureDir(area,String(user.id).replace(/[^A-Za-z0-9_-]/g,"_"));
    const safeRecords=(Array.isArray(records)?records:[]).filter(x=>x&&typeof x.id==="string").slice(0,500);
    await writeJson(userDir,deviceId.replace(/[^A-Za-z0-9_-]/g,"_")+".json",{schemaVersion:1,userId:user.id,deviceId,updatedAt:new Date().toISOString(),records:safeRecords});
    return true;
  }
  async function getSuperCalcRecords(userId) {
    if(!directory||!centralKey)return [];
    const user=current();if(!user||user.id!==userId)throw new Error("Acesso ao histórico não autorizado.");
    try {
      const area=await directory.getDirectoryHandle("DADOS").then(d=>d.getDirectoryHandle("supercalc"));
      const userDir=await area.getDirectoryHandle(String(userId).replace(/[^A-Za-z0-9_-]/g,"_"));
      const all=[];
      for await(const [name,entry] of userDir.entries()){
        if(entry.kind!=="file"||!name.endsWith(".json"))continue;
        try{const data=await readJson(userDir,name);if(data&&data.userId===userId&&Array.isArray(data.records))all.push(...data.records);}catch(e){console.warn("SuperCalc: arquivo central ignorado.",name,e);}
      }
      const map=new Map();
      all.forEach(record=>{if(!record||typeof record.id!=="string")return;const old=map.get(record.id);if(!old||String(record.updatedAt||record.createdAt)>String(old.updatedAt||old.createdAt))map.set(record.id,record);});
      return [...map.values()].sort((a,b)=>String(b.updatedAt||b.createdAt).localeCompare(String(a.updatedAt||a.createdAt))).slice(0,500);
    } catch(e) {if(e&&e.name==="NotFoundError")return [];throw e;}
  }

  window.ZEN_CENTRAL = {
    version: 3,
    createNewCentral,
    connectCentral,
    restoreLocalCentral,
    forgetLocalAuthorization,
    publishUsers,
    createAdminRecoveryFile,
    consumeAdminRecoveryFile,
    publishAuditLog,
    flushAuditQueue,
    getAuditLogs,
    publishTasks,
    publishSuperCalcRecords,
    getSuperCalcRecords,
    submitTaskEdit,
    syncNow,
    reconnectCentral,
    getSharedTasks,
    startCentralBackup,
    captureBackup: captureCentralBackup,
    getStatus: () => ({ connected: !!directory, stage: "encrypted-task-sharing-sync", intervalSeconds: 10 })
  };
})();