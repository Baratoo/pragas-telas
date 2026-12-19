---
paths:
  - "src/cliente/rtc/**"
---

# Regras: WebRTC (src/cliente/rtc)

- Todo o código de rede fica aqui, atrás da interface `Transporte`. A UI nunca usa `RTCPeerConnection` direto.
- Captura só com `navigator.mediaDevices.getDisplayMedia(...)`, chamada a partir de um clique. **Áudio apenas da transmissão, nunca microfone.**
- `getUserMedia` é proibido (nem microfone, nem câmera).
- Com "Incluir áudio": `audio: { suppressLocalAudioPlayback: false }`, `systemAudio: "include"`. Sem: `audio: false`.
- Nunca assumir que veio áudio: checar `stream.getAudioTracks().length` e enviar `compartilhando {ativo, audio}` com o valor real.
- Aviso de eco quando `videoTrack.getSettings().displaySurface === "monitor"` e há faixa de áudio.
- Tratar `NotAllowedError` (usuário cancelou: volta ao estado normal sem erro feio) e o evento `ended` da faixa de vídeo (parou pelo botão do navegador → `compartilhando {ativo:false, audio:false}`).
- Uma `RTCPeerConnection` por par (quem compartilha ↔ espectador), criada só sob demanda. As faixas de vídeo e de áudio vão na mesma conexão.
- Quem compartilha cria a oferta. `dados` de `sinal` segue `{ sdp?, candidato? }`.
- `iceServers` sempre vêm de `GET /api/ice`. Nunca colocar credencial TURN no código.
- Qualidade: `videoTrack.contentHint = "detail"` (texto) ou `"motion"` (jogo).
- Fechar a conexão e liberar recursos em `fim_assistir`, na saída da sala ou com `ao_vivo:false`.
- Testável: lógica de estado em funções puras, com testes em `tests/`.
