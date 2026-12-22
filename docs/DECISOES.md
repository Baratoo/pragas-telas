# Decisões técnicas: Pragas Telas

Números conferidos na documentação da Cloudflare e do MDN em 2026-12-19.
Confira de novo antes de mudanças grandes, porque os planos mudam.

## 1. WebRTC P2P em mesh, sob demanda
- **Por quê:** é grátis. O vídeo vai direto entre navegadores e não passa pela Cloudflare
  (exceto quando precisa de TURN). Um SFU (Cloudflare Realtime) gasta a franquia de egress.
- **Sob demanda:** o espectador só abre conexão com quem clicou em "Assistir". Na pior
  hipótese da sala cheia (6 pessoas, 6 compartilhando, todos assistindo todos), cada um envia
  5 streams. Isso pesa no upload de quem compartilha, mas raramente acontece de verdade.
- **Saída futura:** todo o código de rede fica atrás da interface `Transporte` em
  `src/cliente/rtc`, para dar para trocar por SFU depois sem mexer na interface.

## 2. Um único Durable Object
- **Por quê:** o lobby precisa ver as 4 salas de uma vez. Com um único DO, toda a presença
  fica num lugar só, sem coordenação entre objetos. O volume é pequeno: dezenas de conexões.
- **Plano gratuito:** só aceita o backend SQLite (`new_sqlite_classes` na migração).
- **Hibernation API:** usamos `ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose` e
  `serializeAttachment` (máx. 16.384 bytes por conexão) para guardar `{id, nick, sala, ao_vivo}`.
  Com isso, o DO não cobra duração enquanto ninguém manda mensagem.
- **Não usamos** `setTimeout`/`setInterval`/alarms no DO, porque impedem a hibernação.
  Keepalive via ping do protocolo, que não é cobrado.

## 3. Limites do plano gratuito (Workers Free)

| Recurso | Limite grátis | Observação |
|---|---|---|
| Requests de Worker | 100.000/dia (reset 00:00 UTC) | Ao estourar: erro 1027 (ou 429 nas rotas de `run_worker_first`). |
| CPU por request de Worker | 10 ms | O Worker só repassa para o DO, o que é leve. |
| Arquivos estáticos | Grátis e ilimitados | Não contam no limite de requests. 20.000 arquivos, 25 MiB cada. |
| Requests de DO | 100.000/dia | Conexão WS nova = 1 request. Mensagens recebidas contam 20:1. Mensagens enviadas não contam. |
| Duração de DO | 13.000 GB-s/dia | Hibernation reduz bastante. |
| SQLite (DO) | 5 GB total | Quase nada é guardado: o estado fica nos attachments. |
| Linhas lidas/escritas | 5 mi / 100 mil por dia | Quase não usamos. |
| Mensagem WS recebida | 32 MiB | Sinais têm poucos KB. |
| TURN (Realtime) | 1.000 GB/mês de egress grátis (compartilhado com SFU), depois US$ 0,05/GB | Só passa por TURN quem não consegue conectar direto. |

**Estimativa:** uma noite com 10 pessoas, 50 conexões P2P e ~30 mensagens de sinal cada dá
~1.500 mensagens recebidas. São ~75 requests cobrados, muito abaixo de 100.000/dia.

**Ao estourar um limite de DO no plano grátis:** as operações falham com erro, sem cobrança.

## 4. STUN/TURN
- STUN: `stun:stun.cloudflare.com:3478`, grátis e sem chave.
- TURN: credenciais de curta duração geradas no servidor em `/api/ice`, via
  `POST https://rtc.live.cloudflare.com/v1/turn/keys/{TURN_KEY_ID}/credentials/generate-ice-servers`
  com `Authorization: Bearer {TURN_KEY_API_TOKEN}` (segredo do Worker; nunca vai ao navegador).
  O TTL vai de 60 a 172.800 s.
