# Roteiro de testes manuais: Pragas Telas

Testes automáticos: `npm run lint` e `npm test`. Este roteiro cobre o que só dá para conferir
com uma pessoa clicando: seletor de tela, som e navegadores diferentes.

Preparação: `npm run dev` e abra http://localhost:8787 (localhost conta como contexto seguro,
então `getDisplayMedia` funciona sem HTTPS).

## Etapa 4: compartilhar tela (captura local, ainda sem WebRTC)

Use duas janelas: **A** (Chrome ou Edge) e **B** (qualquer navegador). Entre com nicks
diferentes, as duas na **Sala 1**.

| # | Faça | Esperado |
|---|---|---|
| 1 | Em A, olhe o topo da sala | Botão roxo "Compartilhar tela". (Desde 2026-12-22 o áudio é automático; as opções ficam em **Avançado**: ver "Padrões automáticos".) |
| 2 | Em A, clique "Compartilhar tela", escolha uma **aba** que esteja tocando vídeo e deixe marcado "Compartilhar áudio da aba" | Aparece a faixa "Você está compartilhando" com o botão vermelho **Parar**. A sua área mostra a aba. **Você não ouve o som duas vezes**: a miniatura é muda e o som da aba continua tocando normal. |
| 3 | Olhe B (lobby ou sala) | Em tempo real, o nick de A ganha o selo **AO VIVO** roxo-claro **com ícone de som**. |
| 4 | Em A, clique **Parar** | A faixa some, a área volta ao rato e, em B, o selo AO VIVO some. |
| 5 | Em A, compartilhe uma **janela** e **desmarque** o áudio no seletor (ou escolha uma janela sem som) | Compartilha. Na faixa: "Sem áudio. Marque 'Compartilhar áudio do sistema' ou escolha uma aba." Em B: AO VIVO **sem** ícone de som. |
| 6 | Em A, escolha **Áudio: Nenhum** e compartilhe | O seletor não oferece áudio. Sem aviso. Em B: AO VIVO sem ícone de som. |
| 7 | No **Windows**, em A, compartilhe a **tela inteira** com "Compartilhar áudio do sistema" marcado | Aviso: "Tela inteira inclui o áudio da call (eco). Para compartilhar com som, escolha uma janela ou uma aba." |
| 8 | Em A, clique "Compartilhar tela" e **cancele** o seletor | Só aparece "Compartilhamento cancelado." em texto discreto, sem alerta. Nada muda em B. |
| 9 | Compartilhe e clique **"Parar compartilhamento"** na barra do próprio Chrome/Edge | Igual ao Parar: a faixa some, aparece "Você parou de compartilhar." e o selo some em B. |
| 10 | Compartilhe e clique **"Sair da sala"** | Captura encerrada (a barra do navegador some). Em B, A sai da sala sem AO VIVO. |
| 11 | Compartilhe e troque de sala (cole `#/sala/3` na barra ou entre em outra pelo lobby) | Captura encerrada. A entra na Sala 3 sem AO VIVO. |
| 12 | Compartilhe e pare o servidor (Ctrl+C no `npm run dev`) | A volta à tela de entrada e a captura para (a barra do navegador some). |
| 13 | Com a Sala 1 cheia (6), tente entrar nela compartilhando em outra sala | Aviso de sala cheia, e você **continua** compartilhando onde estava. |

### Outros navegadores
| Navegador | Esperado |
|---|---|
| **Opera GX** (Chromium) | Igual ao Chrome: compartilha com áudio, sem bloqueio. |
| **Firefox** desktop | Botão presente. Seletor **Áudio** em "Nenhum", com "Do navegador" desativado e a nota "Compartilhar com áudio só funciona no Chrome/Edge do computador". Compartilha só vídeo; AO VIVO sem ícone de som. |
| **Safari** desktop | Igual ao Firefox (o Safari 13+ compartilha vídeo; áudio não). |
| **Celular** (Android/iPhone) | Sem botão: "Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros." O resto da sala funciona. |

### Automatizado (etapa 4)
- `tests/captura.test.ts`: mocks de `getDisplayMedia` cobrem captura com e sem áudio, aviso de eco,
  cancelar, erros, `ended`, parar, seletor abandonado ao sair, miniatura muda e "nenhum `getUserMedia`".
- `tests/presenca.test.ts`: `compartilhando` no servidor (fora da sala, áudio só com AO VIVO).

## Etapa 5: assistir sob demanda (WebRTC, vídeo e áudio)

