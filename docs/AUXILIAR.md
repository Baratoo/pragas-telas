# Auxiliar de áudio (Windows)

Programa nativo que manda para o site o som do PC **menos o Discord**. Assim a transmissão leva o
som do jogo ou do vídeo sem a voz da call. Fica em `auxiliar/` (C#, .NET 8) e usa o loopback por processo do WASAPI
(ver `auxiliar/README.md`).

O site funciona igual sem o auxiliar. Com ele instalado, o áudio da transmissão vem dele sozinho
(automático); sem ele, vai o áudio do navegador, como antes.

## Como roda (fase 2, etapa 2)
- **Aberto pelo site.** O auxiliar registra o endereço `pragas://` no Windows, em `HKCU\Software\Classes\pragas`
  (só para o usuário atual, sem administrador). No automático, com o auxiliar instalado, o clique em **Compartilhar tela** abre
  `pragas://iniciar?token=<código>`. O site gera um código novo de 16 caracteres a cada abertura e conecta sozinho.
  - Na 1ª vez, o Chrome/Edge pergunta se pode abrir o Pragas Telas (dá para marcar "sempre permitir").
  - O site só abre o `pragas://` sozinho depois que o auxiliar já conectou uma vez neste navegador
    (`pragas-telas:auxiliar-instalado` no localStorage). Antes disso, só pelo botão **Abrir o auxiliar**.
    Assim, quem não instalou não fica com cliques que não fazem nada.
- **Fecha sozinho** quando foi aberto pelo site (pelo `pragas://` ou com `--sair-sozinho`):
  - assim que o site manda `encerrar` (parou de compartilhar);
  - 3 s depois que a conexão cai (aba fechada, internet do site caiu, navegador fechado);
  - 60 s depois de abrir sem ninguém conectar.
- **Já aberto.** Se o site abrir o `pragas://` com um auxiliar já rodando, o novo entrega o código ao antigo por um
  pipe nomeado só do usuário (`PipeOptions.CurrentUserOnly`) e sai. O antigo passa a aceitar esse código.
- **Aberto à mão** (sem `pragas://`): continua como na etapa 1. Mostra um código de 6 caracteres e não fecha
  sozinho; o `encerrar` do site só para a captura. O código à mão fica no painel, em "Abriu o auxiliar à mão?".
- É um programa de janela (`WinExe`): aberto pelo site, não aparece janela preta. O que ele faria no console vai
  para `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log` (gira em 1 MB). Num terminal, também escreve no terminal.

```powershell
dotnet build auxiliar -c Release
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe servir     # à mão, produção: só aceita o site publicado (sem argumentos, ele se INSTALA)
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe --dev      # aceita também http://localhost:8787
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe registrar --dev   # registra o pragas:// apontando para este exe (com --dev)
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe desregistrar
```

Opções: `--porta N`, `--dev`, `--origem URL` (pode repetir), `--token CODIGO` (código fixo), `--tom` (tom de
teste no lugar do som do PC) e `--sair-sozinho`. O endereço `pragas://…` precisa ser o **último** argumento, e
só `pragas://iniciar?token=<6 a 32 caracteres do alfabeto>` é aceito; qualquer outra coisa sai com código 2.
O endereço não muda origens, porta nem nada além do código.
## Instalação e atualização (fase 2, etapa 3)
- **Distribuição:** `npm run publicar-auxiliar` gera um `.exe` autocontido (não precisa de .NET), arquivo único,
  cortado e comprimido: ~11,1 MiB. Vai em `public/auxiliar/` e é servido pelo próprio site, em
  `/auxiliar/pragas-auxiliar.exe`, com `/auxiliar/versao.json` ao lado. Limite da Cloudflare: 25 MiB por asset
  (fonte e detalhes em docs/OPERACAO.md).
- **1ª execução** (duplo clique no arquivo baixado, sem argumentos): copia-se para `%LOCALAPPDATA%\Pragas-Telas`,
  registra o `pragas://` apontando para a cópia e mostra "Pronto!". Se houver um auxiliar instalado rodando, o exe
  dele é renomeado para `.old.exe` (um exe em uso pode ser renomeado, não sobrescrito). Não precisa de administrador.
- **No site:** o painel do auxiliar tem "Instalar o auxiliar", aberto enquanto ele nunca conectou neste navegador,
  com o botão **Baixar o auxiliar** (tamanho e versão lidos do `versao.json`) e 3 passos, incluindo o aviso do
  SmartScreen ("Mais informações" → "Executar assim mesmo"). Sem o arquivo publicado (dev), avisa em vez do botão.
- **Atualização automática:** aberto pelo site, o auxiliar instalado confere o `versao.json` em segundo plano. Com
  versão maior, baixa, confere tamanho e SHA-256 e troca o exe para a próxima abertura. Regras de segurança:
  - só HTTPS (http só em 127.0.0.1/localhost, nos testes e no dev) e só do endereço do `versao.json`;
  - o nome do arquivo é simples (sem `/`, `..` ou outro site) e termina em `.exe`; tamanho até 64 MiB;
  - nunca fica sem exe: se a troca falhar no meio, o antigo volta;
  - quem controla o site já controla o botão de download, então a confiança é a mesma do download manual.
    O SHA-256 protege contra arquivo corrompido ou cortado. Sem assinatura de código (seria paga).
- **Desinstalar:** `pragas-auxiliar.exe desinstalar` tira o registro e apaga a pasta.

## Segurança
O perigo é **outro site** aberto no navegador conectar ao auxiliar e ouvir o som do PC.

1. **Só em 127.0.0.1.** O servidor escuta no loopback e nunca na rede. Pelo IP da rede, a conexão é recusada (há teste).
2. **Origin.** O navegador manda o Origin verdadeiro da página no handshake, e uma página não consegue forjá-lo.
   O auxiliar só aceita o upgrade com Origin **exatamente** igual a um destes:
   - `https://pragas-telas.pragas-telas.workers.dev` (sempre);
   - `http://localhost:8787` e `http://127.0.0.1:8787` (só com `--dev`);
   - os passados em `--origem`.

   Se o Origin for outro, faltar ou vier repetido, a resposta é **HTTP 403** e não há WebSocket.
3. **Host local.** O `Host` precisa ser `127.0.0.1:47913` ou `localhost:47913`. Isso barra o DNS rebinding.
4. **Código da sessão (token).** Depois do upgrade, a 1ª mensagem precisa trazer o código, em até 5 s.
   - A comparação é em tempo constante.
   - Código errado: `erro token_incorreto`, fechamento 4001 e nenhum áudio.
   - Na **5ª tentativa errada**, o código é trocado por um novo, e o antigo deixa de valer. Isso torna a força bruta inútil.
5. **Uma sessão por vez.**
   - Uma conexão nova e autorizada que vem de um clique (`substituir: true`) toma o lugar da anterior (4002).
     Isso cobre a aba recarregada.
   - A conexão automática da página (ao abrir, ou nas novas tentativas) manda `substituir: false`.
     Se outra aba estiver usando o auxiliar, recebe `ocupado` (4005), e a outra aba não cai.
   - Esse caso foi achado no teste do Edge: uma segunda aba com "Auxiliar" lembrado derrubava a transmissão da primeira.

6. **O endereço `pragas://` é estreito.** Qualquer página pode tentar abrir `pragas://…` (o navegador pergunta
   antes). O auxiliar só lê o código; Origin, porta e o resto continuam fixos. Um site malicioso que abrisse o
   auxiliar com um código que ele conhece ainda esbarraria no Origin (item 2). Abrir com um código novo não
   derruba ninguém: o código só troca para as **próximas** conexões, e a sessão atual segue.

### Tirar o navegador da captura (etapa 2)
Para quem compartilha assistir às telas dos outros no mesmo PC sem que esse som volte na transmissão, o auxiliar
tira da captura o navegador que está conectado a ele (`excluir_navegador`, ligado por padrão).

**Como identifica o navegador.** Pela própria conexão TCP local, sem confiar no site:
1. A conexão aceita é `127.0.0.1:<porta do cliente>` → `127.0.0.1:47913`. A tabela TCP do Windows
   (`GetExtendedTcpTable`, `iphlpapi`, sem administrador) diz o PID dono de cada ponta. A linha com
   aquela porta local pertence ao processo que conectou: no Chrome/Edge, o processo de rede.
2. Daí sobe pelos pais **de mesmo nome de executável** até a raiz do navegador (`chrome.exe`, `msedge.exe`),
   cuja árvore inclui o processo que toca o som.

**Por que é seguro** (código em `auxiliar/Rede.cs`):
- O PID vem do Windows, nunca do que o site manda, e só é consultado **depois** de a conexão passar pelo Origin
  e pelo código. A conexão está viva durante a consulta, então o PID não foi reaproveitado.
- Ao subir pelos pais, só aceita pai com o mesmo nome. Um PID de pai reaproveitado por outro programa para a subida.
- O auxiliar não lê nem escreve nada no outro processo: só passa o PID para a captura ignorar.
  **O pior caso é sair menos som** (excluir o processo errado), nunca vazar som ou dados.
- Se não achar o PID (não deveria acontecer), segue sem excluir o navegador e avisa `navegador: null`.

**Como captura "sem o Discord e sem o navegador".** O loopback por processo do Windows exclui **uma** árvore só.
Para excluir duas, o auxiliar faz o contrário (`auxiliar/Mistura.cs`): uma captura no modo **incluir** para cada app
com sessão de áudio (menos Discords, navegador e ele mesmo) e soma tudo. A lista é revista a cada segundo; um app
que começa a tocar entra em até ~1 s. Com a opção desligada, volta ao modo da etapa 1 (excluir um Discord).

**Limite conhecido.** Um programa já instalado no PC pode forjar o Origin. Mas esse programa já
conseguiria capturar o som sozinho, então o auxiliar não piora nada. A proteção é contra páginas da web.

## Protocolo
WebSocket em `ws://127.0.0.1:47913/audio`. Porta fixa **47913**: fica abaixo da faixa dinâmica do
Windows (49152+), onde o Hyper-V e o WSL costumam reservar portas.

| Sentido | Mensagem | Quando |
|---|---|---|
| site → auxiliar | `{"tipo":"ola","versao":1,"token":"K7P29Q","substituir":true,"excluir_navegador":true}` | 1ª mensagem, em até 5 s. O site tira espaços e hífens e põe em maiúsculas. `substituir` é opcional e vale `true` por padrão; só um clique manda `true`. `excluir_navegador` é opcional e vale `false` por padrão (o site manda `true`, a menos que a pessoa desmarque). |
| site → auxiliar | `{"tipo":"configurar","excluir_navegador":true\|false}` | A pessoa marcou ou desmarcou "Tirar o som deste navegador". A captura recomeça na hora. |
| site → auxiliar | `{"tipo":"encerrar"}` | Parou de compartilhar. O auxiliar aberto pelo site fecha; o aberto à mão só para a captura. |
| auxiliar → site | `{"tipo":"pronto","versao":1,"taxa":48000,"canais":2,"formato":"s16le","app":"1.0.0"}` | Código aceito. O áudio começa. `app` é a versão do programa (o site guarda para saber que o `pragas://` existe). |
| auxiliar → site | `{"tipo":"estado","fonte":"wasapi"\|"tom","excluindo":"Discord.exe"\|null,"discords":N,"navegador":"chrome.exe"\|null}` | Ao começar e sempre que o Discord abre ou fecha. `excluindo: null`: o Discord está fechado. `navegador`: o navegador tirado da captura, ou `null`. |
| auxiliar → site | `{"tipo":"erro","codigo":"...","detalhe"?:"..."}` | Ver códigos abaixo. |
| auxiliar → site | **binário**: PCM s16le, estéreo intercalado (E, D, E, D…), 48 kHz | Pacotes de cerca de 10 ms. Quando nada toca, o auxiliar completa com silêncio. |

| Erro | Fechamento | Significado |
|---|---|---|
| `mensagem_invalida` | 4000 | A 1ª mensagem não é um `ola` válido. |
| `token_incorreto` | 4001 | Código errado. O site **não** tenta de novo sozinho, porque cada tentativa conta. |
| (sem mensagem) | 4002 | Outra conexão autorizada tomou o lugar desta. |
| `versao_incompativel` | 4003 | Versão do protocolo diferente. |
| (sem mensagem) | 4004 | Nenhum `ola` em 5 s. |
| `ocupado` | 4005 | `substituir: false`, e outra aba está usando o auxiliar. O site mostra "conectado em outra aba" e não tenta de novo. |
| `captura_falhou` | não fecha | O WASAPI falhou. O auxiliar tenta de novo em 3 s; `detalhe` traz a etapa e o HRESULT. |

O protocolo fica em `auxiliar/Servidor.cs` e `auxiliar/Handshake.cs` (auxiliar) e em `src/cliente/auxiliar/protocolo.ts`
(site). `tests/auxiliar.test.ts` confere que porta, versão e códigos são iguais nos dois lados.

## No site
- **Áudio automático (2026-12-22):** não há mais seletor na tela principal. Auxiliar se estiver conectado ou
  instalado neste navegador; senão o do navegador (onde há áudio), senão nenhum. Em **Avançado** (abaixo da
  qualidade): Automático / Do navegador / Nenhum, lembrado só quando escolhido à mão, e "Instalar o auxiliar".
- **Sem o auxiliar, no Windows:** o 1º compartilhar no automático baixa o `.exe` sozinho (uma vez por navegador,
  só se o exe estiver publicado) e abre o bloco com os 3 passos de instalação no mesmo lugar. A tela vai com o
  áudio do navegador enquanto isso.
- **Compartilhar com o auxiliar:**
  - conectado: usa o auxiliar;
  - não conectado, mas já instalado neste navegador: o mesmo clique chama o `getDisplayMedia` (primeiro) e abre o
    `pragas://`. A trilha entra na transmissão em silêncio e o som começa quando o auxiliar conecta (estado
    "Abrindo…", tentativas a cada 0,5 s por até ~20 s);
  - ao parar, o site manda `encerrar` e o auxiliar fecha.
- **Fallback:** sem o auxiliar conectado nem instalado, o site usa o áudio do navegador, sem aviso. No Firefox e no Safari, a tela vai sem som.
- **Transmissão com o auxiliar:** o vídeo vem do `getDisplayMedia` com `audio: false`, e o áudio vem desta trilha:
  WebSocket → AudioWorklet (`src/cliente/auxiliar/processador.ts`) → `MediaStreamAudioDestinationNode` → `MediaStreamTrack`.
  A trilha **nunca** vai para o alto-falante, para quem compartilha não ouvir o som duas vezes.
- **Buffer anti-engasgo** (`src/cliente/auxiliar/buffer.ts`):
  - o som só começa quando o buffer junta 50 ms mais o atraso escolhido;
  - a diferença entre o relógio do PC e o da placa de som é corrigida variando a velocidade em no máximo ±0,5% (inaudível);
  - quando falta áudio, toca silêncio e volta a juntar;
  - quando sobra muito (a aba travou), o excesso é descartado.
- **Sincronia:** o slider "Atraso do áudio" vai de 0 a 500 ms. Se o som chegar antes da imagem, aumente.
- **Medidor de nível:** pico de -60 a 0 dB, a cada 100 ms, com o tamanho do buffer e os engasgos.
- **Eco:** com "Tirar o som deste navegador" marcado (padrão), dá para assistir com som enquanto transmite.
  Desmarcado, o auxiliar capta o navegador também, e as telas que você assiste começam mudas, como no modo eco da
  tela inteira. Para mandar o som de uma **aba**, use "Do navegador".
- **Permissão de rede local:** o Chrome 147+ pede permissão para um site público acessar o 127.0.0.1, inclusive por WebSocket.
  - O site só tenta conectar depois de um clique, ou sozinho quando a permissão já foi dada. Quem não usa o
    auxiliar nunca vê o pedido.
  - O nome da permissão mudou entre versões. O site consulta `loopback-network`, `local-network` e `local-network-access`.
  - Se a permissão for recusada, o site mostra como liberar.
  - A documentação oficial do Chrome lida em 2026-12-21 era de 2025 e ainda não cobria WebSocket.
    O comportamento real está no roteiro manual de docs/TESTES.md.

## Limites conhecidos
- **Estéreo:** o espectador pede Opus em estéreo (`stereo=1` na própria resposta; ver docs/DECISOES.md, 8f). Se um dia o
  navegador recusar essa mudança no SDP, a conexão segue em mono.
- O PCM passa pela thread principal da página, porque o WebSocket fica lá. Se a página travar, o buffer segura até
  cerca de 150 ms; acima disso, há descarte ou engasgo, e o medidor mostra.
- Com o navegador de fora (padrão), todos os Discords ficam de fora. Sem isso, com mais de um Discord aberto
  (ex.: o normal e o PTB), só um é excluído: o que tem sessão de som.
- No modo por app, um som que começa num app novo leva até ~1 s para entrar; apps sem sessão de áudio no
  Windows (raros) não entram.
- Abrir pelo `pragas://` precisa de um clique (regra do navegador). Se o Chrome não abrir o programa no clique de
  Compartilhar, o botão "Abrir o auxiliar" faz o mesmo.
- O Windows exclui o processo e os filhos diretos, mas não os netos (ver `auxiliar/README.md`).