- Sem chave TURN configurada, `/api/ice` devolve só o STUN e o app continua funcionando.
- A criação da chave TURN é feita pelo dono da conta no painel (etapa 7).

## 5. Celular só assiste
- MDN/BCD: `getDisplayMedia` **não** existe no Chrome Android, Firefox Android, Samsung Internet
  nem no WebView. No Safari iOS existe a partir da **versão 27**.
- Decisão atual: o botão "Compartilhar" só aparece quando `navigator.mediaDevices?.getDisplayMedia`
  existe **e** o dispositivo não é só de toque (`matchMedia('(hover: none) and (pointer: coarse)')`,
  sem olhar o nome do navegador). Assistir funciona em qualquer navegador com WebRTC.
- `getDisplayMedia` exige HTTPS (ou localhost) e gesto do usuário (clique).

## 6. Qualidade "texto" e "jogo"
- `track.contentHint = "detail"` (texto) ou `"motion"` (jogo).
- Suportado no Chrome 70+ e no Safari 12.1+. O **Firefox ignora**: sem erro, só não tem efeito.

## 6b. Áudio da transmissão (mudança de decisão aprovada em 2026-12-19)
- Regra antiga: "getDisplayMedia sempre com audio:false". **Regra nova: áudio apenas da
  transmissão, nunca microfone.** `getUserMedia` continua proibido.
- Opções usadas, conferidas no MDN, na doc do Chrome e no BCD:
  - `audio: true` (ou um objeto de constraints): o padrão é `false`. Há faixa de áudio só se a
    superfície escolhida tiver áudio e o usuário marcar "compartilhar áudio". Senão a promise
    resolve **sem erro e sem faixa de áudio**, então é preciso checar `stream.getAudioTracks().length`.
  - `systemAudio: "include" | "exclude"` (Chrome 105+, padrão "include"): é só uma dica.
  - `windowAudio`: ver 6d.
  - `audio: { suppressLocalAudioPlayback: false }` (experimental): `true` silenciaria o som local
    de quem compartilha, o que não queremos. Fica `false`.
- Onde o Chrome captura áudio (nota do BCD): "On Windows and ChromeOS, the entire system audio can be
  captured when sharing an entire screen. On Linux and macOS, only the audio of a tab can be captured."
- Suporte (BCD, `audio_capture_support`): **Chrome 74+ e Edge (desktop)**. Firefox, Safari,
  Chrome Android e Safari iOS: não.
- Detecção de suporte (etapa 4): **pelo recurso e pelo resultado, nunca pelo nome do navegador**
  (Opera GX e outros Chromium funcionam sem bloqueio). Código em `src/cliente/captura.ts`.
  1. **antes:** `getSupportedConstraints().suppressLocalAudioPlayback === true` indica que o navegador
     sabe capturar áudio de aba/sistema (só o Chromium tem essa restrição). Sem ela, a checkbox fica
     desmarcada e desativada, com o aviso "Compartilhar com áudio só funciona no Chrome/Edge do computador",
     e o app pede só vídeo (`audio: false`);
  2. **depois:** se pediu áudio e `getAudioTracks().length === 0`, avisa: "Sem áudio. Marque
     'Compartilhar áudio do sistema' ou escolha uma aba."
- Opções enviadas (mais as da seção 6d): `video: { frameRate: { ideal: 60 } }`, `audio: { suppressLocalAudioPlayback: false }` (ou `false`),
  `systemAudio: "include"` (ou `"exclude"` sem áudio), `selfBrowserSurface: "exclude"`,
  `surfaceSwitching: "include"`, `monitorTypeSurfaces: "include"`. Opções desconhecidas são ignoradas
  por Firefox e Safari.
- Erros: `NotAllowedError` (cancelou o seletor) vira só "Compartilhamento cancelado." em texto discreto.
  O MDN não confirma o nome do erro do cancelamento; no Chrome é `NotAllowedError`.
- A miniatura local recebe **só a faixa de vídeo** (`new MediaStream([video])`) e `muted = true`:
  ninguém ouve a si mesmo.
