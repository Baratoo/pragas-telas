# PRD: Pragas Telas

## Resumo
App web gratuito, estilo servidor do Discord, para o Pragas Club compartilhar telas
enquanto a call de voz acontece em outro lugar. Vídeo e áudio **da transmissão** (som do
jogo, do vídeo, da aba). O microfone fica fora: a conversa é na call.

## Público
Grupo pequeno de amigos (uns 10 a 20). Sem contas: cada pessoa entra com um nick.

## Fluxo
1. Abre o link e vê a tela de entrada com a logo (rato do Pragas Club).
2. Digita o nick (salvo no `localStorage`). Se o servidor tiver senha, digita também o código.
3. Cai no lobby: 4 salas fixas, de "Sala 1" a "Sala 4". Cada sala mostra quem está nela e quem está ao vivo.
4. Entra numa sala (máximo de 6 pessoas).
5. Na sala pode:
   - compartilhar a própria tela (botão "Compartilhar"; para parar, "Parar"). O áudio é automático:
     o auxiliar nativo do Windows (docs/AUXILIAR.md) se estiver instalado, senão o do navegador. Sem o
     auxiliar, no Windows, o site baixa o instalador e mostra os 3 passos. Em "Avançado": Nenhum / Do navegador;
   - ajustar o volume ou silenciar cada tela que assiste (a própria miniatura sempre fica muda);
   - clicar em "Assistir" na tela de quem está ao vivo;
   - ampliar uma tela (tela cheia);
   - escolher a qualidade: "texto" (nitidez), "jogo" (fluidez) ou "máximo" (1080p a 60 fps, o padrão,
     com o upload dividido entre os espectadores; ver docs/DECISOES.md, 8g).
6. Sai da sala e volta ao lobby.

## O que FAZ
- Presença em tempo real no lobby: nomes, contagem e selo AO VIVO (com ícone de som quando há áudio).
- Compartilhamento de tela com `getDisplayMedia`: **áudio apenas da transmissão, nunca microfone**.
  - Áudio só funciona no **Chrome/Edge do computador**. Nos outros navegadores, o app avisa:
    "compartilhar com áudio só funciona no Chrome/Edge do computador", e compartilha só o vídeo.
  - No Windows, ao escolher **tela inteira**, o áudio é o de todo o sistema (inclusive a call):
    o app avisa sobre o risco de eco e sugere compartilhar uma aba ou janela.
  - Assistir com som funciona em qualquer navegador que reproduza WebRTC.
- Assistir sob demanda: só conecta a quem você escolhe.
- Vários compartilhando e vários assistindo na mesma sala, em grade.
- Reconexão automática: caiu a internet ou fechou e voltou, a tela retorna sem F5.
- Senha opcional do servidor, definida em variável de ambiente.
- Celular: assiste.

## O que NÃO faz
- Sem chat de texto.
- Sem microfone nem câmera (`getUserMedia` nunca é chamado).
- Sem contas, login, histórico ou gravação.
- Sem salas criadas pelo usuário: são 4 fixas.
- Sem SFU ou servidor de mídia: vídeo e áudio vão direto de pessoa para pessoa (P2P).
- Sem compartilhamento de tela no celular: celular só assiste (ver docs/DECISOES.md).
  Observação: o Safari do iOS 27+ tem `getDisplayMedia` e talvez consiga compartilhar.
  Testar depois; por enquanto o botão fica escondido no celular.
- Sem nada que exija plano pago da Cloudflare.

## Critérios de aceite gerais
- Funciona no Chrome, Edge e Firefox de desktop. Safari de desktop é desejável.
- Toda a interface em português do Brasil, com tema escuro preto e roxo.
- Fora o tráfego TURN, custo zero dentro dos limites gratuitos (ver docs/DECISOES.md).
