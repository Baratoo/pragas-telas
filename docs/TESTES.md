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
| 1 | Em A, olhe o topo da sala | Botão roxo "Compartilhar tela" e caixa "Incluir áudio" **marcada**. |
| 2 | Em A, clique "Compartilhar tela", escolha uma **aba** que esteja tocando vídeo e deixe marcado "Compartilhar áudio da aba" | Aparece a faixa "Você está compartilhando" com o botão vermelho **Parar**. A sua área mostra a aba. **Você não ouve o som duas vezes**: a miniatura é muda e o som da aba continua tocando normal. |
| 3 | Olhe B (lobby ou sala) | Em tempo real, o nick de A ganha o selo **AO VIVO** roxo-claro **com ícone de som**. |
| 4 | Em A, clique **Parar** | A faixa some, a área volta ao rato e, em B, o selo AO VIVO some. |
| 5 | Em A, compartilhe uma **janela** e **desmarque** o áudio no seletor (ou escolha uma janela sem som) | Compartilha. Na faixa: "Sem áudio. Marque 'Compartilhar áudio do sistema' ou escolha uma aba." Em B: AO VIVO **sem** ícone de som. |
| 6 | Em A, desmarque "Incluir áudio" e compartilhe | O seletor não oferece áudio. Sem aviso. Em B: AO VIVO sem ícone de som. |
| 7 | No **Windows**, em A, compartilhe a **tela inteira** com "Compartilhar áudio do sistema" marcado | Aviso: "Quem estiver em call pode ouvir a própria voz. Considere compartilhar uma aba ou janela." |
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
| **Firefox** desktop | Botão presente. Caixa "Incluir áudio" desmarcada e desativada, com a nota "Compartilhar com áudio só funciona no Chrome/Edge do computador". Compartilha só vídeo; AO VIVO sem ícone de som. |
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
