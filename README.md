# Pragas Telas

Site gratuito, no estilo de um servidor do Discord, para o Pragas Club compartilhar telas enquanto a call de voz
rola em outro lugar. Você entra com um nick, escolhe uma das 4 salas (até 6 pessoas cada), compartilha a sua tela
e assiste à dos outros. Vai vídeo e o áudio **da transmissão** (jogo, vídeo, aba). Não há microfone, chat nem contas.

Roda na Cloudflare (Worker + Durable Object, plano gratuito). O vídeo vai direto de pessoa para pessoa (WebRTC).

## Para quem usa
1. Abra o link do site no **Chrome ou Edge** do computador (para assistir, qualquer navegador serve, até no celular).
2. Digite seu nick e o código do servidor, se houver.
3. Entre numa sala e clique em **Compartilhar tela**. O áudio é automático: o do auxiliar, se instalado,
   senão o do navegador. Para trocar, abra **Avançado** (Nenhum / Do navegador).

### Áudio
| Opção | O que vai | Quando usar |
|---|---|---|
| Nenhum | Só a imagem | |
| Do navegador | O som que o Chrome/Edge captura com a tela (aba, janela ou tela inteira) | Para o som de uma **aba** |
| Auxiliar (automático, quando instalado) | O som do PC inteiro, **menos o Discord** e menos este navegador | Para **jogos e programas**, sem levar a voz da call |

### Auxiliar de áudio (Windows 10 e 11)
Um programinha que manda o som do PC, sem o Discord, para a sua transmissão.

1. No Windows, o 1º **Compartilhar tela** baixa o auxiliar sozinho (ou: **Avançado** → **Instalar o auxiliar**). Abra o arquivo baixado.
   Se o navegador disser que o arquivo não é baixado com frequência, escolha **Manter**.
2. Se aparecer **"O Windows protegeu o computador"** (SmartScreen), clique em **Mais informações** e depois em
   **Executar assim mesmo**. O aviso aparece porque o programa não tem assinatura digital paga.
3. Aparece **"Pronto!"**. Volte ao site e clique em **Abrir o auxiliar**. Na primeira vez, o navegador pergunta se
   pode abrir o Pragas Telas: confirme (marque "sempre permitir").

Depois disso, o auxiliar abre sozinho quando você compartilha, fecha quando você para e se atualiza sozinho.
Não precisa de administrador nem de .NET. Ele só aceita conexões deste site, só no próprio PC.

Para remover: abra o PowerShell e rode
`& "$env:LOCALAPPDATA\Pragas-Telas\pragas-auxiliar.exe" desinstalar`.

## Para quem mantém
- Comandos, estrutura e regras: [CLAUDE.md](CLAUDE.md)
- O que o site faz e não faz: [docs/PRD.md](docs/PRD.md)
- Operação (deploy, versão nova do auxiliar, problemas comuns): [docs/OPERACAO.md](docs/OPERACAO.md)
- Senha do servidor e deploy: [docs/DEPLOY.md](docs/DEPLOY.md)
- Auxiliar de áudio (protocolo e segurança): [docs/AUXILIAR.md](docs/AUXILIAR.md)
- Testes manuais: [docs/TESTES.md](docs/TESTES.md)

```powershell
npm install
npm run dev     # http://localhost:8787
npm test
npm run lint
```
