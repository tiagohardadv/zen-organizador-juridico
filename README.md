# ZEN — Organizador Jurídico

Aplicativo web estático publicado pelo GitHub Pages.

## Autenticação e armazenamento

- Login individual com usuário e senha, utilizando a base de credenciais sincronizada e criptografada na Central ZEN.
- Primeiro acesso de uma Central nova: criação da primeira conta administradora.
- O administrador pode criar usuários, alterar nome/perfil, ativar/desativar contas e redefinir senhas.
- Senhas derivadas com PBKDF2 (SHA-256), salt individual e 310.000 iterações.
- A sessão é mantida no armazenamento local do perfil do navegador até o usuário clicar em “Deslogar”; não equivale a uma sessão autenticada por servidor.
- Tarefas, prazos, lembretes e tipos de peças são separados por usuário no armazenamento local do navegador.
- O administrador não recebe automaticamente acesso aos registros particulares dos demais usuários.
- O proprietário pode compartilhar tarefas e lembretes com permissão de visualização ou edição, podendo alterar ou revogar o compartilhamento.
- O compartilhamento local de lembretes permanece restrito ao mesmo navegador; a Central ZEN sincroniza tarefas compartilhadas entre computadores autorizados. Lembretes e registros particulares não são sincronizados em tempo real, mas podem integrar backups criptografados individuais.

## Central compartilhada e armazenamento

O ZEN continua sendo uma aplicação estática, sem servidor próprio, banco de dados remoto ou autenticação hospedada. A base de credenciais dos usuários fica sincronizada e criptografada na Central; os registros particulares permanecem no armazenamento local de cada navegador. A Central ZEN utiliza uma pasta compartilhada e sincronizada pelo Google Drive para computador para transportar operações de tarefas compartilhadas e armazenar backups criptografados. O Drive é o meio de transporte/armazenamento de arquivos; não é um backend do aplicativo.

## Migração dos dados existentes

Na primeira configuração da conta administradora, o aplicativo copia os dados antigos das chaves locais do ZEN para o espaço dessa conta. A migração não apaga as chaves antigas. Faça um backup JSON antes de atualizar, por precaução.

## Backups automáticos na Central ZEN

Na janela **Central ZEN**, cada usuário pode ativar/desbloquear, criar manualmente e restaurar backups da própria conta. Os arquivos são gravados em `ZEN_CENTRAL/BACKUPS/<userId>/<deviceId>/` na pasta compartilhada do Google Drive. Cada dispositivo mantém até 7 versões diárias; o arquivo do dia é atualizado quando há alterações salvas e uma nova versão diária é criada enquanto o ZEN permanece aberto.

O conteúdo inclui tarefas e lembretes próprios do usuário, além dos tipos de peças. Os registros compartilhados de terceiros não são incluídos como se fossem propriedade do usuário. Os backups usam AES-256-GCM e PBKDF2-SHA-256 (310.000 iterações). Cada usuário define uma senha exclusiva de pelo menos 12 caracteres. A senha fica somente na memória durante a sessão e precisa ser informada novamente após recarregar o ZEN ou entrar em outro computador. Para restaurar em outro dispositivo, use a mesma conta e a mesma senha do backup.

A restauração permite selecionar uma versão de qualquer computador autorizado que tenha acesso à pasta central. O conteúdo é **mesclado** com os registros atuais: IDs já existentes não são sobrescritos nem apagados. Assim, a restauração recupera registros ausentes, mas não reverte alterações de registros que já existam na base atual.

Os backups automáticos só são gravados enquanto o ZEN está aberto, o dispositivo está conectado à Central e a pasta sincronizada está acessível e autorizada. O Google Drive pode atrasar a sincronização. Quem tiver permissão direta de edição na pasta pode excluir arquivos manualmente; o ZEN não consegue impedir isso. Restrinja a pasta a computadores e pessoas confiáveis. Se a senha for perdida, o conteúdo criptografado não poderá ser recuperado.

As opções antigas de proteção local no IndexedDB e de backup automático em pasta escolhida pelo usuário deixaram de ser carregadas pelo aplicativo. Os dados já existentes no IndexedDB e os arquivos `.zen` antigos não são apagados por esta atualização. A exportação manual JSON/.zen e a restauração manual de arquivo sincronizado continuam disponíveis como alternativas.
## Limites importantes

