# PRD: Pragas Telas

## Resumo
App web gratuito, estilo servidor do Discord, para o Pragas Club compartilhar telas
enquanto a call de voz acontece em outro lugar. Só vídeo.

## Público
Grupo pequeno de amigos (uns 10 a 20). Sem contas: cada pessoa entra com um nick.

## Fluxo
1. Abre o link e vê a tela de entrada com a logo (rato do Pragas Club).
2. Digita o nick (salvo no `localStorage`). Se o servidor tiver senha, digita também o código.
3. Cai no lobby: 4 salas fixas, de "Sala 1" a "Sala 4". Cada sala mostra quem está nela e quem está ao vivo.
4. Entra numa sala (máximo de 6 pessoas).
5. Na sala pode:
   - compartilhar a própria tela (botão "Compartilhar"; para parar, "Parar");
   - clicar em "Assistir" na tela de quem está ao vivo;
   - ampliar uma tela (tela cheia);
   - escolher a qualidade: "texto" (nitidez) ou "jogo" (fluidez).
6. Sai da sala e volta ao lobby.

## O que FAZ
- Presença em tempo real no lobby: nomes, contagem e selo AO VIVO.
- Compartilhamento de tela com `getDisplayMedia` e `audio: false`.
- Assistir sob demanda: só conecta a quem você escolhe.
- Vários compartilhando e vários assistindo na mesma sala, em grade.
- Reconexão automática: caiu a internet ou fechou e voltou, a tela retorna sem F5.
- Senha opcional do servidor, definida em variável de ambiente.
- Celular: assiste.

## O que NÃO faz
- Sem chat de texto.
- Sem áudio: nem microfone, nem áudio da tela.
- Sem contas, login, histórico ou gravação.
- Sem salas criadas pelo usuário: são 4 fixas.
- Sem SFU ou servidor de mídia: o vídeo vai direto de pessoa para pessoa (P2P).
- Sem compartilhamento de tela no celular (ver docs/DECISOES.md).
- Sem nada que exija plano pago da Cloudflare.

## Critérios de aceite gerais
- Funciona no Chrome, Edge e Firefox de desktop. Safari de desktop é desejável.
- Toda a interface em português do Brasil, com tema escuro preto e roxo.
- Fora o tráfego TURN, custo zero dentro dos limites gratuitos (ver docs/DECISOES.md).
