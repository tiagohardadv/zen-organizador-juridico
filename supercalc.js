/* ZEN SuperCalc — Fase 1: calculadora científica */
(function(){
  "use strict";
  const MAX_HISTORY=150;
  let expression="", justEvaluated=false, angleMode="DEG", memory=0, history=[], initialized=false, lastAnswer=0;
  const $=id=>document.getElementById(id);
  const user=()=>window.ZEN_AUTH&&ZEN_AUTH.getCurrentUser?ZEN_AUTH.getCurrentUser():null;
  const storageKey=()=>{const u=user();if(!u)throw new Error("Usuário não autenticado.");return "zen_user_"+u.id+"_supercalc_history_v1";};
  const safeNumber=n=>{if(!Number.isFinite(n))throw new Error("Resultado fora do intervalo numérico.");return Object.is(n,-0)?0:n;};
  const format=n=>{n=safeNumber(n);return new Intl.NumberFormat("pt-BR",{maximumFractionDigits:12,useGrouping:true}).format(n);};
  const normalize=n=>String(n).replace(/,/g,".");
  function tokenize(source){
    const s=source.replace(/π/g,"pi").replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-").replace(/(\\d),(\\d)/g,"$1.$2").replace(/,/g,".");
    const tokens=[];let i=0;
    while(i<s.length){
      if(/\s/.test(s[i])){i++;continue;}
      const rest=s.slice(i),num=rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
      if(num){tokens.push({type:"number",value:Number(num[0])});i+=num[0].length;continue;}
      const id=rest.match(/^[a-zA-Z_][a-zA-Z_0-9]*/);
      if(id){tokens.push({type:"id",value:id[0].toLowerCase()});i+=id[0].length;continue;}
      if("+-*/%^!(),".includes(s[i])){tokens.push({type:s[i],value:s[i]});i++;continue;}
      throw new Error("Caractere não reconhecido: "+s[i]);
    }
    tokens.push({type:"eof"});return tokens;
  }
  function evaluate(source,mode){
    const tokens=tokenize(source);let p=0;
    const peek=()=>tokens[p],take=()=>tokens[p++];
    const expect=t=>{if(peek().type!==t)throw new Error("Expressão incompleta.");return take();};
    const factorial=x=>{if(x<0||!Number.isInteger(x)||x>170)throw new Error("Fatorial exige inteiro entre 0 e 170.");let r=1;for(let i=2;i<=x;i++)r*=i;return r;};
    const funcs={
      sqrt:x=>Math.sqrt(x),cbrt:x=>Math.cbrt(x),abs:x=>Math.abs(x),ln:x=>Math.log(x),log:x=>Math.log10(x),
      log10:x=>Math.log10(x),exp:x=>Math.exp(x),sin:x=>Math.sin(mode==="DEG"?x*Math.PI/180:x),
      cos:x=>Math.cos(mode==="DEG"?x*Math.PI/180:x),tan:x=>Math.tan(mode==="DEG"?x*Math.PI/180:x),
      asin:x=>mode==="DEG"?Math.asin(x)*180/Math.PI:Math.asin(x),acos:x=>mode==="DEG"?Math.acos(x)*180/Math.PI:Math.acos(x),
      atan:x=>mode==="DEG"?Math.atan(x)*180/Math.PI:Math.atan(x)
    };
    function primary(){
      const t=peek();
      if(t.type==="number"){take();return t.value;}
      if(t.type==="+"||t.type==="-"){take();const v=expressionAt(25);return t.type==="-"?-v:v;}
      if(t.type==="("){take();const v=expressionAt(0);expect(")");return v;}
      if(t.type==="id"){
        take();
        if(t.value==="pi")return Math.PI;if(t.value==="e")return Math.E;
        if(t.value==="ans")return lastAnswer;
        if(!funcs[t.value])throw new Error("Função desconhecida: "+t.value);
        expect("(");const v=expressionAt(0);expect(")");return funcs[t.value](v);
      }
      throw new Error("Informe um número ou uma função.");
    }
    function expressionAt(min){
      let left=primary();
      while(true){
        const op=peek().type;
        if(op==="!"&&30>=min){take();left=factorial(left);continue;}
        if(op==="%"&&30>=min){take();left=left/100;continue;}
        const bp=({"+":10,"-":10,"*":20,"/":20,"^":30})[op];
        if(bp===undefined||bp<min)break;
        take();const right=expressionAt(op==="^"?bp:bp+1);
        if(op==="+")left+=right;else if(op==="-")left-=right;else if(op==="*")left*=right;else if(op==="/"){if(right===0)throw new Error("Não é possível dividir por zero.");left/=right;}else left=Math.pow(left,right);
      }
      return left;
    }
    const result=expressionAt(0);
    if(peek().type!=="eof")throw new Error("Verifique a expressão.");
    return safeNumber(result);
  }
  function showError(message){const el=$("sc-error");if(el)el.textContent=message;const out=$("sc-result");if(out)out.textContent="—";}
  function updateDisplay(){
    const expr=$("sc-expression"),out=$("sc-result"),err=$("sc-error");
    if(expr)expr.textContent=expression||"0";
    if(err)err.textContent="";
    if(out){try{out.textContent=expression?format(evaluate(expression,angleMode)):"0";}catch(_){out.textContent=justEvaluated?format(lastResult):"…";}}
    const input=$("sc-expression-input");if(input&&input.value!==expression)input.value=expression;
    const mode=$("sc-angle-mode");if(mode)mode.textContent=angleMode;
  }
  let lastResult=0;
  function insert(value){
    if(justEvaluated&&/^[0-9.]$/.test(value))expression="";
    if(justEvaluated&&!/^[0-9.]$/.test(value)&&value!=="!"){}
    justEvaluated=false;expression+=value;updateDisplay();
  }
  function clear(){expression="";justEvaluated=false;updateDisplay();}
  function backspace(){expression=expression.slice(0,-1);justEvaluated=false;updateDisplay();}
  function getLocalHistory(){try{const x=JSON.parse(localStorage.getItem(storageKey())||"[]");return Array.isArray(x)?x:[];}catch(_){return[];}}
  function mergeHistory(a,b){
    const map=new Map();[...(a||[]),...(b||[])].forEach(x=>{if(!x||!x.id)return;const old=map.get(x.id);if(!old||String(x.updatedAt||x.createdAt)>String(old.updatedAt||old.createdAt))map.set(x.id,x);});
    return [...map.values()].sort((x,y)=>String(y.updatedAt||y.createdAt).localeCompare(String(x.updatedAt||x.createdAt))).slice(0,MAX_HISTORY);
  }
  function saveLocal(){localStorage.setItem(storageKey(),JSON.stringify(history));}
  async function refreshHistory(){
    history=getLocalHistory();
    const u=user();
    if(u&&window.ZEN_CENTRAL&&ZEN_CENTRAL.getSuperCalcRecords){
      try{const remote=await ZEN_CENTRAL.getSuperCalcRecords(u.id);history=mergeHistory(history,remote);saveLocal();await ZEN_CENTRAL.publishSuperCalcRecords(history);}
      catch(e){console.warn("SuperCalc: sincronização indisponível.",e);setSyncStatus("Histórico local · Central indisponível");}
    }
    renderHistory();
  }
  async function persist(record){
    history=mergeHistory(history,[record]);saveLocal();renderHistory();
    const u=user();
    if(u&&window.ZEN_CENTRAL&&ZEN_CENTRAL.publishSuperCalcRecords){
      try{await ZEN_CENTRAL.publishSuperCalcRecords(history);setSyncStatus("Sincronizado com a Central ZEN");}
      catch(e){setSyncStatus("Salvo localmente · sincronização pendente");console.warn("SuperCalc: falha ao sincronizar.",e);}
    }else setSyncStatus("Salvo neste computador");
  }
  function setSyncStatus(t){const el=$("sc-sync-status");if(el)el.textContent=t;}
  function renderHistory(){
    const host=$("sc-history-list");if(!host)return;host.innerHTML="";
    const visible=history.filter(x=>!x.deleted);
    if(!visible.length){host.innerHTML='<div class="sc-empty">Nenhum cálculo salvo ainda. Os resultados que você confirmar aparecerão aqui.</div>';return;}
    visible.slice(0,50).forEach(item=>{
      const row=document.createElement("div");row.className="sc-history-row";
      const info=document.createElement("button");info.type="button";info.className="sc-history-open";info.innerHTML='<span class="sc-history-expression"></span><strong class="sc-history-value"></strong><small class="sc-history-date"></small>';
      info.querySelector(".sc-history-expression").textContent=item.expression;
      info.querySelector(".sc-history-value").textContent=format(item.result);
      info.querySelector(".sc-history-date").textContent=new Date(item.createdAt).toLocaleString("pt-BR");
      info.addEventListener("click",()=>{expression=item.expression;lastResult=item.result;justEvaluated=true;updateDisplay();});
      const del=document.createElement("button");del.type="button";del.className="sc-history-delete";del.textContent="×";del.title="Excluir cálculo";del.addEventListener("click",()=>deleteHistory(item.id));
      row.append(info,del);host.appendChild(row);
    });
  }
  async function deleteHistory(id){
    const item=history.find(x=>x.id===id);if(!item)return;
    if(!confirm("Excluir este registro do histórico?"))return;
    const now=new Date().toISOString();history=history.filter(x=>x.id!==id);
    history.push({id,deleted:true,createdAt:item.createdAt,updatedAt:now,expression:item.expression,result:item.result,angleMode:item.angleMode});
    saveLocal();renderHistory();
    const u=user();if(u&&window.ZEN_CENTRAL?.publishSuperCalcRecords){try{await ZEN_CENTRAL.publishSuperCalcRecords(history);setSyncStatus("Exclusão sincronizada");}catch(_){setSyncStatus("Exclusão salva localmente · sincronização pendente");}}
  }
  async function calculate(){
    if(!expression.trim())return;
    try{
      const result=evaluate(expression,angleMode);lastResult=result;lastAnswer=result;justEvaluated=true;
      const record={id:"sc_"+Date.now()+"_"+Math.random().toString(36).slice(2,9),expression,result,angleMode,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),deleted:false};
      await persist(record);updateDisplay();
    }catch(e){showError(e.message||"Não foi possível calcular.");}
  }
  function togglePanel(id,button){
    const panel=$(id);if(!panel)return;const opening=panel.hidden;panel.hidden=!opening;button.setAttribute("aria-expanded",String(opening));button.querySelector(".sc-chevron").textContent=opening?"−":"+";
  }
  function bind(){
    const keypad=$("sc-keypad");if(keypad)keypad.addEventListener("click",e=>{
      const b=e.target.closest("button[data-sc]");if(!b)return;const key=b.dataset.sc;
      if(key==="clear")clear();else if(key==="back")backspace();else if(key==="equals")calculate();
      else if(key==="sign"){if(!expression)expression="-";else if(/^-?\d*\.?\d+$/.test(expression))expression=expression.startsWith("-")?expression.slice(1):"-"+expression;else expression="-("+expression+")";updateDisplay();}
      else insert(key);
    });
    $("sc-scientific-panel")?.addEventListener("click",e=>{const b=e.target.closest("button[data-sc-insert]");if(!b)return;insert(b.dataset.scInsert);});
    const sci=$("sc-scientific-toggle"),mem=$("sc-memory-toggle");
    sci?.addEventListener("click",()=>togglePanel("sc-scientific-panel",sci));
    mem?.addEventListener("click",()=>togglePanel("sc-memory-panel",mem));
    $("sc-angle-toggle")?.addEventListener("click",()=>{angleMode=angleMode==="DEG"?"RAD":"DEG";updateDisplay();});
    $("sc-copy")?.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(String(lastResult));setSyncStatus("Resultado copiado");}catch(_){setSyncStatus("Não foi possível copiar neste navegador");}});
    $("sc-save")?.addEventListener("click",calculate);
    $("sc-clear-history")?.addEventListener("click",async()=>{if(!history.length||!confirm("Limpar todo o histórico desta conta?"))return;const now=new Date().toISOString();history=history.map(x=>({...x,deleted:true,updatedAt:now}));saveLocal();renderHistory();const u=user();if(u&&window.ZEN_CENTRAL?.publishSuperCalcRecords){try{await ZEN_CENTRAL.publishSuperCalcRecords(history);}catch(_){}}});
    $("sc-memory-plus")?.addEventListener("click",()=>{try{memory+=expression?evaluate(expression,angleMode):lastResult;setSyncStatus("Valor adicionado à memória: "+format(memory));}catch(e){showError(e.message);}});
    $("sc-memory-minus")?.addEventListener("click",()=>{try{memory-=expression?evaluate(expression,angleMode):lastResult;setSyncStatus("Valor subtraído da memória: "+format(memory));}catch(e){showError(e.message);}});
    $("sc-memory-read")?.addEventListener("click",()=>{expression+=String(memory);justEvaluated=false;updateDisplay();});
    $("sc-memory-clear")?.addEventListener("click",()=>{memory=0;setSyncStatus("Memória limpa");});
    document.addEventListener("keydown",e=>{
      if($("supercalc")?.classList.contains("hidden"))return;
      if(e.target&&["INPUT","TEXTAREA","SELECT"].includes(e.target.tagName))return;
      if(/^[0-9.]$/.test(e.key))insert(e.key);
      else if(["+","-","*","/","(",")","%","^","!"].includes(e.key))insert(e.key);
      else if(e.key==="Enter"||e.key==="="){e.preventDefault();calculate();}
      else if(e.key==="Backspace"){e.preventDefault();backspace();}
      else if(e.key==="Escape")clear();
    });
    $("sc-expression-input")?.addEventListener("input",e=>{expression=e.target.value;justEvaluated=false;updateDisplay();});
    $("sc-expression-input")?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();calculate();}});
  }
  function init(){
    if(initialized||!$("supercalc"))return;initialized=true;bind();updateDisplay();refreshHistory();
  }
  function onNavigate(){init();refreshHistory();}
  window.ZEN_SUPERCALC={init,onNavigate,calculate,clear};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();