Duas janelas lado a lado: **A** (Chrome/Edge, vai compartilhar) e **B** (qualquer navegador de
computador, ou celular na mesma rede pelo IP da máquina — só com HTTPS; em localhost use duas janelas).
Para ver as conexões abertas: `edge://webrtc-internals` ou `chrome://webrtc-internals`.

| # | Faça | Esperado |
|---|---|---|
| 1 | A e B na Sala 1. A compartilha uma **aba tocando um vídeo com som** | Em B, a área de A mostra o botão **Assistir**. Nenhuma conexão em webrtc-internals ainda (sob demanda). |
| 2 | Em B, clique **Assistir** | Selo "Conectando…" e, em seguida, **"Ao vivo"** com a tela de A. **B ouve o som** do vídeo. Na legenda: "Parar de assistir". |
| 3 | Se o som de B não sair e aparecer **"Clique para ativar o som"** | Clique: o som começa. (Acontece quando o navegador bloqueia som automático.) |
| 4 | Em B, clique **Parar de assistir** | Volta o botão Assistir. Em webrtc-internals das duas janelas, a conexão some/fecha. |
| 5 | Assista de novo e, em A, clique **Parar** | Em B, a tela de A volta a "Sem transmissão". Conexões fechadas nas duas. |
| 6 | A compartilha, B assiste, B clica **Sair da sala** | Em A, a conexão com B fecha (A continua compartilhando). |
| 7 | B volta e assiste; A troca de sala (`#/sala/2`) | A para de compartilhar; em B a tela some; tudo fechado. |
| 8 | A compartilha, B assiste, **feche a janela B** | Em A a conexão com B fecha; A continua compartilhando. |
| 9 | A compartilha, B assiste, **feche a janela A** | Em B a tela some na hora. |
| 10 | A e B compartilham ao mesmo tempo e **um assiste o outro** (os dois clicam Assistir) | As duas telas aparecem, cada uma do lado certo (duas conexões, uma por sentido). |
| 11 | A compartilha **sem áudio** (caixa desmarcada) e B assiste | Vídeo sem som; sem o ícone de som no selo. |
| 12 | Tente assistir de **outra rede** (ex.: celular no 4G) | Pode **falhar** ("Falhou" + "Tentar de novo"): só com STUN, algumas redes não conectam. O TURN da etapa 8 resolve. |

### Automatizado (etapa 5)
- `tests/transporte-p2p.test.ts`: RTCPeerConnection simulada. Fluxo completo (oferta de quem
  compartilha com vídeo e áudio, resposta, trickle ICE), fila de candidatos antes da descrição
  remota, duas conexões entre as mesmas pessoas, falha e "tentar de novo", prazo sem oferta,
  `fim_assistir`, parar de compartilhar, limpeza total e "Clique para ativar o som".
- `tests/assistir-servidor.test.ts`: `assistir` e `sinal` só na mesma sala, alvo ao vivo, e o
  servidor nunca lê `dados`.

## Etapa 6: senha do servidor e deploy de teste

### Local (com `npm run dev`)
Crie o `.dev.vars` como em docs/DEPLOY.md, seção 1. Sem ele, o app roda aberto e o terminal mostra
o aviso "SENHA_SERVIDOR não definida: servidor ABERTO".

| # | Faça | Esperado |
|---|---|---|
| 1 | Abra http://localhost:8787, digite um nick e um código **errado** | "Código do servidor incorreto…", o campo de código fica vazio e com o foco. Você continua na entrada. |
| 2 | Digite o código **certo** | Entra no lobby. |
| 3 | Recarregue a página | O campo de código já vem preenchido. |
| 4 | Abra `http://localhost:8787/#/sala/2` numa janela anônima | Pede nick **e** código ("Você vai entrar direto na Sala 2"). Com o código certo, cai direto na Sala 2. |
| 5 | Erre o código 5 vezes seguidas | Na 5ª: "Muitas tentativas…" e a conexão é encerrada. |

### Produção (depois do deploy)
Use a URL `https://pragas-telas.<subdominio>.workers.dev` que o deploy mostrar.

