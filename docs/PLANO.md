# Plano de etapas: Pragas Telas

Uma etapa por vez. Cada uma termina com lint + testes, um commit `etapa N: descrição`
e uma PARADA até o usuário dizer "segue".

| # | Etapa | Pronto quando |
|---|---|---|
| 0 | Fundação: projeto, docs, regras, hook de segredos | Feito (`etapa 0`). |
| 1 | Esqueleto: Vite + Worker + DO único, `protocolo.ts`, `tema.css`, logo e favicon | Feito (`etapa 1`). |
| 2 | Nick e lobby com presença em tempo real, 4 salas, logo no topo, lista "No lobby" (`no_lobby`), nicks de até 20 caracteres com sufixo em repetidos, favicons pequenos | Feito (`etapa 2`). |
| 3 | Entrar e sair de sala (limite de 6 validado no servidor), contagem e nomes em tempo real, tela da sala com placeholders, link direto `#/sala/N` | Feito (`etapa 3`). |
| 4 | Compartilhar tela: captura local, botão "Parar", aviso fixo "você está compartilhando", selo AO VIVO. **Checkbox "Incluir áudio" (ligada por padrão)**, captura com áudio da transmissão, **aviso de eco** se `displaySurface === "monitor"` com áudio, aviso "compartilhar com áudio só funciona no Chrome/Edge do computador" nos outros navegadores. Tratar `NotAllowedError` e o fim pelo botão do navegador (`ended`). `compartilhando {ativo, audio}`. | Feito (`etapa 4`). Roteiro manual em docs/TESTES.md. |
| 5 | Assistir sob demanda: WebRTC P2P entre 2 abas, interface `Transporte` isolando a rede em `src/cliente/rtc`. **Enviar a faixa de áudio junto com o vídeo.** ICE só com STUN. | Feito (`etapa 5`). Roteiro manual em docs/TESTES.md. |
| 6 | **Senha do servidor** (`SENHA_SERVIDOR`, variável de ambiente, digitada junto com o nick) e **deploy de teste**. A senha vem ANTES do primeiro deploy. | Senha: feita (`etapa 6`), com Origin, 5 tentativas e `secrets.required`. Deploy de teste: feito em 2026-12-19, https://pragas-telas.pragas-telas.workers.dev (docs/DEPLOY.md). |
| 7 | Vários espectadores e vários compartilhando, grade, clique para ampliar (tela cheia), qualidade "texto" (`detail`) ou "jogo" (`motion`). **Volume e mudo por miniatura; a própria miniatura sempre muda.** | Feito (`etapa 7`), com o modo eco (assistidas começam mudas enquanto compartilho a tela inteira com áudio), o estado vazio, a troca para HTTPS e `preview_urls: false`. Roteiro em docs/TESTES.md. |
| 8 | `/api/ice` com STUN e TURN. Criar a chave TURN é ação na conta: PARAR e guiar pelo painel. | `/api/ice` responde; sem TURN, só STUN. |
| 9 | Reconexão e limpeza: caiu a internet, fechou a aba, voltou | A tela volta sem F5. |
| 10 | Deploy final e ajustes | Comando entregue; deploy só com "pode fazer o deploy". |

## Fase 2: auxiliar de áudio nativo (Windows), pedida em 2026-12-21
Leva o som do PC **sem o Discord** para a transmissão. Fallback obrigatório: sem o auxiliar, o site
funciona igual a antes. Detalhes em docs/AUXILIAR.md.

| # | Etapa | Pronto quando |
|---|---|---|
| F2.1 | Auxiliar com servidor local (127.0.0.1, porta 47913, Origin + código da sessão), PCM 48 kHz estéreo de "tudo menos o Discord". No site: seletor "Áudio" (Nenhum / Do navegador / Auxiliar), AudioWorklet com buffer anti-engasgo, atraso (sincronia), medidor e permissão de rede local. | Feito (`fase 2, etapa 1`). Testes: `tests/auxiliar.test.ts`, `tests/auxiliar-protocolo.test.ts`. Roteiro em docs/TESTES.md. |
| F2.2 | Abrir e fechar sozinho: protocolo `pragas://` (HKCU), encerrar ao parar ou ao cair a conexão; excluir também o navegador (tabela TCP do Windows + captura por app). | Feito (`fase 2, etapa 2`). Roteiro em docs/TESTES.md. |
| F2.3 | Instalação e distribuição: cópia para `%LOCALAPPDATA%\Pragas-Telas`, publicação autocontida, botão "Baixar o auxiliar", atualização automática, README e docs/OPERACAO.md. | Feito (`fase 2, etapa 3`). Exe de ~11,1 MiB servido pelo site. Roteiro em docs/TESTES.md. |

Mudança de plano aprovada em 2026-12-19: a senha do servidor saiu da antiga etapa 9 e foi
para logo depois da Etapa 5. Nenhum deploy (nem de teste) acontece antes da senha.
