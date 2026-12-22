# Senha do servidor e deploy: Pragas Telas

Tudo aqui foi conferido na documentação da Cloudflare em 2026-12-19:
[Secrets](https://developers.cloudflare.com/workers/configuration/secrets/),
[comandos do Wrangler](https://developers.cloudflare.com/workers/wrangler/commands/workers/) e
[workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

**Quem faz o quê.** Login, senha e qualquer coisa que peça um valor secreto são feitos **por você**,
no seu terminal. O Claude nunca vê a senha, nunca lê o `.dev.vars` e só roda o deploy depois de
você escrever "pode fazer o deploy".

## Como a senha funciona
- O valor fica no secret `SENHA_SERVIDOR`. Ele nunca vai para o código, para o git nem para o navegador.
- O `wrangler.jsonc` declara `"secrets": { "required": ["SENHA_SERVIDOR"] }`. Por isso:
  - **`wrangler deploy` falha** se o secret não existir no Worker. O site nunca sobe aberto por engano.
  - **`wrangler dev` só avisa** ("Missing required secrets"). O app roda aberto e o servidor avisa
    no console que está sem senha.
- Quem entra digita o código na tela de entrada, junto com o nick. O navegador lembra o código
  depois que o servidor o aceita.
- Código errado: aparece "Código do servidor incorreto" e dá para tentar de novo na mesma
  conexão. Na **5ª** tentativa errada, o servidor responde `tentativas_excedidas` e fecha a conexão.
- A comparação é em tempo constante (`crypto.subtle.timingSafeEqual`, como no exemplo oficial
  da Cloudflare contra ataques de tempo).
- O WebSocket só aceita o próprio site: se o cabeçalho `Origin` for outro, a resposta é 403.

## 1. Senha no seu computador (dev): `.dev.vars`
Opcional. Sem ele, o dev roda aberto. Com ele, você testa a tela de código localmente.

No PowerShell, na pasta do projeto:
```powershell
notepad D:\pragas-telas\.dev.vars
```
O Bloco de Notas pergunta se quer criar o arquivo: **Sim**. Escreva uma única linha, trocando
o valor pelo código que quiser usar no dev:
```
SENHA_SERVIDOR="troque-por-um-codigo-de-teste"
```
Salve com **Codificação: UTF-8** e feche. O arquivo já está no `.gitignore`.

- Prefira o Bloco de Notas a `Set-Content` ou `Out-File`. Esses comandos deixam a senha no
  histórico do PowerShell, e no PowerShell 5.1 o `Out-File` grava um BOM que pode estragar a
  primeira linha.
- Use `.dev.vars` **ou** `.env`, não os dois (regra da Cloudflare).
- Depois disso, `npm run dev` já pede o código. Para voltar ao modo aberto, apague o arquivo.

## 2. Senha em produção: `wrangler secret put`
Faça isto **antes** do primeiro deploy (sem o secret o deploy falha, de propósito).

```powershell
npx wrangler login
```
Abre o navegador para você autorizar o Wrangler na sua conta Cloudflare.

```powershell
npx wrangler whoami
```
Confere em qual conta você está.

```powershell
npx wrangler secret put SENHA_SERVIDOR
```
- Se o Worker `pragas-telas` ainda não existir, o Wrangler pergunta *"There doesn't seem to be a
  Worker called "pragas-telas". Do you want to create a new Worker with that name and add secrets
  to it?"*. Responda **Y**. Isso cria o Worker, ainda vazio, só para guardar o secret.
- Depois ele pede o valor. **Digite a senha ali, no prompt, e não na linha de comando.**
- `secret put` publica uma nova versão do Worker na hora. Para trocar a senha depois, rode o
  mesmo comando de novo. Como isso republica o Worker, quem estiver conectado pode cair e vai
  precisar entrar de novo, já com o código novo.
- Passe o código para a galera **por fora** (no grupo/call). Nunca no git.

## 3. Deploy de teste
Desde a fase 2, etapa 3, o `npm run deploy` gera antes o auxiliar (`scripts/publicar-auxiliar.mjs`) e por isso
precisa do **.NET 8 SDK** na máquina. Versão nova do auxiliar e detalhes: [OPERACAO.md](OPERACAO.md).

Só depois do seu "pode fazer o deploy", o Claude roda:
```powershell
npm run deploy
```
Isso faz `vite build` (gera `dist/`) e depois `wrangler deploy`. O Worker sobe com o nome
`pragas-telas`, junto com os arquivos do front, o Durable Object `Lobby` (migração `v1`, backend
SQLite, permitido no plano gratuito) e o observability ligado.

- **Endereço:** `https://pragas-telas.<seu-subdominio>.workers.dev`, com HTTPS da Cloudflare.
- **Subdomínio:** se a conta ainda não tiver um subdomínio `workers.dev`, o Wrangler pode pedir para
  registrar um. Nesse caso o Claude para e você responde no seu terminal.
- **Custo:** dentro do plano gratuito (limites em docs/DECISOES.md). Ainda não há TURN, então
  não há custo de tráfego.

### Verificação depois do deploy
1. A URL abre com o cadeado (HTTPS).
2. O WebSocket conecta: código certo entra no lobby; código errado mostra "Código do servidor incorreto".
3. Um WebSocket aberto de outra origem recebe 403.
4. Roteiro completo: docs/TESTES.md, seção "Etapa 6".

### Deploy de teste feito em 2026-12-19
- **URL:** https://pragas-telas.pragas-telas.workers.dev (versão `afd0dc05-be0d-4017-aa40-cb64cdb461bb`).
- **Subdomínio novo:** o subdomínio da conta foi criado na hora do deploy. O certificado HTTPS
  (Let's Encrypt) levou cerca de 1 minuto para valer.
- **Verificado sem a senha real:**
  - certificado válido e página em HTTPS;
  - `/api/*` responde 404;
  - WebSocket `wss://` com a origem do site responde 101;
  - outra origem e Origin ausente recebem 403;
  - código ausente e código errado recebem `senha_incorreta`.
- **Pendências observadas:**
  - `http://` responde 200 em vez de redirecionar para `https://`. Sem HTTPS, o navegador não
    deixa compartilhar a tela.
  - O wrangler avisou que `workers_dev` e `preview_urls` estão ligados por padrão. As Preview URLs
    criam um endereço por versão, que também exige a senha.
  - Resolvido na etapa 7 (vale a partir do próximo deploy): o app troca para HTTPS sozinho, e o
    `wrangler.jsonc` fixa `workers_dev: true` e `preview_urls: false`.

### Deploy da etapa 7 (com a correção de nitidez), 2026-12-19
- **Versão** `12318e76-4e29-4a69-90fa-f37fea1e2bfc`, commit `6a6b38f`. Sem avisos de `workers_dev`/`preview_urls`.
- **Como foi publicado:** com `npx wrangler deploy` direto, porque um `vite build --watch` do dev
  já estava rodando e o `npm run deploy` recusou um segundo build. O `dist/` tinha sido gerado
  depois da última mudança no código.
- **Verificado:**
  - HTTPS e certificado válidos;
  - WebSocket 101;
  - Origin errada recebe 403;
  - código ausente e código errado recebem `senha_incorreta`;
  - o JS servido tem os presets novos;
  - `http://…/#/sala/2` abre em `https://…/#/sala/2`, num contexto seguro e com `getDisplayMedia` disponível.
- **Para voltar à etapa 6:** `npx wrangler rollback`.

### Deploy da fase 2 (auxiliar de áudio, etapas 1 a 3 e estéreo), 2026-12-22
- **Versão** `36c1046a-953d-46ff-ae9d-c0ed3702c0fb`, commit `7c0fcf8` (enviado ao GitHub junto: `214542b`,
  `34c61c7`, `590dc14`, `7c0fcf8`). Versão anterior: `12318e76-4e29-4a69-90fa-f37fea1e2bfc` (etapa 7).
- **Como foi publicado:** `npm run deploy` (publicar-auxiliar + vite build + wrangler deploy), depois de lint,
  238 testes e build verdes. 6 assets novos, entre eles `/auxiliar/pragas-auxiliar.exe` e `/auxiliar/versao.json`.
- **Auxiliar publicado:** versão 1.0.0, 11.686.093 bytes (11,14 MiB, abaixo dos 25 MiB por asset), SHA-256
  `45f86c9440cc8ee2a54b3ce7fff04d93b10d32c89227d89f853ab5cc6a5ae86f`. O exe não está no git (`public/auxiliar/`
  ignorado), e nenhum `.wav` foi versionado (conferido em `git ls-files` e no histórico; `*.wav` agora também é
  ignorado na raiz).
- **Verificado em produção:**
  - `GET /` 200 em HTTPS; `http://…/#/sala/1` abre em `https://…/#/sala/1` (o app troca sozinho, pelo JS);
  - `versao.json` 200 (`application/json`); o exe 200 (`application/octet-stream`), começa com `MZ`, e o
    **tamanho e o SHA-256 do download batem com o `versao.json`**;
  - WebSocket: sem Origin e com Origin de outro site, 403; com o Origin do site, abre, e `hello` sem código
    recebe `senha_incorreta` (a senha continua ativa);
  - **site sem auxiliar** (Edge sem janela, perfil limpo): tela de entrada normal, nenhum erro no console, e nada
    tenta abrir o `pragas://` nem pede permissão de rede local (só `pragas-telas:fonte-audio` no localStorage);
  - um arquivo inexistente em `/auxiliar/` devolve o `index.html` (fallback SPA): o site trata como "não publicado".
- **Falta testar à mão:** instalar pelo botão num PC sem .NET, o pedido de rede local do Chrome 147+ e o estéreo
  de fone (roteiros em docs/TESTES.md).
- **Para voltar à etapa 7:** `npx wrangler rollback 12318e76-4e29-4a69-90fa-f37fea1e2bfc -m "volta para a etapa 7"`.
  O botão de download some junto (os assets voltam com a versão). Quem já instalou o auxiliar fica com ele, mas o
  site antigo não o usa; para remover: `& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" desinstalar`.

## 4. Como desfazer
Escolha conforme o caso:

| Quero… | Comando (no seu terminal) | Efeito |
|---|---|---|
| Voltar para a versão anterior | `npx wrangler rollback` | Cria na hora um deploy com a versão anterior à última. Para uma versão específica: `npx wrangler versions list` e `npx wrangler rollback <ID-da-versão>`. |
| Tirar o site do ar, mas manter o Worker | Em `wrangler.jsonc`, `"workers_dev": false`, e `npm run deploy` de novo | O endereço `*.workers.dev` para de responder. Pelo painel também dá (Workers & Pages → pragas-telas → Settings → Domains & Routes → Disable), mas o próximo deploy religa se o `wrangler.jsonc` não mudar. |
| Apagar tudo | `npx wrangler delete pragas-telas` | Apaga o Worker e os recursos ligados a ele (Durable Object, secrets). Use `--dry-run` antes para ver o que seria apagado. |
| Trocar só a senha | `npx wrangler secret put SENHA_SERVIDOR` | Novo valor, nova versão publicada na hora. |

Não há dados para perder: o app não guarda nada além de quem está conectado agora.
