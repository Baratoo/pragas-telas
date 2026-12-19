# Protocolo WebSocket: Pragas Telas

Transporte: WebSocket em `/ws`, mensagens JSON em texto, uma por frame.
Todo objeto tem o campo `tipo`. Os tipos ficam em `src/compartilhado/protocolo.ts`,
que é a fonte única da verdade e precisa espelhar este documento.

## Regras gerais
- Antes do `hello`, o servidor só aceita `hello`. Qualquer outra mensagem gera `erro {codigo: "nao_identificado"}`.
- O servidor **nunca interpreta** `dados` de `sinal` (SDP/ICE). Ele só confere que remetente
  e destinatário estão na mesma sala e repassa.
- IDs são gerados pelo servidor (UUID) e entregues em `bem_vindo`.
- Toda mudança de presença (entrar, sair, ao vivo, desconectar) gera `lobby` para **todos**
  os conectados.
- Mensagem inválida (JSON quebrado, tipo desconhecido, campo faltando, texto grande demais)
  gera `erro {codigo: "mensagem_invalida"}`, e a conexão continua aberta.

## Cliente → servidor

| tipo | campos | efeito |
|---|---|---|
| `hello` | `nick: string`, `codigo?: string` | Identifica a conexão. O nick é normalizado (NFC, sem espaços nas pontas) e precisa ter de 1 a 20 caracteres, sem caracteres de controle. Se já houver alguém com o mesmo nick (sem diferenciar maiúsculas), o servidor acrescenta um sufixo: "Léo", "Léo (2)", "Léo (3)", cortando o nick para o total caber em 20. O cliente descobre o próprio nick final procurando seu `id` no `lobby`. Um `hello` repetido só reenvia `bem_vindo` + `lobby`. `codigo` é obrigatório se o servidor tiver senha. Responde `bem_vindo` + `lobby`. |
| `entrar` | `sala: string` | Entra na sala (`"sala-1"` a `"sala-4"`). Se já estiver em outra, sai dela antes (e deixa de estar ao vivo). O **servidor** valida o máximo de 6 por sala: a 7ª pessoa recebe `erro {codigo: "sala_cheia"}` e continua onde estava. Entrar na sala em que já está não muda nada. |
| `sair` | `{}` | Sai da sala atual e volta para `no_lobby`. Sem efeito se já estiver no lobby. Encerra os `assistir` envolvidos (etapa 5). |
| `compartilhando` | `ativo: boolean`, `audio: boolean` | Marca ou desmarca o próprio `ao_vivo`. `audio` diz se a transmissão tem faixa de áudio de verdade. Com `ativo: false`, o servidor grava `audio: false`. Só funciona dentro de uma sala. |
| `assistir` | `alvo: string` | Pede para assistir `alvo`, que precisa estar na mesma sala e `ao_vivo`. |
| `parar_assistir` | `alvo: string` | Deixa de assistir `alvo`. |
| `sinal` | `para: string`, `dados: unknown` | Repassa `dados` para `para`, se os dois estiverem na mesma sala. |

## Servidor → cliente

| tipo | campos | quando |
|---|---|---|
| `bem_vindo` | `id: string` | Logo após um `hello` válido. |
| `lobby` | `salas: [{ id, nome, membros: [{ id, nick, ao_vivo, audio }] }]`, `no_lobby: [{ id, nick }]` | Após o `hello` e em toda mudança de presença, inclusive quando uma conexão cai. Sempre as 4 salas, na ordem. `audio` só é `true` quando `ao_vivo` também é; a UI mostra o ícone de som no selo AO VIVO. `no_lobby` lista quem está conectado (com `hello` aceito) e não está em nenhuma sala (aprovado em 2026-12-19). |
| `sinal` | `de: string`, `dados: unknown` | Repasse de um `sinal` enviado por `de`. |
| `erro` | `codigo: string` | Ver códigos abaixo. |
| `pedido_assistir` | `de: string` | Enviado ao `alvo` quando `de` manda `assistir` válido. Quem compartilha cria a oferta WebRTC. |
| `fim_assistir` | `de: string` | Enviado à outra ponta quando um lado manda `parar_assistir`, sai da sala ou desconecta. Fecha a conexão P2P. |

`pedido_assistir` e `fim_assistir` foram aprovados em 2026-12-19. Eles existem para que
o servidor nunca precise montar nem interpretar o conteúdo de `sinal`.

## Link direto da sala (só no cliente)
`#/sala/1` a `#/sala/4` na URL. Quem abre o link digita o nick e, depois do `bem_vindo`,
o cliente envia `entrar` para essa sala. O hash acompanha a sala atual, e voltar/avançar
do navegador troca de sala. Não há mensagem nova no protocolo.

## Segurança dos nicks
O nick é texto digitado por outras pessoas. A UI **sempre** exibe nicks com `textContent`
(ou nós de texto) e **nunca** com `innerHTML`, `outerHTML`, `insertAdjacentHTML` ou
`document.write`. Um teste em `tests/` garante isso.

## Códigos de erro

| codigo | significado |
|---|---|
| `mensagem_invalida` | JSON inválido, tipo desconhecido ou campos errados. |
| `nao_identificado` | Mensagem antes do `hello`. |
| `nick_invalido` | Nick vazio, longo demais ou com caracteres de controle. |
| `codigo_invalido` | Senha do servidor errada ou ausente. A conexão é fechada em seguida. |
| `sala_inexistente` | `sala` fora de `sala-1..sala-4`. |
| `sala_cheia` | A sala já tem 6 pessoas. |
| `fora_da_sala` | Ação que exige estar numa sala. |
| `alvo_invalido` | `alvo`/`para` não existe, não está na mesma sala ou não está ao vivo. |

## Fluxo de assistir (WebRTC)
1. B manda `assistir {alvo: A}`; o servidor manda `pedido_assistir {de: B}` para A.
2. A cria `RTCPeerConnection`, adiciona a faixa de vídeo (e a de áudio, se houver) e manda `sinal {para: B, dados: {sdp: offer}}`.
3. B responde com `sinal {para: A, dados: {sdp: answer}}`. Os candidatos ICE vão em `sinal` também.
4. Para parar, B manda `parar_assistir {alvo: A}`; o servidor manda `fim_assistir {de: B}` para A.
5. Se A parar de compartilhar (`compartilhando {ativo: false, audio: false}`), o `lobby` mostra `ao_vivo: false`,
   B fecha a conexão e o servidor descarta os pedidos pendentes.

O formato de `dados` é decidido só pelo cliente (`src/cliente/rtc`). Sugestão:
`{ sdp?: RTCSessionDescriptionInit, candidato?: RTCIceCandidateInit }`.