| # | Faça | Esperado |
|---|---|---|
| 1 | Abra a URL | Cadeado na barra de endereço (HTTPS), tela de entrada com a logo. |
| 2 | Nick + código **errado** | "Código do servidor incorreto…". Não aparece no lobby de ninguém. |
| 3 | Código **ausente** (campo vazio) | Mesma recusa. |
| 4 | Código **certo** | Entra no lobby. Em F12 → Rede → WS, a conexão `wss://…/ws` aparece com status 101. |
| 5 | **Dois dispositivos em redes diferentes**: o PC no Wi-Fi de casa e o celular no 4G (Wi-Fi desligado), ou o PC de outra pessoa | Os dois entram com o código e se veem no lobby e na mesma sala. |
| 6 | No dispositivo 1 (Chrome/Edge do PC), compartilhe uma aba com som; no 2, clique **Assistir** | Funciona em muitas redes. **Pode dar "Falhou"**: só com STUN, algumas redes (4G, redes de empresa) não conectam. O TURN da etapa 8 resolve. Anote o resultado. |
| 7 | Deixe o celular no lobby e feche a aba do PC | O PC some na hora do lobby do celular. |

### Automatizado (etapa 6)
- `tests/senha.test.ts`:
  - código certo, errado, ausente e tentativas excedidas;
  - comparação em tempo constante, que não sai mais cedo quando os tamanhos diferem;
  - o código é conferido antes do nick, e o servidor fecha a conexão na 5ª tentativa errada;
  - nunca registra a senha, e o servidor não usa timers;
  - `secrets.required` no `wrangler.jsonc`;
  - Origin: aceita o próprio site e recusa outro site, outra porta, outro esquema, `null` e Origin ausente;
  - o Worker checa a Origin antes de acordar o DO.
- Com o dev rodando:
  - `node scripts/testar-senha.mjs`: modo aberto, mais Origin;
  - `npx wrangler dev --var SENHA_SERVIDOR:<valor-de-teste>` e depois
    `node scripts/testar-senha.mjs <valor-de-teste>`: código certo, ausente, errar e acertar, 5 erros
    com a conexão fechada (código 1008), e a senha nunca aparece nas mensagens.
  - Os scripts antigos (`testar-hello`, `testar-presenca`, `testar-salas`) mandam Origin e usam
    `CODIGO_TESTE` do ambiente quando o servidor tem senha.
- Use sempre um valor **de teste** no `--var`, nunca a senha real.

## Etapa 7: grade, qualidade, volume e eco

Duas janelas, A e B, na mesma sala (de preferência dois computadores, para ouvir sem confusão).

| # | Faça | Esperado |
|---|---|---|
| 1 | Entre na sala sem ninguém compartilhando | O rato e "Ninguém está compartilhando ainda." |
| 2 | A compartilha uma **aba** com som; B clica **Assistir** | A tela de A aparece na grade, com som. A grade mostra só quem transmite. |
| 3 | Em B: arraste o **volume**, clique **Silenciar** e depois **Ativar som** | O volume muda; Silenciar corta o som; Ativar som volta no mesmo volume. |
| 4 | Em B: **clique no vídeo** e depois aperte **Esc** | O vídeo ocupa a largura toda; o Esc volta. |
| 5 | Em B: **Tela cheia** e depois **Esc** | Tela cheia com a barra de som embaixo; o Esc sai. Se alguém entrar na sala nesse meio-tempo, a tela cheia continua. |
| 6 | Em A: troque **Texto ↔ Jogo** enquanto B assiste | **Nítido nos dois.** Em `edge://webrtc-internals` (A), `frameWidth`×`frameHeight` igual à tela capturada; o fps fica perto de 15 no Texto e de 30 no Jogo. No Console de A (nível Verbose), `[qualidade]` mostra os parâmetros aplicados. |
| 7 | B também compartilha | Os dois cartões aparecem lado a lado; o de B (o seu) vem primeiro e **sem som**. |
| 8 | B compartilha a **tela inteira com áudio** enquanto assiste A | O vídeo de A fica **mudo** em B, com "Clique para ativar o som" e o aviso "Você está compartilhando a tela inteira com áudio…". A faixa do topo avisa que a tela inteira inclui o áudio da call. |
| 9 | Abra o endereço com `http://` (em produção) | Troca sozinho para `https://`. |

### Automatizado (etapa 7)
- **`tests/etapa7.test.ts`:**
  - perfis Texto e Jogo (contentHint, limites por espectador, fator de resolução);
  - `setParameters` com a mesma transação de `getParameters`, aplicado só no emissor de vídeo;
  - troca de qualidade na hora, em todas as conexões;
  - quem aparece na grade e o estado vazio;
  - modo eco e os textos;
  - miniatura sempre muda;
  - troca para HTTPS;
  - `workers_dev` e `preview_urls` no `wrangler.jsonc`.
