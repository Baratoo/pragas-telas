# Operação: Pragas Telas

Como publicar, soltar uma versão nova do auxiliar e resolver os problemas mais comuns.
Senha do servidor e como desfazer um deploy: [DEPLOY.md](DEPLOY.md).

## Deploy
Só com a sua ordem. Precisa do Node 22.19+ e do **.NET 8 SDK** (para gerar o auxiliar).

```powershell
npm run deploy   # = publicar-auxiliar + vite build + wrangler deploy
```

1. `scripts/publicar-auxiliar.mjs` gera o auxiliar autocontido em `public/auxiliar/`:
   - `pragas-auxiliar.exe`: arquivo único, sem precisar de .NET, cortado (trimmed) e comprimido. **~11,1 MiB** na 1.0.0.
   - `versao.json`: `{"versao","arquivo","sha256","tamanho"}`.
   - Os dois ficam fora do git (`.gitignore`) e são gerados de novo a cada deploy.
2. O Vite copia `public/` para `dist/`, e o Worker serve os dois como assets estáticos em `/auxiliar/…`.

**Limite da Cloudflare:** cada asset estático pode ter até **25 MiB**, no plano gratuito e no pago (até 20.000
arquivos no gratuito). Fonte: <https://developers.cloudflare.com/workers/platform/limits/>, linha "Individual
Static Asset file size", página atualizada em 2026-12-17 e lida em 2026-12-21. O script recusa um exe maior que isso.
Como `/auxiliar/*` não está em `run_worker_first`, o download é servido direto dos assets, sem rodar o Worker.

## Versão nova do auxiliar
1. Suba `<Version>` em `auxiliar/pragas-auxiliar.csproj` (ex.: `1.0.0` → `1.0.1`). Sem subir, ninguém atualiza.
2. `npm test` (os testes do auxiliar compilam e rodam o exe de verdade).
3. `npm run deploy` (com a sua ordem).

Como os auxiliares instalados se atualizam:
- Quando o site abre o auxiliar (`pragas://`), ele confere `https://<site>/auxiliar/versao.json` em segundo plano.
- Versão **maior**: baixa ao lado, confere tamanho e SHA-256, renomeia o exe em uso para `pragas-auxiliar.old.exe`
  e põe o novo no lugar. A transmissão atual segue com a versão velha; **a próxima** já usa a nova (e apaga o `.old`).
- Só baixa por HTTPS e só do próprio site. Falhou (sem internet, SHA errado): fica a versão atual e tenta na próxima.
- Mudou o protocolo (`VERSAO` em `Servidor.cs` e `VERSAO_AUXILIAR` no site)? Quem ainda tem a versão velha vê
  "Este auxiliar é de outra versão do site" uma vez; a atualização em segundo plano resolve na abertura seguinte.
  Evite: prefira campos novos opcionais, que as duas versões entendem.

## Onde ficam as coisas no PC de quem usa
| O quê | Onde |
|---|---|
| Programa | `%LOCALAPPDATA%\Pragas-Telas\pragas-auxiliar.exe` |
| Log (gira em 1 MB) | `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log` |
| Endereço `pragas://` | `HKCU\Software\Classes\pragas` (só o usuário; sem administrador) |
| No navegador | localStorage: `pragas-telas:auxiliar-instalado`, `pragas-telas:excluir-navegador`, `pragas-telas:atraso-auxiliar` |

Remover: `& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" desinstalar` (tira o registro e apaga a pasta).

## Problemas comuns
| Sintoma | Causa provável | O que fazer |
|---|---|---|
| "Abrir o auxiliar" não faz nada | Não instalado, ou o navegador bloqueou o `pragas://` | Baixe e abra o instalador de novo. No Chrome/Edge, confira se não marcou "não abrir" para o Pragas Telas (em `chrome://settings/content/protocolHandlers` / `edge://settings/content/protocolHandlers`). |
| "Abrindo o auxiliar…" e depois "Auxiliar não encontrado" | O programa abriu e fechou, ou a porta está ocupada | Leia o `auxiliar.log`. "Não deu para abrir a porta 47913": outro programa usa a porta, ou o Windows a reservou (`netsh int ipv4 show excludedportrange protocol=tcp`). |
| "O navegador bloqueou o acesso ao auxiliar" | Permissão de rede local recusada | Ícone ao lado do endereço → permitir "Rede local"/"Dispositivos locais" → recarregar. |
| SmartScreen bloqueia sem "Executar assim mesmo" | Política da empresa/escola no PC | Não dá pelo site; use "Do navegador". |
| Antivírus apaga o exe | Exe sem assinatura, baixado da internet | Libere o arquivo no antivírus, ou use "Do navegador". |
| O som de quem assiste vem da call também | Discord do navegador (não o programa), ou "Tirar o som deste navegador" desmarcado com a call no navegador | O auxiliar exclui o **programa** Discord. Use o Discord instalado. |
| Som picotando | PC ou aba sobrecarregados | O medidor no painel mostra "engasgos". Aumente um pouco o "Atraso do áudio". |

## Custos
O auxiliar não usa nada da Cloudflare além de servir dois arquivos estáticos. O áudio vai pelo mesmo WebRTC P2P
do vídeo. Continua tudo no plano gratuito (ver [DECISOES.md](DECISOES.md)).
