# Roteiro de testes manuais: Pragas Telas

Testes automáticos: `npm run lint` e `npm test`. Este roteiro cobre o que só dá para conferir
com uma pessoa clicando: seletor de tela, som e navegadores diferentes.

Preparação: `npm run dev` e abra http://localhost:8787 (localhost conta como contexto seguro,
então `getDisplayMedia` funciona sem HTTPS).

## Etapa 4: compartilhar tela (captura local, ainda sem WebRTC)

Use duas janelas: **A** (Chrome ou Edge) e **B** (qualquer navegador). Entre com nicks
diferentes, as duas na **Sala 1**.

| # | Faça | Esperado |
|---|---|---|
| 1 | Em A, olhe o topo da sala | Botão roxo "Compartilhar tela" e caixa "Incluir áudio" **marcada**. |
| 2 | Em A, clique "Compartilhar tela", escolha uma **aba** que esteja tocando vídeo e deixe marcado "Compartilhar áudio da aba" | Aparece a faixa "Você está compartilhando" com o botão vermelho **Parar**. A sua área mostra a aba. **Você não ouve o som duas vezes**: a miniatura é muda e o som da aba continua tocando normal. |
| 3 | Olhe B (lobby ou sala) | Em tempo real, o nick de A ganha o selo **AO VIVO** roxo-claro **com ícone de som**. |
| 4 | Em A, clique **Parar** | A faixa some, a área volta ao rato e, em B, o selo AO VIVO some. |
| 5 | Em A, compartilhe uma **janela** e **desmarque** o áudio no seletor (ou escolha uma janela sem som) | Compartilha. Na faixa: "Sem áudio. Marque 'Compartilhar áudio do sistema' ou escolha uma aba." Em B: AO VIVO **sem** ícone de som. |
| 6 | Em A, desmarque "Incluir áudio" e compartilhe | O seletor não oferece áudio. Sem aviso. Em B: AO VIVO sem ícone de som. |
| 7 | No **Windows**, em A, compartilhe a **tela inteira** com "Compartilhar áudio do sistema" marcado | Aviso: "Quem estiver em call pode ouvir a própria voz. Considere compartilhar uma aba ou janela." |
| 8 | Em A, clique "Compartilhar tela" e **cancele** o seletor | Só aparece "Compartilhamento cancelado." em texto discreto, sem alerta. Nada muda em B. |
| 9 | Compartilhe e clique **"Parar compartilhamento"** na barra do próprio Chrome/Edge | Igual ao Parar: a faixa some, aparece "Você parou de compartilhar." e o selo some em B. |
| 10 | Compartilhe e clique **"Sair da sala"** | Captura encerrada (a barra do navegador some). Em B, A sai da sala sem AO VIVO. |
| 11 | Compartilhe e troque de sala (cole `#/sala/3` na barra ou entre em outra pelo lobby) | Captura encerrada. A entra na Sala 3 sem AO VIVO. |
| 12 | Compartilhe e pare o servidor (Ctrl+C no `npm run dev`) | A volta à tela de entrada e a captura para (a barra do navegador some). |
| 13 | Com a Sala 1 cheia (6), tente entrar nela compartilhando em outra sala | Aviso de sala cheia, e você **continua** compartilhando onde estava. |

### Outros navegadores
| Navegador | Esperado |
|---|---|
| **Opera GX** (Chromium) | Igual ao Chrome: compartilha com áudio, sem bloqueio. |
| **Firefox** desktop | Botão presente. Caixa "Incluir áudio" desmarcada e desativada, com a nota "Compartilhar com áudio só funciona no Chrome/Edge do computador". Compartilha só vídeo; AO VIVO sem ícone de som. |
| **Safari** desktop | Igual ao Firefox (o Safari 13+ compartilha vídeo; áudio não). |
| **Celular** (Android/iPhone) | Sem botão: "Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros." O resto da sala funciona. |

### Automatizado
- `tests/captura.test.ts`: mocks de `getDisplayMedia` cobrem captura com e sem áudio, aviso de eco,
  cancelar, erros, `ended`, parar, seletor abandonado ao sair, miniatura muda e "nenhum `getUserMedia`".
- `tests/presenca.test.ts`: `compartilhando` no servidor (fora da sala, áudio só com AO VIVO).
