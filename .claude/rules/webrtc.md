---
paths:
  - "src/cliente/rtc/**"
---

# Regras: WebRTC (src/cliente/rtc)

- Todo o código de rede fica aqui, atrás da interface `Transporte`. A UI nunca usa `RTCPeerConnection` direto.
- Captura só com `navigator.mediaDevices.getDisplayMedia({ video: ..., audio: false })`, chamada a partir de um clique.
- Nunca pedir microfone nem câmera (`getUserMedia` proibido).
- Tratar `NotAllowedError` (usuário cancelou: volta ao estado normal sem erro feio) e o evento `ended` da track (parou pelo botão do navegador → enviar `compartilhando {ativo:false}`).
- Uma `RTCPeerConnection` por par (quem compartilha ↔ espectador), criada só sob demanda.
- Quem compartilha cria a oferta. `dados` de `sinal` segue `{ sdp?, candidato? }`.
- `iceServers` sempre vêm de `GET /api/ice`. Nunca colocar credencial TURN no código.
- Qualidade: `track.contentHint = "detail"` (texto) ou `"motion"` (jogo).
- Fechar a conexão e liberar recursos em `fim_assistir`, saída da sala ou `ao_vivo:false`.
- Testável: lógica de estado em funções puras, com testes em `tests/`.