- Eco: `videoTrack.getSettings().displaySurface` retorna `"monitor"` (tela inteira), `"window"` ou
  `"browser"` (aba). Se for `"monitor"` com faixa de áudio, aparece o aviso de eco: o áudio do sistema
  inclui a call de voz e as telas que você está assistindo. A sugestão é compartilhar uma aba ou janela.
- Banda: o áudio Opus usa pouca banda (dezenas de kbps) perto do vídeo. Não muda os limites gratuitos.

## 7. Front sem framework (aprovado em 2026-12-19)
- TypeScript puro com Vite, sem React: são 3 telas simples (nick, lobby, sala), menos
  dependências e um bundle menor.
- Vite gera `dist/`, e o Worker serve esses arquivos com `assets.directory = "./dist"` e
  `run_worker_first: ["/api/*", "/ws"]`.
- Dev: `vite build --watch` junto com `npx wrangler dev` (porta 8787), os dois iniciados por
  `npm run dev` (script `scripts/dev.mjs`). **Não** usar `@cloudflare/vite-plugin`.

## 8. Paleta: única exceção
- O botão "Parar" é vermelho discreto. É a **única** cor fora da paleta e fica definida como
  variável em `src/cliente/ui/tema.css` (aprovado em 2026-12-19).

## 6c. Qualidade, grade e eco (etapa 7, 2026-12-19)
- **Perfis, por espectador** (em mesh, quem compartilha manda uma cópia para cada um, até 5):

  | Perfil | `contentHint` | Resolução | fps máx. | Teto de bitrate | Sob aperto |
  |---|---|---|---|---|---|
  | Texto | `detail` | a da captura (4K → 1440p) | 15 | 3 Mbps | mantém a resolução |
  | Jogo | `motion` | a da captura (4K → 1440p) | 30 | 5 Mbps | mantém a resolução |

  - **Regressão corrigida em 2026-12-19.** A primeira versão (Jogo: `motion`, `maintain-framerate`,
    720p; Texto: teto de 1,5 Mbps) deixou a imagem borrada.
    - Medido no Edge, 1080p em movimento: o Jogo enviava 320×180 e chegava a 853×480 em 15 s,
      porque com `motion` o navegador troca resolução por fps enquanto a estimativa de banda sobe.
    - O Texto ficava preso em 1,5 Mbps.
    - Agora os dois modos mantêm a resolução e só diferem em fps, teto e dica de codificação.
    - `tests/etapa7.test.ts` impede a volta disso.
  - **Diagnóstico.** No console (nível Verbose), `[qualidade]` mostra os `getParameters()` aceitos pelo navegador.

  - Aplicados com `RTCRtpSender.setParameters` (`maxBitrate`, `maxFramerate`,
    `scaleResolutionDownBy`, `degradationPreference`), logo depois de `getParameters`, como pede a MDN.
  - Aplicados ao criar a oferta, de novo ao conectar e na hora em que a qualidade muda.
  - Os tetos são máximos: cada conexão se ajusta à banda real. Com upload apertado e muitos
    espectadores, cai o fps, não a nitidez.
  - O padrão é **Jogo**, e a escolha fica lembrada no navegador.
- **Grade:** mostra só quem transmite (eu primeiro, enquanto compartilho). Quem só está na
  sala aparece na lista "Na sala". Os cartões são reaproveitados enquanto nada visível muda:
  tirar o vídeo da página derrubaria a tela cheia a cada atualização do lobby.
- **Tela cheia** fica no palco do vídeo, com a barra de som. **Ampliar** é só CSS: o cartão
  ocupa a largura toda da grade, e o Esc volta.
- **Modo eco:** enquanto eu compartilho a tela inteira com áudio, o que eu assisto também
  entra na minha transmissão.
  - As telas assistidas começam mudas, com aviso e botão para ativar o som.
  - As que já tocavam com som são silenciadas na hora.
  - Ao parar de compartilhar, o modo desliga.