O login organiza o acesso entre usuários do mesmo navegador, mas não criptografa os registros armazenados no localStorage. Uma pessoa com acesso técnico ao perfil do navegador ou ao dispositivo pode inspecionar ou alterar esses dados. Proteja o dispositivo, o perfil do navegador e os backups. O login local não equivale a uma autenticação com servidor nem protege dados contra um usuário com controle do próprio navegador.

## Publicação

O site é servido pelo GitHub Pages a partir da branch main. O arquivo principal é index.html. Os módulos auxiliares incluem auth.js, backup-security.js e zen-central.js. Os módulos legados local-backup.js e external-backup.js permanecem no repositório, mas não são carregados pela aplicação.


## Restaurar backup de pasta sincronizada

Na área “Backup & Dados”, o botão “Restaurar backup de pasta sincronizada” abre o seletor de arquivos do computador para escolher um arquivo .zen salvo em uma pasta sincronizada pelo Google Drive para computador, OneDrive, Dropbox ou outro serviço equivalente. O ZEN não usa API desses serviços, não acessa a conta online e não pesquisa arquivos na nuvem. A pasta precisa estar disponível no computador (ou o arquivo precisa ser baixado previamente). Após selecionar o arquivo, informe a senha; o conteúdo é descriptografado e passa pela confirmação e pelo fluxo de importação já existente, que **mescla** os registros com os dados atuais e evita duplicar IDs existentes. Não substitui nem apaga automaticamente a base atual.


## Fluxo anterior de ativação por convite (legado, substituído em 01/12/2026)

- A tela de primeiro acesso permite solicitar ativação antes de criar uma conta local ou fazer login.
- O dispositivo seleciona a pasta `ZEN_CENTRAL`, informa o convite de uso único e gera chaves criptográficas próprias.
- O administrador aprova o dispositivo e o ZEN gera um pacote de credenciais cifrado especificamente para a chave pública daquele computador (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM).
- A chave privada de troca permanece não exportável no IndexedDB do perfil do navegador do dispositivo.
- Depois da aprovação, o computador solicita o pacote e importa localmente os usuários, incluindo os verificadores PBKDF2 já existentes. O usuário então entra com a mesma conta e senha cadastradas no PC administrador.
- Alterações de usuários feitas por um administrador são republicadas em pacotes criptografados para os dispositivos ativos, quando a pasta central está acessível e autorizada.
- A pasta compartilhada contém metadados públicos dos usuários e pacotes criptografados por dispositivo; não contém a lista de hashes em texto aberto.
- Esta etapa sincroniza **cadastros e credenciais**. A sincronização de tarefas compartilhadas é descrita na seção própria abaixo; lembretes e sessões ainda permanecem locais.
- A autenticação continua sendo executada no navegador, sem servidor confiável. Um usuário com controle do próprio computador pode inspecionar o armazenamento local e tentar ataques offline contra verificadores de senha; use senhas fortes e restrinja o compartilhamento da pasta do Drive. Isso não equivale a autenticação centralizada por servidor.

## Fundação anterior da Central ZEN (histórico técnico)

O módulo `zen-central.js` inicia a estrutura da central compartilhada em uma pasta local sincronizada pelo Google Drive para computador. O administrador seleciona a pasta sincronizada; o ZEN cria nela a subpasta `ZEN_CENTRAL`, com diretórios para administração, solicitações de dispositivos, operações, dados, histórico, conflitos e backups.

Nesta primeira etapa estão disponíveis:
- criação do manifesto e das configurações iniciais da central;
- reconexão à pasta central pelo seletor de diretórios;
- emissão de convites de ativação de uso único, válidos por 24 horas;
- solicitação de ativação por um computador que já tenha acesso à pasta compartilhada;
- geração de par de chaves ECDSA P-256 por dispositivo e prova criptográfica da solicitação;
- análise e aprovação administrativa de solicitações, com cadastro do dispositivo autorizado.

Esta seção documenta a fundação inicial de ativação e estrutura. As funcionalidades posteriores de sincronização de tarefas compartilhadas estão descritas abaixo. O login e os registros continuam locais no navegador, sem servidor confiável. Não considere a central pronta para produção. O controle administrativo na interface não substitui as permissões do Google Drive: quem possui acesso direto de edição à pasta pode modificar ou excluir arquivos manualmente. A sincronização de arquivos pelo Drive pode atrasar ou entregar arquivos em ordens diferentes.


## Sincronização de tarefas compartilhadas — etapa inicial

A Central ZEN publica tarefas com compartilhamento ativo em operações individuais por dispositivo. O conteúdo das operações usa ECDH P-256, HKDF-SHA-256 e AES-256-GCM; cada envelope é assinado com ECDSA P-256 e verificado pelo destinatário antes de ser aceito.