- **Edge sem janela (22 passos):** os itens 1 a 4 e 6 a 8. A tela cheia não abre sem janela; no lugar dela, o teste confere que o palco do vídeo não sai da página quando o lobby muda (sair da página derrubaria a tela cheia).

## Áudio de janela (eco) e preset Máximo

### Áudio de janela: só dá para testar à mão
O Edge sem janela usa áudio falso. Repita a tabela no **Opera GX**, no **Edge** e no **Chrome**, no Windows.
Precisa de um espectador em **outro computador**, com fone e **fora da call**.

Preparação: A numa call do **Discord (o programa)**, com alguém falando, e um vídeo tocando no **Filmes e TV**.

| # | Faça | Esperado |
|---|---|---|
| 1 | A: "Compartilhar tela" com **Áudio: Do navegador**, escolha a **janela "Filmes e TV"** e ligue o áudio no seletor, se ele oferecer | Compartilha. Sem o aviso de eco. |
| 2 | A: F12 → Console, linha `[audio]` | `superficie: "window"`, `temAudio` e o suporte detectado. |
| 3 | B: Assistir, com alguém falando na call | B ouve o filme e **não ouve a voz da call**. |
| 4 | A: compartilhe uma **aba** com som | B ouve só a aba. |
| 5 | A: compartilhe a **tela inteira** com áudio | Aviso "Tela inteira inclui o áudio da call (eco)…". B ouve a call: é o esperado. |

**Se B ouvir a call no passo 3**, o navegador ignorou `windowAudio: "window"` (docs/DECISOES.md, 6d).
Anote navegador e versão, e use uma aba. Se o seletor não oferecer áudio para janela, anote também.

### Preset Máximo

| # | Faça | Esperado |
|---|---|---|
| 1 | A compartilha um jogo ou vídeo de 60 fps, B assiste, A escolhe **Máximo** | "até 10 Mbps por pessoa" ao lado do seletor. B vê um corte breve, e a imagem volta nítida. |
| 2 | A abre **Detalhes da transmissão** | Uma linha por espectador: resolução da tela, perto de 60 fps, Mbps, limitação e codec (com "hardware" se a placa ajudar). |
| 3 | Com vários espectadores ou upload fraco, espere mais de 5 s | Se faltar PC ou internet: "Seu PC/Sua internet não está aguentando este preset; troque para Jogo." |
| 4 | A volta para **Jogo** | Continua nítido, perto de 30 fps, e o aviso some. |

### Automatizado
- `tests/audio-maximo.test.ts`: opções e detecção do áudio, segunda tentativa, preset, codecs, estatísticas e aviso de 5 s.

## Fase 2, etapa 1: auxiliar de áudio (som do PC sem o Discord)

Protocolo e segurança: docs/AUXILIAR.md. Precisa do Windows com o .NET 8 SDK (só nesta etapa;
a etapa 3 entrega um `.exe` que não exige .NET).

### Preparação
```powershell
dotnet build auxiliar -c Release
npm run dev                                            # outro terminal
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe --dev  # outro terminal: anote o CÓDIGO que aparece
```
Abra http://localhost:8787 no **Edge ou Chrome**. Deixe o Discord (o programa) aberto numa call
com alguém falando, e um vídeo tocando em outro programa (ex.: Filmes e TV, ou uma aba).