- **HTTPS:** o próprio app troca `http://` por `https://` ao abrir, sem custo de Worker.
  Localhost e IPs ficam em http, para o dev. O `wrangler.jsonc` fixa `workers_dev: true` e
  `preview_urls: false`.

## 6d. Áudio de janela e preset Máximo (2026-12-21)
- **Opções novas do áudio:** `windowAudio: "window"` (só o som da janela) e `restrictOwnAudio: true`
  (tira da captura o som da própria página). Nunca `windowAudio: "exclude"` com `systemAudio: "include"`.
  - Detecção ao abrir a página, sem seletor: `restrictOwnAudio` por `getSupportedConstraints()`;
    `windowAudio` por um getter numa chamada com `video: false`, que é sempre recusada.
  - Se o navegador recusar as opções com `TypeError`, o app tenta uma vez com as antigas.
  - **Limite em aberto:** a tabela da MDN (BCD, lida em 2026-12-21) diz que Chrome e Edge aceitam
    só `"exclude"` e `"system"`, **não** `"window"`, com `"system"` como padrão. O Edge 159 e o Opera GX 141
    aceitaram `"window"` sem erro, mas isso não prova que respeitam: a janela **pode** sair com o som
    do sistema inteiro (com a call). Só o roteiro manual de docs/TESTES.md responde. Aba é a opção segura.
- **Máximo:** `motion`, 60 fps, teto de 10 Mbps por espectador, resolução da captura (4K → 1440p),
  `maintain-resolution`. Com 5 espectadores, seriam até 50 Mbps de upload. Desde 2026-12-22 é o padrão, com a proteção da seção 8g.
- **Captura:** pede `frameRate: { ideal: 60 }` em todos os presets (o limite de cada um é do emissor),
  para trocar de preset sem escolher a tela de novo. Largura e altura nunca são pedidas.
- **Codec em hardware, só no Máximo:** `mediaCapabilities.encodingInfo` (tipo `webrtc`) em 1080p60.
  - Ordem: H.264, AV1, VP9. Só vale se o navegador responder `powerEfficient` para o codec e **não** para
    VP8 (se disser "sim" para tudo, a resposta não é confiável). Sem certeza, os codecs não mudam.
  - `setCodecPreferences` só reordena; os outros codecs ficam como reserva.
  - A pergunta usa H.264 High 4.2, e o perfil negociado pode ser outro. A prova é o
    `encoderImplementation` nos detalhes da transmissão.
  - Entrar ou sair do Máximo refaz as conexões: o espectador vê um corte breve.
- **Detalhes e aviso:** `getStats` a cada 2 s, por espectador. Limitação por `cpu` ou `bandwidth` por mais
  de 5 s mostra o aviso.
- **Medido** no Edge 159 sem janela (Ryzen 5 5600, RTX 5060 Ti), 1080p60 sintético com movimento, 1 espectador.
  A CPU é do navegador inteiro: gera o vídeo, envia **e** assiste no mesmo PC.

  | Preset | Codificador | fps | Mbps | CPU do PC |
  |---|---|---|---|---|
  | (sem espectador) | nenhum | | | 3,0% |
  | Jogo | VP8, software | 29,9 | 5,0 | 9,6% |
  | Máximo | H.264, hardware (NVIDIA) | 57,0 | 3,5 | 5,2% |
  | Máximo sem hardware detectado | VP8, software | 55,8 | 10,0 | 14,7% |

## 8b. Senha do servidor e Origin (etapa 6, 2026-12-19)
- **Onde fica a senha.** O secret `SENHA_SERVIDOR` fica no `.dev.vars` local ou é definido com
  `wrangler secret put`. Quem cria os dois é o usuário (docs/DEPLOY.md).