O recebimento ocorre enquanto o ZEN está aberto, com consulta periódica de 10 segundos. O computador administrador também recebe uma identidade criptográfica de dispositivo quando configura ou reconecta a central. Alterações na lista de compartilhamento geram novas operações; remoções de acesso e exclusões geram operações de revogação. Os arquivos são append-only e separados por dispositivo de origem e destinatário.

**Edição compartilhada:** quando uma tarefa é compartilhada com permissão de edição, o computador destinatário pode enviar uma solicitação criptografada ao dispositivo proprietário. O proprietário valida novamente a permissão e a versão-base da tarefa antes de aplicar a alteração; em seguida, publica um novo snapshot para os dispositivos autorizados. Exclusões continuam reservadas ao proprietário. Se a tarefa tiver sido alterada no computador proprietário desde a versão recebida, a solicitação é registrada como conflito e não sobrescreve a versão mais recente. O computador proprietário precisa estar com o ZEN aberto e conectado para processar solicitações; o Google Drive pode atrasar a entrega.

**Limitações e segurança:** esta etapa implementa edição de tarefas, não edição de lembretes. A validação da permissão ocorre no computador proprietário, mas a identidade do usuário editor é informada pelo navegador do dispositivo remetente; como não há servidor nem assinatura criptográfica individual por usuário, isso não equivale a uma autenticação forte contra alguém que controle o navegador ou o computador autorizado. A revogação impede a exibição do registro após o recebimento da operação, mas não apaga cópias ou informações que alguém já tenha visualizado ou extraído. Os dados descriptografados ficam no armazenamento local do navegador; restrinja a pasta do Drive e os computadores autorizados a pessoas confiáveis.



## Arquitetura atual — Central criptografada e conexão simplificada (01/12/2026)

O fluxo de ativação por convite, código de uso único e aprovação manual de computadores foi substituído. Na tela inicial, o usuário escolhe entre **Criar uma nova Central / Administrador** ou **Conectar-se a uma Central existente**.

### Criar uma Central
- O usuário seleciona a pasta do Google Drive sincronizada no computador.
- O ZEN cria a subpasta `ZEN_CENTRAL` e sua estrutura.
- O criador define uma senha de segurança com pelo menos 12 caracteres.
- O ZEN cria a primeira conta administradora após a Central estar protegida.
- A primeira conta ativa de administrador é registrada na configuração central.

### Conectar-se a uma Central existente
- O usuário seleciona a pasta `ZEN_CENTRAL` ou a pasta pai que a contém.
- Informa a senha da Central.
- O ZEN valida a senha, desbloqueia os arquivos e registra automaticamente a identidade criptográfica deste computador.
- A base de credenciais individuais é lida do arquivo central criptografado e o usuário segue para o login normal.
- Não há convite nem aprovação manual. O acesso depende de ter permissão no Google Drive e conhecer a senha da Central.

### Criptografia dos arquivos
- Os arquivos JSON da pasta `ZEN_CENTRAL` são protegidos individualmente por AES-256-GCM.
- A chave é derivada da senha da Central por PBKDF2-SHA-256, com salt aleatório e 310.000 iterações.
- O arquivo `CENTRAL/seguranca.json` contém apenas parâmetros criptográficos e um verificador autenticado; não contém a senha.
- A senha não é gravada no navegador. Uma chave criptográfica não exportável é mantida no IndexedDB do perfil do navegador para permitir o desbloqueio automático naquele computador.
- A autorização local pode ser removida pela janela Central ZEN. A remoção apaga a referência local e a chave privada de dispositivo deste perfil, sem apagar os dados no Drive.
- Se os dados do navegador forem apagados, o perfil for trocado ou a autorização não puder ser recuperada, será necessário selecionar a pasta e informar novamente a senha.
- A estrutura de pastas e nomes de arquivos continua visível no Drive; o conteúdo dos arquivos JSON fica criptografado. O arquivo de segurança mantém metadados mínimos necessários à derivação e validação da chave.

### Migração de Centrais anteriores
Na primeira conexão de uma Central criada pela versão anterior, o ZEN solicita a criação de uma senha de segurança e converte os arquivos JSON existentes para o formato criptografado, preservando seus nomes e diretórios. A migração ocorre na pasta selecionada; mantenha uma cópia independente da pasta antes de migrar. Em Centrais antigas, o computador administrador precisa abrir a nova versão uma vez para publicar o arquivo de credenciais completo e criptografado. Depois disso, os demais computadores podem conectar-se diretamente.