### Local (dev)
| # | Faça | Esperado |
|---|---|---|
| 1 | **Antes** de abrir o auxiliar, entre na sala e olhe o seletor Áudio | "Do navegador" marcado (igual a antes). Nenhum painel do auxiliar. **Fallback:** compartilhe e pare; tudo igual a antes. |
| 2 | Clique em **Auxiliar (sem Discord)** | Aparece o painel: "Abra o auxiliar no PC e digite o código…" e o campo do código. |
| 3 | Digite o código **errado** e clique em Conectar | "Código incorreto. Confira o código na janela do auxiliar…". Na janela do auxiliar: "Código do auxiliar incorreto." |
| 4 | Digite o código **certo** (com ou sem espaço, minúsculo serve) | Ponto roxo e "Conectado: som do PC sem o Discord." O campo some. O **medidor de nível** mexe com o vídeo tocando e fica parado quando só a call fala. |
| 5 | Compartilhe uma janela. Numa **outra janela** (anônima), entre como B e clique em **Assistir** | B ouve o vídeo e **não** ouve a voz da call. A faixa de A não mostra aviso de eco da call. Se A assistir alguém, essa tela começa muda, com o aviso "O auxiliar manda o som deste navegador também…". |
| 6 | Com B assistindo, mexa em **Atraso do áudio** | O "buffer" ao lado do medidor sobe junto (~50 ms + o atraso). Ajuste até a boca bater com o som num vídeo com fala. Anote o valor bom. |
| 7 | **Feche o Discord** (sair de verdade, pela bandeja) | Em até ~2 s: "Conectado. O Discord está fechado: vai o som do PC inteiro." Abra o Discord de novo: volta a "sem o Discord". |
| 8 | Feche o auxiliar (Ctrl+C) durante a transmissão | "O auxiliar desconectou. Tentando de novo…" A transmissão continua, sem som. Abra o auxiliar de novo: como o código mudou, aparece "Código incorreto". Digite o novo: o som volta sem parar a transmissão. |
| 9 | Pare de compartilhar. Feche o auxiliar e clique em **Compartilhar** com "Auxiliar" escolhido | Compartilha com o **áudio do navegador** e avisa "O auxiliar não está conectado: usando o áudio do navegador." |
| 10 | Com o auxiliar conectado em A, recarregue a página de A | Reconecta sozinho com o código lembrado (sem clicar). |
| 11 | Com A transmitindo pelo auxiliar, abra o site em **outra aba** (mesma janela) | A outra aba mostra "O auxiliar está conectado em outra aba…" e **não** derruba o som de A. |
| 12 | Erre o código **5 vezes** | Na janela do auxiliar: "5 tentativas erradas: o código foi trocado." e um código novo. O antigo deixa de valer. |
| 13 | Firefox: escolha Auxiliar, conecte e compartilhe | Funciona também: o som vem do auxiliar, não do navegador. Anote se o Firefox reclamar de "conteúdo misto". |

### Produção (depois de um deploy, com a sua ordem)
Abra o auxiliar **sem** `--dev`. O site em `https://pragas-telas.pragas-telas.workers.dev` precisa
conectar a `ws://127.0.0.1:47913`.

| # | Faça | Esperado |
|---|---|---|
| 1 | Escolha Auxiliar e clique em Conectar | O Chrome/Edge 147+ deve perguntar sobre **acessar a rede local** (ou "dispositivos locais"). Clique em Permitir: conecta. **Anote o texto exato do pedido e a versão do navegador.** |
| 2 | Recarregue a página | Reconecta sozinho, sem perguntar de novo. |
| 3 | Em outro perfil, **bloqueie** a permissão e tente | "O navegador bloqueou o acesso ao auxiliar…" com o caminho para liberar. |
| 4 | Abra `http://localhost:8787` (dev) com o auxiliar **sem** `--dev` | Não conecta ("Auxiliar não encontrado…"), e o auxiliar registra "Conexão recusada: Origin não autorizado". |

### Automatizado (fase 2, etapa 1)
- `tests/auxiliar-protocolo.test.ts`: sobe o `.exe` de verdade em portas de teste, com `--tom`.
  - Handshake por TCP cru: aceita o Origin de produção e responde **403** sem Origin, com outro site, com variações
    (http://, subdomínio, barra no fim, maiúsculas, `null`), com Origin repetido, com Host não local e com outro caminho.
  - localhost só com `--dev`, e a porta não abre pelo IP da rede.
  - Código errado (4001, nenhum byte de áudio), mensagem inválida, versão, código certo (PCM 48 kHz estéreo),
    substituição (4002), `ocupado` (4005) e a troca do código depois de 5 erros.
  - É pulado, com aviso, sem o .NET SDK.
- `tests/auxiliar.test.ts`: constantes iguais no C# e no TS, buffer anti-engasgo (alvo, estéreo, deriva de
  ±0,3% por 2 minutos sem engasgo, 44,1 kHz, engasgo, descarte, atraso), estados da conexão,
  permissão de rede local com os três nomes, fallback da fonte de áudio e "a trilha nunca vai para o alto-falante".
- **Edge sem janela, com CDP** (auxiliar em `--tom`): conecta com o código, o medidor mexe, o atraso de 200 ms dá
  um buffer de ~240 ms, B recebe vídeo e áudio e ouve o tom de 440 Hz, a segunda aba não toma o auxiliar, e parar a
  transmissão não desconecta o auxiliar.

## Fase 2, etapa 2: abrir pelo site, fechar sozinho e assistir sem eco

