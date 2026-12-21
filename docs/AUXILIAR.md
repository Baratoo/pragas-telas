# Auxiliar de áudio (Windows)

Programa nativo que manda para o site o som do PC **menos o Discord**. Assim a transmissão leva o
som do jogo ou do vídeo sem a voz da call. Fica em `auxiliar/` (C#, .NET 8) e usa o loopback por processo do WASAPI
(ver `auxiliar/README.md`).

O site funciona igual sem o auxiliar. O auxiliar só entra quando a pessoa escolhe
**Áudio: Auxiliar (sem Discord)** na sala.

## Como roda (fase 2, etapa 1)
- É um programa de console. Ele fica aberto em segundo plano enquanto você usa o site, e Ctrl+C fecha.
- Ao abrir, mostra um **código de 6 caracteres** (ex.: `K7P 29Q`), que muda cada vez que ele abre.
- No site, a pessoa escolhe "Auxiliar", digita o código e clica em **Conectar**.
- Só captura som enquanto há um site conectado e autorizado. Quando o site desconecta, a captura para.

```powershell
dotnet build auxiliar -c Release
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe            # produção: só aceita o site publicado
auxiliar/bin/Release/net8.0/pragas-auxiliar.exe --dev      # aceita também http://localhost:8787
```

Opções: `--porta N`, `--dev`, `--origem URL` (pode repetir), `--token CODIGO` (código fixo, para
testes e para a etapa 2) e `--tom` (manda um tom de teste no lugar do som do PC).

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

**Limite conhecido.** Um programa já instalado no PC pode forjar o Origin. Mas esse programa já
conseguiria capturar o som sozinho, então o auxiliar não piora nada. A proteção é contra páginas da web.

## Protocolo
WebSocket em `ws://127.0.0.1:47913/audio`. Porta fixa **47913**: fica abaixo da faixa dinâmica do
Windows (49152+), onde o Hyper-V e o WSL costumam reservar portas.

| Sentido | Mensagem | Quando |
|---|---|---|
| site → auxiliar | `{"tipo":"ola","versao":1,"token":"K7P29Q","substituir":true}` | 1ª mensagem, em até 5 s. O site tira espaços e hífens e põe em maiúsculas. `substituir` é opcional e vale `true` por padrão; só um clique manda `true`. |
| auxiliar → site | `{"tipo":"pronto","versao":1,"taxa":48000,"canais":2,"formato":"s16le"}` | Código aceito. O áudio começa. |
| auxiliar → site | `{"tipo":"estado","fonte":"wasapi"\|"tom","excluindo":"Discord.exe"\|null,"discords":N}` | Ao começar e sempre que o Discord abre ou fecha. `null`: o Discord está fechado, e vai o som do PC inteiro. |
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
- **Seletor "Áudio":** Nenhum, Do navegador (como antes) ou Auxiliar (sem Discord). A escolha fica lembrada.
  Sem nada lembrado, o padrão é o de antes: "Do navegador" onde há áudio, senão "Nenhum".
- **Fallback:** se "Auxiliar" estiver escolhido mas desconectado no clique de Compartilhar, o site usa o áudio
  do navegador e avisa. No Firefox e no Safari, a tela vai sem som.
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
- **Eco:** o auxiliar também capta o som do próprio navegador. Enquanto você transmite com ele, as telas
  que você assiste começam mudas, como no modo eco da tela inteira. A etapa 2 vai excluir o navegador.
- **Permissão de rede local:** o Chrome 147+ pede permissão para um site público acessar o 127.0.0.1, inclusive por WebSocket.
  - O site só tenta conectar depois de um clique, ou sozinho quando a permissão já foi dada. Quem não usa o
    auxiliar nunca vê o pedido.
  - O nome da permissão mudou entre versões. O site consulta `loopback-network`, `local-network` e `local-network-access`.
  - Se a permissão for recusada, o site mostra como liberar.
  - A documentação oficial do Chrome lida em 2026-12-21 era de 2025 e ainda não cobria WebSocket.
    O comportamento real está no roteiro manual de docs/TESTES.md.

## Limites conhecidos (etapa 1)
- O Opus do WebRTC envia **mono** por padrão. O auxiliar manda estéreo, mas o espectador ouve mono
  até alguém ligar `stereo=1` no SDP. Isso fica para depois; aqui o assunto é só o auxiliar.
- O PCM passa pela thread principal da página, porque o WebSocket fica lá. Se a página travar, o buffer segura até
  cerca de 150 ms; acima disso, há descarte ou engasgo, e o medidor mostra.
- Com mais de um Discord aberto (ex.: o normal e o PTB), só um é excluído: o que tem sessão de som.
- O Windows exclui o processo e os filhos diretos, mas não os netos (ver `auxiliar/README.md`).