- **Deploy sem senha é bloqueado.** `"secrets": {"required": ["SENHA_SERVIDOR"]}` no
  `wrangler.jsonc` faz `wrangler deploy` falhar se o secret não existir no Worker. No
  `wrangler dev`, falta de secret só gera aviso, e o app roda aberto.
- **Comparação em tempo constante.** Usa `crypto.subtle.timingSafeEqual`, como no exemplo
  oficial da Cloudflare. Quando os tamanhos diferem, compara o código consigo mesmo e nega. Fora
  dos Workers (testes no Node), usa um XOR acumulado equivalente.
- **5 tentativas por conexão.** O contador fica no attachment, sem timers.
  - **Interpretação do pedido.** O pedido dizia "código errado fecha a conexão" e também
    "5 tentativas por conexão", que só fazem sentido juntos se a conexão ficar aberta entre as
    tentativas. Por isso: tentativas 1 a 4 respondem `senha_incorreta` com a conexão aberta, e a
    5ª fecha a conexão.
  - **Limite conhecido.** O limite é por conexão: um script pode abrir outra conexão e tentar de novo. Para um grupo
    pequeno com um código combinado por fora, isso basta. Se virar problema, dá para pôr uma
    regra de rate limiting da Cloudflare em `/ws`. Antes, é preciso conferir o que o plano gratuito oferece.
- **Origin.** `/ws` só aceita `Origin` igual à origem do próprio site; o resto recebe 403
  (RFC 6455, seção 10.2). Isso protege contra outra página usando o navegador de alguém. Não
  barra scripts fora do navegador, que podem forjar o cabeçalho: para isso existe a senha.
- **Lembrar o código.** O navegador guarda o código no `localStorage` só depois que o servidor
  o aceitou. Se o servidor recusar o código, ele é esquecido.

## 8c. Auxiliar de áudio nativo (fase 2, etapa 1, 2026-12-21)
Protocolo e segurança: docs/AUXILIAR.md.
- **Servidor WebSocket feito sobre `TcpListener`**, com o handshake da RFC 6455 escrito à mão e o WebSocket da
  biblioteca padrão (`WebSocket.CreateFromStream`). Por quê:
  - Nenhum pacote novo.
  - O `HttpListener` (http.sys) casa o prefixo pelo `Host` e pode exigir `netsh http add urlacl` para `127.0.0.1`.
  - O Kestrel traria o framework ASP.NET Core, que pesa no executável autocontido da etapa 3.
  - E a conferência de Origin e Host fica explícita e testável (`Handshake.Avaliar`).
- **O código vai na 1ª mensagem, não na URL.** Uma recusa no handshake chega ao site como um fechamento
  1006 genérico. Assim, o Origin errado leva 403 antes do WebSocket, e o código errado volta como `token_incorreto`, o que
  deixa a mensagem para o usuário clara. Nenhum áudio sai antes do código certo.
- **Porta fixa 47913:** fica abaixo da faixa dinâmica do Windows (49152+), onde o Hyper-V e o WSL reservam portas. Nesta
  máquina, as reservas eram 5357, 13508, 50000-50059 e 53330-53829.
- **Silêncio quando nada toca:** o Windows não manda pacotes. O auxiliar preenche só o buraco, para o relógio do
  buffer do site não acumular erro.
- **Captura só com o site conectado**, e ela recomeça sozinha quando o Discord abre ou fecha (conferido a cada 2 s).
- **`substituir`:** só um clique toma o auxiliar de outra aba. A conexão automática recebe `ocupado`.
- **Permissão de rede local:** a doc oficial do Chrome lida em 2026-12-21 (de 2025) ainda dizia que o WebSocket não era
  cobrado. Artigos de 2026 dizem que é cobrado desde o Chrome 147, com a permissão `loopback-network`.
  O site trata os dois casos e só tenta conectar depois de um clique. O teste em produção vai confirmar.
- **Mono:** o Opus do WebRTC manda mono sem `stereo=1` no SDP. Medido no Edge sem janela: o tom estéreo chegou
  misturado em mono. Fica registrado como limite.

