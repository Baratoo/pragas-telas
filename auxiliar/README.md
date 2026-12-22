# Auxiliar de áudio (Windows)

Manda para o site o som do PC **sem** o Discord. Usa o loopback por processo do WASAPI
(`ActivateAudioInterfaceAsync` com `VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK`), com base no exemplo
ApplicationLoopback da Microsoft. Ele não toca o que captura. Protocolo, segurança e uso pelo site: [docs/AUXILIAR.md](../docs/AUXILIAR.md).

## Compilar
Precisa do .NET SDK 8. Na raiz do projeto:

```powershell
dotnet build auxiliar -c Release
```

O executável fica em `auxiliar/bin/Release/net8.0/pragas-auxiliar.exe`.

## Publicar (o .exe que os amigos baixam)
```powershell
npm run publicar-auxiliar   # autocontido, arquivo único, cortado: public/auxiliar/pragas-auxiliar.exe + versao.json
```
Não precisa de .NET em quem baixa. Para soltar uma versão nova, suba `<Version>` em `pragas-auxiliar.csproj`
antes do deploy: os auxiliares instalados se atualizam sozinhos (docs/OPERACAO.md).

## Servidor para o site
É um programa de janela: **sem argumentos, ele se instala** (é o duplo clique de quem baixou). Para servir, use
`servir` (ou qualquer opção):

```powershell
$exe = "auxiliar/bin/Release/net8.0/pragas-auxiliar.exe"
& $exe servir              # só aceita o site publicado; mostra o CÓDIGO para digitar no site
& $exe --dev               # aceita também http://localhost:8787
& $exe --dev --tom         # tom de teste de 440 Hz no lugar do som do PC
& $exe registrar --dev     # pragas:// passa a abrir ESTE exe com --dev (para testar o site local)
& $exe instalar --dev      # copia para %LOCALAPPDATA%\Pragas-Telas e registra (com --dev)
& $exe desinstalar         # tira o registro e apaga a pasta
& $exe atualizar           # confere a versão publicada agora
```
O log fica em `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log`.

## Diagnóstico (do antigo protótipo)
Gravam 20 s num WAV nesta pasta. Os WAVs ficam fora do git, porque podem conter vozes: apague-os depois.

```powershell
& $exe listar             # apps com sessão de áudio (ATIVA = tocando agora)
& $exe excluir            # tudo, MENOS o Discord e os filhos dele
& $exe incluir            # mostra a lista; você digita o número do app
& $exe excluir --pid 1234 --segundos 10
```

A cada segundo aparecem duas colunas:
- **CAPTURADO:** o nível do que foi gravado.
- **Medidor do Windows:** se o app estava tocando naquele segundo. Sem ele, "ZERO" não prova nada.

## O que já foi medido (Windows 10 Pro 22H2, build 19045)
- **A API funciona neste build**, embora a Microsoft documente o mínimo como 20348.
- Dois tons tocando ao mesmo tempo:
  - excluir um deles: ele cai abaixo de -150 dB, e o outro fica intacto;
  - incluir um deles: só ele aparece.
- **Limite:** o Windows cobre o processo alvo e os **filhos diretos**, mas **não os netos**. Hoje
  o Discord não é afetado: todos os processos dele são filhos diretos da raiz.
- Pelo servidor: 2,91 s de PCM em 3 s, excluindo o `Discord.exe`.
- **Ainda não testado:** a voz real numa call (roteiro em docs/TESTES.md) e o Discord tocando por outro
  dispositivo de saída.

## Se der erro
O auxiliar mostra a etapa que falhou, o HRESULT, o build e a causa provável.
- Porta 47913 ocupada: o auxiliar já está aberto.
- Porta reservada pelo Windows: veja com `netsh int ipv4 show excludedportrange protocol=tcp`.