### Compartilhamento e sincronização
A identidade criptográfica de cada computador foi mantida internamente para assinar operações, validar remetentes e proteger o transporte de tarefas compartilhadas. Ela não é mais uma etapa de autorização manual. O mecanismo de compartilhamento, permissões de visualização/edição, histórico de operações e backups individuais permanece integrado à Central.

### Limites de segurança
A senha da Central protege a confidencialidade dos arquivos armazenados na pasta sincronizada, mas não substitui as permissões do Google Drive. Qualquer pessoa que tenha acesso de leitura e gravação à pasta e conheça a senha poderá conectar outro computador. A chave local persistida no IndexedDB permite acesso automático pelo mesmo perfil do navegador; alguém que controle esse perfil ou o computador pode utilizar os recursos locais. A criptografia não impede exclusão, substituição ou sabotagem de arquivos por alguém com permissão de edição no Drive. A perda da senha sem uma cópia válida da chave local impede a recuperação dos dados criptografados.

**Importante:** a migração e as novas rotinas foram submetidas à validação estática do código. Ainda é necessário realizar testes funcionais reais em pelo menos dois computadores, incluindo criação de Central, conexão, login, publicação de usuários, compartilhamento, edição, backup e restauração.


## Registro centralizado de atividades (01/12/2026)

O registro de atividades dos administradores combina o histórico local do navegador com os eventos publicados na Central ZEN. Cada computador grava eventos em arquivos individuais em `HISTORICO/ATIVIDADES/<deviceId>/`, evitando que computadores diferentes sobrescrevam o mesmo arquivo. Os eventos são gravados por `writeJson` e, portanto, criptografados com a chave da Central.

O painel administrativo consulta os arquivos de todos os dispositivos conectados, reúne os eventos e permite atualizar a listagem e exportar o histórico consolidado. O registro contempla ações relevantes já instrumentadas no aplicativo, incluindo login, criação/edição/conclusão/reabertura/exclusão de tarefas, alterações no status de documentos, criação/edição/conclusão/reabertura/exclusão de lembretes, gestão de usuários e alterações de tipos de peças.

Os eventos de gestão de usuários são emitidos pelo módulo de autenticação e encaminhados à Central pelo aplicativo principal. Se a Central estiver indisponível ou sem permissão de gravação, o evento permanece no histórico local daquele navegador e não aparece nos demais computadores até que seja publicado; não há fila persistente de reenvio para esses eventos.

A Central ZEN no cabeçalho foi mantida porque continua oferecendo funções ativas: ativar/desbloquear e restaurar backups individuais, criar cópia imediata, reconectar/sincronizar e remover a autorização local do computador. Ela não é uma segunda tela de administração de usuários nem uma aba redundante.

O histórico é criptografado em repouso, mas não é uma auditoria inviolável: usuários com acesso técnico à pasta e à senha da Central podem ler ou alterar os arquivos. O mecanismo também depende de a Central estar conectada e desbloqueada para publicar e consultar registros.


## SuperCalc — Fase 1 (calculadora científica)

A primeira etapa do módulo SuperCalc disponibiliza uma calculadora científica integrada à navegação do ZEN, com interface clean e funções avançadas recolhidas em painéis expansíveis. Inclui operações aritméticas, parênteses, porcentagem pós-fixada, potências, raízes, logaritmos, exponenciais, fatorial, módulo, constantes π/e, trigonometria e alternância entre graus e radianos. O cálculo é executado localmente no navegador, sem usar eval ou depender da Central.

O histórico é separado por usuário e salvo no armazenamento local. Quando a Central ZEN está conectada e desbloqueada, o módulo publica e consulta cópias criptografadas por usuário e dispositivo em DADOS/supercalc/; os arquivos de cada dispositivo são separados para evitar que computadores diferentes sobrescrevam diretamente o mesmo snapshot. A sincronização ocorre ao abrir/visitar a SuperCalc e ao salvar novos cálculos; não é uma sincronização em tempo real. Exclusões são registradas como tombstones para propagação entre dispositivos.

Esta é a primeira etapa evolutiva. Rateios, juros, atualização monetária, financiamentos e cálculos processuais não fazem parte desta entrega. A calculadora e o armazenamento foram submetidos à validação estática de sintaxe; testes funcionais reais em navegador e entre computadores ainda são necessários.
