# Protótipo: áudio do PC sem o Discord (Windows)

Ferramenta de linha de comando que grava o som do PC **sem** o Discord, ou só de um app.
Usa o loopback por processo do WASAPI (`ActivateAudioInterfaceAsync` com
`VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK`), com base no exemplo ApplicationLoopback da Microsoft.
Ela não toca o que grava. Fica fora do app principal e não muda as dependências dele.

## Compilar
Precisa só do .NET SDK 8. Na raiz do projeto:

```powershell
dotnet build prototipo-audio-nativo -c Release
```

O executável fica em `prototipo-audio-nativo/bin/Release/net8.0/prototipo-audio.exe`.

## Rodar
```powershell
$exe = "prototipo-audio-nativo/bin/Release/net8.0/prototipo-audio.exe"
& $exe listar             # apps com sessão de áudio (ATIVA = tocando agora)
& $exe excluir            # 20 s de tudo, MENOS o Discord e os filhos dele
& $exe incluir            # mostra a lista; você digita o número do app (ex.: Video.UI.exe = Filmes e TV)
& $exe excluir --pid 1234 --segundos 10
```

A cada segundo, a ferramenta mostra duas colunas:
- **CAPTURADO:** o nível (RMS) do que foi gravado. O ruído de ±1 da conversão para 16 bits conta como ZERO.
- **Medidor do Windows:** se o app alvo estava tocando naquele segundo. Sem isso, "ZERO" não prova
  nada: pode ser só que ninguém falou.

O WAV (48 kHz, 16 bits, estéreo) fica nesta pasta, com o nome `excluir-…wav` ou `incluir-…wav`.
Esses arquivos ficam fora do git, porque podem conter vozes. Apague-os quando terminar.

## O que já foi medido (Windows 10 Pro 22H2, build 19045)
- **A API funciona neste build**, embora a Microsoft documente o mínimo como 20348.
- Dois tons tocando ao mesmo tempo (1000 e 1700 Hz, a -48 dB):
  - excluir um deles: ele cai abaixo de -150 dB, e o outro fica intacto;
  - incluir um deles: só ele aparece.
- **Limite:** o Windows cobre o processo alvo e os **filhos diretos**, mas **não os netos**.
  - Hoje o Discord não é afetado: todos os processos dele, inclusive o serviço de áudio,
    são filhos diretos da raiz.
  - Se aparecer um neto, a ferramenta avisa.
- **Ainda não testado:** a voz real numa call e o Discord tocando por um dispositivo de saída
  diferente do padrão do Windows.

## Se der erro
A ferramenta mostra a etapa que falhou, o HRESULT, o build (via `RtlGetVersion`) e a causa provável.