Precisa do .NET 8 SDK (a etapa 3 entrega o `.exe` pronto). Deixe o Discord aberto numa call e um vídeo tocando
em outro programa.

### Preparação
```powershell
dotnet build auxiliar -c Release
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe registrar --dev   # pragas:// → este exe, aceitando localhost
npm run dev                                                       # outro terminal
```
O log fica em `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log` (abra no Bloco de Notas para conferir cada passo).

| # | Faça | Esperado |
|---|---|---|
| 1 | Em http://localhost:8787, entre numa sala, escolha **Auxiliar** e clique em **Abrir o auxiliar** | O Edge/Chrome pergunta se pode abrir o Pragas Telas. Confirme (marque "sempre permitir"). Em ~1 s: "Abrindo o auxiliar…" e depois "Conectado: som do PC sem o Discord e sem o msedge." (ou chrome). **Nenhuma janela preta** aparece. |
| 2 | Clique em **Compartilhar tela**, escolha uma janela | Compartilha. No log: "Capturando tudo, menos Discord.exe e msedge.exe (mistura por app)". |
| 3 | Em outra janela (anônima), entre como B e **assista** A | B ouve o vídeo do outro programa, não ouve a call. |
| 4 | Em A, **assista** a tela de B (B compartilhando uma aba com som, pelo "Do navegador") | A ouve B **com som** (sem começar mudo) e B **não** ouve o próprio som voltando pela tela de A. |
| 5 | Em A, desmarque **Tirar o som deste navegador** | "Conectado: som do PC sem o Discord." As telas que A assiste ficam mudas, com o aviso de eco. Marque de novo: volta ao passo 4. |
| 6 | Em A, clique em **Parar** | O auxiliar fecha na hora (log: "Encerrando: o site pediu"). O painel diz "O auxiliar abre sozinho quando você compartilhar…". |
| 7 | Clique em **Compartilhar tela** de novo | O seletor de tela abre **e** o auxiliar abre junto (sem pergunta, se marcou "sempre permitir"). O som entra em ~1 s. **Anote** se o Chrome deixou abrir o programa no mesmo clique do seletor. |
| 8 | Com A transmitindo pelo auxiliar, **feche a aba** de A | Em ~3 s o auxiliar fecha (log: "o site desconectou"). Confira no Gerenciador de Tarefas: nenhum `pragas-auxiliar.exe`. |
| 9 | Clique em **Abrir o auxiliar** duas vezes seguidas | Abre um só. No log: "Já havia um auxiliar aberto: o código novo foi entregue a ele." Conecta normalmente. |
| 10 | Abra o auxiliar à mão num terminal (`pragas-auxiliar.exe --dev`), conecte pelo código em "Abriu o auxiliar à mão?" e compartilhe/pare | Ao parar, o auxiliar **continua aberto** (só a captura para). |
| 11 | **Fallback:** rode `pragas-auxiliar.exe desregistrar`, limpe os dados do site (ou use outro perfil) e compartilhe com "Auxiliar" | Nada tenta abrir sozinho; compartilha com o áudio do navegador e avisa, igual à etapa 1. |
| 12 | Abra `pragas://iniciar?token=X` e `pragas://outra?token=ABCDEFGH` na barra de endereço | Nada acontece (o log diz "Endereço pragas:// recusado"). |

No fim, para limpar: `pragas-auxiliar.exe desregistrar`.

### Automatizado (fase 2, etapa 2)
- `tests/auxiliar-protocolo.test.ts`: aberto pelo `pragas://` usa o código da URL e fecha 3 s depois de a conexão
  cair; endereços recusados (sem token, token curto, outro caminho, outra ação, algo depois da URL) saem com 2;
  `encerrar` fecha na hora; já aberto → entrega o código pelo pipe e sai; `excluir_navegador` identifica o processo
  do cliente (o `node.exe` do teste) e `configurar` desliga; `registrar`/`desregistrar` num esquema de teste;
  autoteste do misturador.
