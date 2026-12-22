# Pragas Telas

App web 100% gratuito, estilo servidor do Discord, para o Pragas Club compartilhar telas
enquanto a call de voz rola em outro lugar. Nick → lobby com 4 salas fixas → sala
(máx. 6) → compartilhar a própria tela e assistir à dos outros. Vídeo e áudio **da
transmissão** (jogo, vídeo, aba). Sem microfone, sem chat, sem contas.

- O que faz e o que não faz: @docs/PRD.md
- Mensagens WebSocket: @docs/PROTOCOLO.md
- Etapas e critérios de pronto: docs/PLANO.md
- Por que cada decisão e limites do plano gratuito: docs/DECISOES.md

## Ambiente
- Windows, terminal **PowerShell**. Projeto em `D:\pragas-telas`.
- Não use comandos de bash (`rm`, `cp`, `export`, `jq`, `&&`). Use PowerShell ou scripts Node `.mjs`.
- Caminhos em configs e imports sempre com `/`.
- Node >= 22.19 (exigência do wrangler 4). Branch principal: `main`.
- Responda sempre em português do Brasil.

## Comandos
- Dev: `npm run dev` (roda `vite build --watch` + `npx wrangler dev`) → http://localhost:8787
- Build do front: `npm run build` (gera `dist/`)
- Testes: `npm test` (vitest)
- Lint/tipos: `npm run lint` (tsc --noEmit)
- Tipos do Worker: `npm run cf-typegen` (rode após mudar o wrangler.jsonc)
- Auxiliar publicado: `npm run publicar-auxiliar` (exe autocontido em `public/auxiliar/`, fora do git)
- Deploy: `npm run deploy` (publicar-auxiliar + build + `wrangler deploy`; precisa do .NET 8 SDK), **só com confirmação explícita do usuário na hora**.
  Senha, `.dev.vars`, `secret put` e como desfazer: docs/DEPLOY.md (passos feitos pelo usuário)

## Estrutura
- `src/compartilhado/protocolo.ts`: tipos das mensagens (fonte única, espelha PROTOCOLO.md)
- `src/servidor/`: Worker (`/ws`, `/api/ice`) e o Durable Object único
- `src/cliente/rtc/`: WebRTC atrás da interface `Transporte`
- `src/cliente/ui/`: telas, `tema.css`
- `public/`: `pragas-logo.png` (original, não alterar) e versões pequenas (`favicon.ico`,
  `favicon-32.png`, `favicon-192.png`, `logo-256.png`) geradas por `scripts/gerar-favicons.ps1`
- `scripts/`: `dev.mjs`, `testar-hello.mjs`, `testar-presenca.mjs`, `testar-salas.mjs`, `testar-senha.mjs` (testes de ponta a ponta com o dev rodando;
  mandam `Origin` e usam `CODIGO_TESTE` quando há senha)
- Commits no PowerShell 5.1: use `git commit -F arquivo` (aspas duplas em `-m` quebram os argumentos)
- `src/cliente/auxiliar/`: conexão com o auxiliar, buffer anti-engasgo (`buffer.ts`, puro) e o AudioWorklet
  (`processador.ts`, importado com `?worker&url`)
- `auxiliar/`: o auxiliar nativo (`dotnet build auxiliar -c Release`; `--dev`, `--tom` para testes; sem argumentos instala em `%LOCALAPPDATA%\Pragas-Telas`; `servir` à mão; `instalar`/`desinstalar`/`atualizar`; `registrar`/`desregistrar` o `pragas://` em HKCU; log em `%LOCALAPPDATA%\Pragas-Telas\auxiliar.log`). Comandos de
  diagnóstico do antigo protótipo: `listar`, `excluir`, `incluir`
- `src/cliente/captura.ts`: captura local com `getDisplayMedia` (capacidade pelo recurso, nunca pelo nome do navegador; testável com mocks)
- `tests/`: vitest · `docs/`: PRD, protocolo, plano, decisões, TESTES.md (roteiro manual por etapa), DEPLOY.md (senha e deploy), OPERACAO.md (deploy, versão nova do auxiliar, problemas comuns)
- Nicks na UI: sempre texto (`el()`/`textContent`), nunca `innerHTML` (há teste)