## 8d. Abrir pelo site e tirar o navegador da captura (fase 2, etapa 2, 2026-12-22)
- **`pragas://` em HKCU** (`Software\Classes\pragas`), sem administrador. O comando é `"<exe>" "%1"`, e o auxiliar só
  aceita `pragas://iniciar?token=…` como **último** argumento (parse manual: o `Uri` do .NET não trata bem esquemas
  desconhecidos). O endereço só traz o código; origens e porta não mudam por ele.
- **Código novo a cada abertura**, 16 caracteres gerados no site com `crypto.getRandomValues` (sem viés de módulo).
  Ele vai na URL do `pragas://`, mas o resto da segurança continua: Origin no handshake e código na 1ª mensagem.
- **Já aberto → pipe nomeado** só do usuário atual (`CurrentUserOnly`): o novo processo entrega o código ao antigo e
  sai. Sem pipe, uma segunda abertura brigaria pela porta.
- **Abrir só quando já se sabe que está instalado.** O navegador não diz se um esquema está registrado. O site
  guarda a versão do auxiliar quando ele conecta e só então abre o `pragas://` sozinho no clique de Compartilhar;
  antes disso, só pelo botão "Abrir o auxiliar". O `getDisplayMedia` vem antes no clique, para o seletor de tela
  nunca depender do `pragas://`.
- **Fecha sozinho só se foi aberto pelo site** (`encerrar`, 3 s sem conexão, 60 s sem ninguém). Aberto à mão,
  continua aberto: quem abriu à mão quer controlar.
- **Programa de janela (`WinExe`)** com log em `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log`: aberto pelo site, não
  pisca janela preta. Num terminal, ele se liga ao console do terminal (`AttachConsole`).
- **Navegador identificado pela tabela TCP do Windows**, não pelo site: análise de segurança em docs/AUXILIAR.md.
  O pior caso é sair menos som.
- **"Sem Discord e sem navegador" = soma de capturas por app no modo incluir**, porque o modo excluir aceita uma
  árvore só. Medido aqui: com um tom tocando noutro processo e o node.exe de fora, chegaram 3,95 s em 4 s, pico
  3283 (o tom a -20 dB); sem nada tocando, silêncio. Com a opção desligada, volta ao modo excluir da etapa 1.
- **Opção ligada por padrão**, porque o caso comum é transmitir um jogo e assistir aos outros no navegador. Para o
  som de uma aba, o site sugere "Do navegador".

