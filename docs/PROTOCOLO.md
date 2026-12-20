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
| `sair` | `{}` | Sai da sala atual e volta para `no_lobby`. Sem efeito se já estiver no lobby. Encerra os `assistir` envolvidos (ver "Fluxo de assistir"). |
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
| `fim_assistir` | `de: string` | Enviado a quem `de` assistia quando `de` manda `parar_assistir`, sai ou troca de sala, ou desconecta. Quem recebe fecha a conexão de saída para `de`. |

`pedido_assistir` e `fim_assistir` foram aprovados em 2026-12-19. Eles existem para que
o servidor nunca precise montar nem interpretar o conteúdo de `sinal`.

## Senha do servidor e Origin (etapa 6)
- **Origin.** O Worker só aceita o handshake de `/ws` se o cabeçalho `Origin` for exatamente a
  origem do próprio site (mesmo esquema, host e porta). Se faltar ou for outra, a resposta é
  **HTTP 403**, antes de acordar o Durable Object (RFC 6455, seção 10.2).
- **Senha configurada (`SENHA_SERVIDOR`).** O `hello` precisa trazer `codigo` igual à senha.
  - O código é conferido **antes** do nick, com comparação em tempo constante.
  - Código errado ou ausente gera `erro {codigo: "senha_incorreta"}` e soma uma tentativa no
    attachment da conexão, sem timers.
  - Na 5ª tentativa errada, o servidor responde `erro {codigo: "tentativas_excedidas"}` e fecha a conexão.
  - Quem não passou pela senha não aparece no `lobby` e só pode mandar `hello`.
- **Sem senha configurada (dev).** Qualquer `hello` é aceito, e o servidor avisa uma vez no console
  que está aberto. O deploy exige o secret (`secrets.required` no `wrangler.jsonc`).
- **Mudança aprovada em 2026-12-19.** `codigo_invalido` virou `senha_incorreta` (o nome que o
  usuário pediu), e entrou `tentativas_excedidas`.

## Link direto da sala (só no cliente)
`#/sala/1` a `#/sala/4` na URL. Quem abre o link digita o nick e, depois do `bem_vindo`,
o cliente envia `entrar` para essa sala. A mesma tela de entrada pede o código do servidor. O hash acompanha a sala atual, e voltar/avançar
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
| `senha_incorreta` | Senha do servidor errada ou ausente. A conexão **continua aberta** para outra tentativa (outro `hello`). |
| `tentativas_excedidas` | 5ª tentativa errada na mesma conexão. O servidor fecha a conexão em seguida (código WebSocket 1008). |
| `sala_inexistente` | `sala` fora de `sala-1..sala-4`. |
| `sala_cheia` | A sala já tem 6 pessoas. |
| `fora_da_sala` | Ação que exige estar numa sala. |
| `alvo_invalido` | `alvo`/`para` não existe, não está na mesma sala ou não está ao vivo. |

## Fluxo de assistir (WebRTC, etapa 5)
1. B manda `assistir {alvo: A}`. O servidor confere: B numa sala, A na **mesma** sala e `ao_vivo`
   (senão `erro {codigo: "alvo_invalido"}` ou `"fora_da_sala"`). Registra que B assiste A e manda
   `pedido_assistir {de: B}` para A. Pedir de novo é permitido ("Tentar de novo").
2. A cria `RTCPeerConnection`, adiciona a faixa de vídeo (e a de áudio, se houver) e manda
   `sinal {para: B, dados: {papel: "emissor", sdp: offer}}`.
3. B responde com `sinal {para: A, dados: {papel: "espectador", sdp: answer}}`. Os candidatos ICE
   vão em `sinal` também (trickle). Candidatos que chegam antes da descrição remota ficam numa fila.
4. Para parar, B manda `parar_assistir {alvo: A}`; o servidor manda `fim_assistir {de: B}` para A.
5. Se A parar de compartilhar (`compartilhando {ativo: false, audio: false}`), o `lobby` mostra
   `ao_vivo: false`, B fecha a conexão e o servidor descarta os pedidos pendentes.
6. Se B sair da sala, trocar de sala ou desconectar, o servidor manda `fim_assistir {de: B}` a
   cada pessoa que B assistia. Quem assistia B percebe pelo `lobby` (B sumiu da sala ou não está
   mais ao vivo) e fecha sozinho.

`fim_assistir {de: X}` sempre significa "X parou de assistir **você**": quem recebe fecha a
conexão de **saída** para X. Assim não há ambiguidade quando duas pessoas se assistem.

`sinal` só vale entre pessoas da **mesma** sala (senão `alvo_invalido`). O servidor repassa
`dados` sem ler nem alterar (há teste).

### Formato de `dados` (decidido só pelo cliente, `src/cliente/rtc/p2p.ts`)
`{ papel: "emissor" | "espectador", sdp?: RTCSessionDescriptionInit, candidato?: RTCIceCandidateInit }`

`papel` é o papel de **quem envia**. Ele separa as duas conexões quando A assiste B e B
assiste A ao mesmo tempo (uma conexão por sentido). O candidato `null` (fim da coleta) não é
enviado, como recomenda a MDN.