## Arquitetura (decidida; não mudar sem propor e esperar aprovação)
- Cloudflare Worker + static assets + **1 único Durable Object** (backend SQLite,
  `new_sqlite_classes`) para presença e repasse de sinalização via WebSocket.
  Nunca criar um DO por sala.
- WebSocket Hibernation API no DO (`ctx.acceptWebSocket`, `serializeAttachment`).
- Front em TypeScript com Vite.
- WebRTC P2P em mesh. O espectador só conecta a quem clicou "Assistir" (sob demanda).
- Captura com `getDisplayMedia`: **áudio apenas da transmissão, nunca microfone**
  (`getUserMedia` proibido). Áudio automático: auxiliar se instalado/conectado, senão o do navegador;
  em "Avançado", Nenhum / Do navegador. Com o auxiliar, `getDisplayMedia` vai com `audio: false`, e o som vem
  do auxiliar nativo. Sem auxiliar, tudo funciona como antes (fallback obrigatório).
- Auxiliar nativo (`auxiliar/`, C# .NET 8, Windows): WebSocket **só em 127.0.0.1:47913**, Origin do site
  (localhost só com `--dev`) + código da sessão. Protocolo em docs/AUXILIAR.md, espelhado em
  `src/cliente/auxiliar/protocolo.ts` (há teste que confere os dois lados).
  Só funciona no Chrome/Edge do computador; nos outros navegadores, avisar o usuário.
- STUN/TURN da Cloudflare. Credenciais TURN geradas **no servidor** em `/api/ice`; a chave
  nunca vai ao navegador. Sem TURN, funciona só com `stun:stun.cloudflare.com:3478`.
- Máximo de 6 pessoas por sala. Senha opcional do servidor via variável de ambiente
  (digitada junto com o nick).
- O servidor só repassa `sinal`; **nunca** interpreta SDP/ICE.
- Celular só assiste.
- Tudo dentro do plano gratuito da Cloudflare. Se algo exigir plano pago: PARE e avise.

## Regras de trabalho
- Conferir a documentação atual (Cloudflare, MDN, Claude Code) antes de usar comando, API
  ou configuração.
- Dependências permitidas: vite, typescript, wrangler, vitest e tipos. Qualquer outra,
  pergunte antes.
- NUNCA rodar deploy, `wrangler login`, criação de chave TURN ou qualquer ação na conta
  Cloudflare sem confirmação explícita naquele momento.
- Nunca ler nem editar `.dev.vars` ou `.env` (há um hook que bloqueia).
- Commits pequenos em português: `etapa N: descrição`.
- Ao fim de cada etapa: lint + testes, resumo em 3 linhas (pronto / testar manualmente /
  falta) e PARAR até o usuário dizer "segue".

## Tema visual (Pragas Club)
Logo `public/pragas-logo.png`: rato cinza de óculos escuros e cachecol roxo, num selo
circular preto. Escuro, preto e roxo, com o rato de mascote.

| Variável | Cor | Uso |
|---|---|---|
| `--cor-fundo` | #0B090C | fundo da página |
| `--cor-superficie` | #15111A | cards, painéis |
| `--cor-borda` | #2A2233 | bordas finas |
| `--cor-roxo` | #6B34A8 | botão "Compartilhar", destaques |
| `--cor-roxo-claro` | #9B5FD6 | hover, selo "AO VIVO" |
| `--cor-roxo-profundo` | #3D1F66 | fundos de destaque |
| `--cor-texto` | #F2EEF6 | texto principal |
| `--cor-texto-2` | #A9A2B3 | texto secundário |
| `--cor-cinza-rato` | #8E9096 | detalhes neutros |
| `--cor-dourado` | #C9A27A | detalhe fino, com muita moderação |

Regras:
- Tema escuro sempre; cantos arredondados e bordas finas.
- Nenhuma cor fora da paleta. Todas as cores são variáveis CSS em **um** arquivo:
  `src/cliente/ui/tema.css`.
- Selo "AO VIVO" em roxo claro, com ícone de som quando a transmissão tem áudio; "Compartilhar" em roxo principal; "Parar" em vermelho
  discreto (única exceção, definida como variável em `tema.css`).
- Logo no topo do lobby e como favicon. Título da aba: "Pragas Telas".
- Toda a interface em português do Brasil.