## 8e. Instalação, distribuição e atualização do auxiliar (fase 2, etapa 3, 2026-12-22)
- **Hospedagem no próprio site** (assets estáticos do Worker). Antes de decidir, conferi o limite por arquivo:
  25 MiB por asset, nos dois planos (<https://developers.cloudflare.com/workers/platform/limits/>, "Individual
  Static Asset file size", página de 2026-12-17). O exe publicado tem ~11,1 MiB. Assim não há outro serviço, conta
  nem custo; o download vem do mesmo domínio que a pessoa já confia.
- **Publicação autocontida, arquivo único, cortada (`TrimMode=partial`) e comprimida.** Sem corte: 33,5 MiB, acima
  do limite. NativeAOT não dá (exige as ferramentas de C++ do Visual Studio, ausentes aqui). `partial` mantém o nosso
  assembly inteiro, por causa do COM do WASAPI. Avisos aceitos: IL2050 (suprimido no csproj, com motivo) e um
  IL2026 interno do .NET (`ComActivator`, usado só para expor classes .NET como servidor COM, o que o auxiliar não
  faz). O exe cortado foi testado: `listar`, captura real com mistura, instalar/desinstalar e atualizar.
- **O exe fica fora do git** e é gerado no `npm run deploy` (que passa a exigir o .NET 8 SDK).
- **Sem argumentos = instalar**, porque é o que acontece no duplo clique. Servir à mão passou a ser `servir`.
- **Atualização pelo próprio auxiliar, na abertura pelo site**, trocando o exe para a vez seguinte (sem reiniciar
  no meio de uma transmissão). Só versão maior; HTTPS; SHA-256 e tamanho do `versao.json`.
- **Sem assinatura de código** (certificado é pago). Por isso os passos explicam o SmartScreen.

## 8f. Áudio em estéreo (Opus `stereo=1`, 2026-12-22)
- **Por que era mono:** na RFC 7587 (6.1 e 7.1), `stereo` é a preferência de quem **recebe**, vale num sentido só,
  o padrão é 0, e quem envia "MUST NOT use stereo when stereo is 0". A resposta padrão do Chrome não traz `stereo`.
- **Medido no Edge sem janela** (tom só no canal esquerdo, duas conexões locais), RMS esquerdo/direito:
  - padrão: 0,106 / 0,106 (mono, metade do nível em cada lado);
  - `stereo=1` só na descrição remota de quem envia: 0,106 / 0,106 (não muda nada);
  - `stereo=1` também na oferta remota de quem recebe: 0,106 / 0,106;
  - `stereo=1` na resposta **local** de quem recebe: **0,212 / 0** (estéreo de verdade).
  O decodificador Opus do Chrome nasce com 1 canal sem `stereo=1` na descrição local do receptor.
- **Por isso, o espectador altera a própria resposta** (`createAnswer` → `opusEstereo` → `setLocalDescription`). Só a
  linha `a=fmtp` do Opus muda (função pura, com teste).
- **É seguro?** A libwebrtc tem um plano para restringir mudanças no SDP local. Esta está listada
  (`kAudioCodecsFmtpOpusStereo`) entre os **usos legítimos** (fase 2 do plano), sem bloqueio previsto. A saída
  planejada é o estéreo virar o padrão (webrtc:41480879). Fonte: `g3doc/todo/sdp-munging.md` da libwebrtc e
  `pc/sdp_munging_detector.cc`, lidos em 2026-12-22.
  Mesmo assim há uma rede de segurança: se `setLocalDescription` recusar o SDP alterado, o espectador usa a resposta
  original. O som cai para mono, mas a conexão não falha (há teste).
- **Custo:** o Opus em estéreo usa mais banda que o mono (dezenas de kbps, pouco perto do vídeo). Todo receptor já
  precisa decodificar estéreo (RFC 7587, 6.1). Vale também para "Do navegador" (aba e janela).

## 8g. Padrões: áudio automático e Máximo protegido (2026-12-22)
- **Áudio automático.** Sem seletor na tela principal: auxiliar se conectado ou instalado (Windows), senão o do
  navegador, como antes (fallback). "Nenhum" e "Do navegador" ficam em **Avançado** e só são lembrados quando
  escolhidos à mão; a chave antiga (`pragas-telas:fonte-audio`) é apagada, para quem tinha "Do navegador" por padrão
  passar ao automático.
- **Download automático.** No automático, no Windows, sem auxiliar e com o exe publicado (`/auxiliar/versao.json`
  válido), o 1º compartilhar baixa o exe (âncora com `download`, no mesmo clique, depois do `getDisplayMedia`) e abre
  o bloco "Instalar" com os 3 passos. **Uma vez por navegador** (`pragas-telas:auxiliar-baixado`): baixar a cada clique
  encheria a pasta Downloads. Depois, "Avançado" → "Instalar o auxiliar" baixa de novo.
- **Máximo por padrão, com orçamento de envio** (`rtc/orcamento.ts`). Em mesh, cada espectador é uma cópia
  codificada a mais no mesmo upload, e cada conexão estima a banda sozinha, sem saber das outras.
  Medido no Edge (RTX 5060 Ti, fonte 1080p60 com movimento, ruído e texto, conexões locais; 15 s de aquecimento e 6 s
  de medição):

  | Cenário | fps | Mbps por cópia | ms por quadro | QP |
  |---|---|---|---|---|
  | H.264 hw, 10 M/60, 1 espectador | 57,7 | 8,4 | 4,5 | 44,6 |
  | H.264 hw, 10 M/60, 4 espectadores | 57,8 | 10 (40 no total) | 7,7 | 43 |
  | H.264, 6 M/60 · 4 M/60 · 4 M/30 | 59 · 57 · 30 | | | 47,3 · 50,1 · 46,3 |
  | H.264, 2,5 M/60 | caiu para 31 | | | 51 (e "bandwidth", pelo próprio teto) |
  | VP8 software, 10 M/60, 1 · 3 espectadores | 56,5 · 41 | 9,9 · 7,4 | 8,5 · 23,3 | |
  | VP8 software, 5 M/30, 3 espectadores | 26,4 | | 17,5 | |

  Conclusões: com placa de vídeo, o gargalo é o **upload** (4 × 10 = 40 Mbps), não o PC. Sem codificador em
  hardware, 3 cópias a 60 fps passam do tempo de um quadro (16,7 ms), e o navegador **não** acusa "cpu"
  (`qualityLimitationReason` ficou "none"). Abaixo de ~5 Mbps por cópia, 30 fps dá imagem melhor (QP menor) que 60.
  E "bandwidth" aparece também por causa do nosso próprio `maxBitrate`, então não serve de sinal.
- **O que foi escolhido:**
  - **Orçamento total de 20 Mbps** dividido entre os espectadores, com o preset como teto e piso de 2 Mbps:
    Máximo dá 10 / 10 / 6,7 / 5 / 4 / 3,3 Mbps para 1 a 6 espectadores. 20 Mbps cabe na fibra comum de
    upload (é o dobro do Máximo antigo para 1 pessoa) e evita os 40-60 Mbps que derrubavam todo mundo junto.
    Jogo só é dividido a partir de 5 pessoas; Texto, nunca.
  - **30 fps abaixo de 5 Mbps por cópia** (medido acima).
  - **Internet:** sinal = `availableOutgoingBitrate` do par de candidatos escolhido, que é a estimativa real de
    cada conexão. Abaixo de 90% do teto em 3 leituras seguidas (~6 s), numa conexão com mais de 20 s (antes disso a
    estimativa ainda está subindo), o total vira 85% da soma das estimativas. Solta +15% a cada 5 leituras com
    sobra de 20%, até os 20 Mbps.
  - **PC:** codificar um quadro levando mais de 85% do tempo de um quadro (`totalEncodeTime`/`framesEncoded`),
    ou "cpu", em 3 leituras → 30 fps até trocar de preset ou parar (sem oscilar).
  - Espectador novo ou saindo recalcula na hora, em todas as conexões (`setParameters`, sem renegociar).
  - Na faixa de quem compartilha: "Dividindo o upload entre 4 pessoas: 5 Mbps e 60 fps para cada pessoa." (ou
    "Sua internet está no limite…" / "Seu PC está no limite…"). O aviso de trocar de preset só aparece quando
    nem isso resolve (já no piso, ou o PC no limite).
- **Descartado:** simulcast/SVC (precisa de SFU para valer a pena); uma cópia só para todos (o mesh exige uma
  codificação por conexão); confiar só na estimativa de cada conexão (elas competem entre si e todas engasgam).
- **Limite:** as medições foram locais (sem perda nem latência de verdade) e num PC com placa de vídeo. A reação à
  internet real fica para o roteiro de docs/TESTES.md.

## 9. Ambiente de desenvolvimento
- A documentação do wrangler diz que ele roda em "macOS 13.5+, Windows 11, and Linux".
  **O Windows 10 não é oficialmente suportado.** Funcionou até agora (instalação, `wrangler types`),
  mas qualquer comportamento estranho do wrangler local deve considerar isso primeiro.
- O wrangler 4.176 e o create-cloudflare 2.76 exigem Node >= 22.19. O Vite 8 exige Node 20.19+ ou 22.12+.