- `tests/auxiliar.test.ts`: código de sessão (tamanho, alfabeto igual ao C#, sem viés), `urlIniciar`, estado
  "abrindo" (espera, tentativas, desistência, recusas toleradas), `encerrar`, `configurar` e os textos novos.
- Captura real (fora dos testes, porque depende do som do PC): com um tom tocando em outro processo e
  `excluir_navegador`, chegaram 3,95 s de áudio em 4 s com o tom; sem nada tocando, silêncio.

## Fase 2, etapa 3: baixar, instalar e atualizar o auxiliar

O melhor teste é num **PC sem .NET** (de um amigo, ou uma máquina virtual com Windows 10/11 limpo).

### Preparação (local)
```powershell
npm run publicar-auxiliar      # gera public/auxiliar/pragas-auxiliar.exe (~11,1 MiB) e versao.json
& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" desinstalar   # se já tinha instalado (ignore o erro se não)
npm run dev
```
Para o site local, o auxiliar precisa aceitar `localhost`: depois de instalar pelo arquivo baixado (passo 3), rode
`& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" instalar --dev --silencioso` para o `pragas://` levar `--dev`.
Em produção isso não é preciso.

| # | Faça | Esperado |
|---|---|---|
| 1 | Num perfil limpo do Edge/Chrome, entre numa sala e escolha **Auxiliar** | O painel mostra "Instalar o auxiliar (Windows 10 e 11)" **aberto**, com os 3 passos e o botão "Baixar o auxiliar (11,1 MB, versão 1.0.0)". |
| 2 | Clique em **Baixar o auxiliar** | Baixa `pragas-auxiliar.exe`. Anote se o navegador avisou "não é baixado com frequência" (Manter). |
| 3 | Abra o arquivo baixado | SmartScreen (se aparecer): "Mais informações" → "Executar assim mesmo" funciona como o passo 2 diz. Aparece a caixa **"Pronto!"**. A pasta `%LOCALAPPDATA%\Pragas-Telas` tem o exe e o log. **Não pediu administrador.** |
| 4 | (Só no local) rode o `instalar --dev --silencioso` da preparação. Volte ao site e clique em **Abrir o auxiliar** | O navegador pergunta se pode abrir o Pragas Telas; confirme. Conecta. O bloco "Instalar o auxiliar" some quando conectado. |
| 5 | Recarregue a página e compartilhe com "Auxiliar" | O bloco "Instalar" vem **fechado** (já instalado). O auxiliar abre sozinho no compartilhar. |
| 6 | Abra de novo o arquivo baixado enquanto transmite pelo auxiliar | "Pronto!" de novo, sem erro (o exe em uso vira `.old.exe`). A transmissão continua. Na próxima abertura, o `.old.exe` some. |
| 7 | **Atualização:** suba `<Version>` para `1.0.1` no csproj, rode `npm run publicar-auxiliar` e depois `& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" atualizar --atualizar-de http://localhost:8787/auxiliar/versao.json` | Log: "baixando a versão 1.0.1 (esta é a 1.0.0)" e "versão 1.0.1 instalada". Compartilhe de novo: o `pronto` traz `"app":"1.0.1"` (DevTools → Rede → WS). **Volte o csproj para 1.0.0** e publique de novo. |
| 8 | Rode `& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" desinstalar` | Caixa "foi removido". A pasta some em ~2 s e `pragas://` deixa de abrir. No site, o 1º compartilhar com "Auxiliar" mostra "Abrindo…" e, em ~20 s, "não encontrado" (a tela segue sem som). Pare e compartilhe de novo: agora usa o **fallback** (áudio do navegador, com aviso), porque o site esqueceu a instalação. |
| 9 | Sem `npm run publicar-auxiliar` (apague `public/auxiliar/`, rode `npm run build`) | O bloco "Instalar" diz "O arquivo do auxiliar ainda não foi publicado neste site." em vez do botão. |

### Produção (depois de um deploy, com a sua ordem)
| # | Faça | Esperado |
|---|---|---|
| 1 | Abra `https://pragas-telas.pragas-telas.workers.dev/auxiliar/versao.json` | O JSON com versão, SHA-256 e tamanho. |
| 2 | Repita os passos 1 a 6 acima no site publicado, **num PC sem .NET** | Igual, sem o passo do `--dev`. |
| 3 | Depois de um deploy com versão maior, compartilhe com o auxiliar e pare; compartilhe de novo | Na 1ª abertura o log mostra a atualização; na 2ª, o `pronto` traz a versão nova. |

### Automatizado (fase 2, etapa 3)
- `tests/auxiliar-protocolo.test.ts`: `instalar` numa pasta temporária (copia e registra um esquema de teste
  apontando para a cópia), a cópia roda `desinstalar` (tira o registro e a pasta some); `atualizar` contra um
  servidor HTTP local: versão maior troca o exe (o antigo vira `.old.exe`), versão igual não baixa, e recusa SHA
  errado, tamanho errado, arquivo fora da pasta, arquivo de outro site, JSON sem versão e http fora do PC.
- `tests/auxiliar.test.ts`: caminhos do download iguais aos do script de publicação e do C#, leitura do
  `versao.json` (o `index.html` do fallback SPA vira "não publicado"), texto do botão e os 3 passos com o SmartScreen.
- Feito à mão aqui, no exe publicado (cortado): `listar`, instalar/desinstalar numa pasta temporária, `atualizar`
  contra um servidor local e captura real com mistura (sem Discord e sem o navegador).

## Áudio em estéreo (Opus `stereo=1`)

| # | Faça | Esperado |
|---|---|---|
| 1 | A compartilha uma aba ("Do navegador") tocando um teste de estéreo (procure "left right stereo test" num site de vídeo). B assiste **com fone** | B ouve "esquerda" só no ouvido esquerdo e "direita" só no direito. Antes desta mudança, ouvia os dois nos dois lados. |
| 2 | O mesmo com "Auxiliar" (o vídeo tocando num programa, ou um jogo com som posicional) | Igual: lados separados. |
| 3 | Em B, abra `edge://webrtc-internals` (ou `chrome://`) | Na conexão de entrada, a descrição local (resposta) tem `a=fmtp:111 …;stereo=1`. |
| 4 | B no Firefox ou no Safari | Funciona (estéreo ou mono, conforme o navegador); a conexão **não** falha. |

Automatizado: `tests/transporte-p2p.test.ts` (o `opusEstereo` só mexe no fmtp do Opus; o espectador pede estéreo na
própria resposta e, se o navegador recusar o SDP alterado, usa a original). Medição no Edge: docs/DECISOES.md, 8f.

## Padrões automáticos: áudio e Máximo protegido (2026-12-22)
Nas etapas anteriores, onde se lê "escolha Áudio: Auxiliar / Do navegador / Nenhum", use agora **Avançado**.

### Áudio automático e download do auxiliar (Windows, Chrome/Edge)
| # | Passo | Esperado |
|---|---|---|
| 1 | Perfil novo do navegador (nada lembrado), sem o auxiliar instalado. Entre numa sala | Só o botão "Compartilhar tela" e as qualidades (**Máximo** marcado). Sem seletor de áudio. "Avançado" fechado. |
| 2 | Clique **Compartilhar tela** e escolha uma aba com som | Compartilha com o áudio do navegador. O `pragas-auxiliar.exe` **baixa sozinho** e abre o bloco com os 3 passos de instalação logo abaixo. |
| 3 | Pare e compartilhe de novo | Não baixa outra vez. |
| 4 | Instale pelo exe baixado e clique "Abrir o auxiliar" (ou compartilhe de novo) | O som passa a vir do auxiliar (sem o Discord). |
| 5 | Recarregue e compartilhe | O auxiliar abre sozinho (automático), sem perguntar nada no site. |
| 6 | **Avançado** → **Do navegador**, compartilhe | Som do navegador; o auxiliar não abre. Recarregue: continua "Do navegador". |
| 7 | **Avançado** → **Nenhum**, compartilhe | Sem áudio. **Avançado** → **Automático** volta ao normal. |
| 8 | **Fallback:** Firefox, ou um Mac/Linux | Nada baixa, nenhum painel do auxiliar. Compartilha como antes. |

### Máximo protegido (precisa de 4 ou 5 pessoas, ou 4 abas em PCs diferentes)
| # | Passo | Esperado |
|---|---|---|
| 1 | A compartilha um jogo em Máximo; B assiste | Detalhes: ~60 fps, até 10 Mbps. Nenhum aviso. |
| 2 | C entra para assistir | Na faixa de A: "Dividindo o upload entre 3 pessoas: 6,7 Mbps e 60 fps para cada pessoa." B não trava. |
| 3 | D e E assistem | "…entre 5 pessoas: 4 Mbps e 30 fps…". Ninguém congela; a imagem segue nítida a 30 fps. |
| 4 | Dois saem | O texto volta para 3 pessoas em até 2 s. |
| 5 | A limita o upload (ex.: Wi-Fi fraco, ou outro download pesado) | Em ~6 s: "Sua internet está no limite…" com bitrate menor; a imagem fica mais leve em vez de congelar. Tirando o limite, volta aos poucos (~10 s por passo). |
| 6 | PC sem placa de vídeo (ou H.264 em software) com 3 espectadores | "Seu PC está no limite…" e 30 fps. |
| 7 | Anote | Upload real de A (speedtest), nº de espectadores e se alguém travou. |
