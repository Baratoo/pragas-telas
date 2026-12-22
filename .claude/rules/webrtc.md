---
paths:
  - "src/cliente/rtc/**"
---

# Regras: WebRTC (src/cliente/rtc)

- Todo o código de rede fica aqui, atrás da interface `Transporte`. A UI nunca usa `RTCPeerConnection` direto.
- Captura só com `navigator.mediaDevices.getDisplayMedia(...)`, chamada a partir de um clique. **Áudio apenas da transmissão, nunca microfone.**
- `getUserMedia` é proibido (nem microfone, nem câmera).
- Áudio automático (`planoDeAudio` em `captura.ts`): com o auxiliar instalado ou conectado (Windows), `getDisplayMedia` com `audio: false`, e a faixa do auxiliar (`MediaStreamAudioDestinationNode`) entra na mesma `MediaStream` do vídeo. Sem ele, "Do navegador", como antes. "Nenhum" e "Do navegador" ficam em "Avançado".
- Com "Do navegador": `audio: { suppressLocalAudioPlayback: false }`, `systemAudio: "include"`, mais `windowAudio: "window"` e `restrictOwnAudio: true` quando detectados. Sem: `audio: false`. Nunca `windowAudio: "exclude"` com `systemAudio: "include"`.
- Vídeo: só `frameRate: { ideal: 60 }`; nunca largura ou altura (borra).
- Nunca assumir que veio áudio: checar `stream.getAudioTracks().length` e enviar `compartilhando {ativo, audio}` com o valor real.
- Aviso de eco quando `videoTrack.getSettings().displaySurface === "monitor"` e há faixa de áudio.
- Tratar `NotAllowedError` (usuário cancelou: volta ao estado normal sem erro feio) e o evento `ended` da faixa de vídeo (parou pelo botão do navegador → `compartilhando {ativo:false, audio:false}`).
- Uma `RTCPeerConnection` por par (quem compartilha ↔ espectador), criada só sob demanda. As faixas de vídeo e de áudio vão na mesma conexão.
- Quem compartilha cria a oferta. `dados` de `sinal` segue `{ papel, sdp?, candidato? }` (`papel` = papel de quem envia: "emissor" ou "espectador").
- Candidatos ICE que chegam antes da descrição remota vão para uma fila.
- Até a etapa 8, `iceServers` é só `stun:stun.cloudflare.com:3478` (constante em `main.ts`). Depois, sempre de `GET /api/ice`. Nunca colocar credencial TURN no código.
- Fechar uma conexão nunca para a captura local; ela é parada por quem a controla (`Captura`).
- Qualidade: `videoTrack.contentHint = "detail"` (texto) ou `"motion"` (jogo e máximo), mais limites por espectador
  via `setParameters` (perfis em `rtc/qualidade.ts`, que é a fonte única dos números). O perfil é o TETO: `rtc/orcamento.ts`
  divide o upload entre os espectadores e reage à banda estimada e ao tempo de codificação (DECISOES 8g).
- Fechar a conexão e liberar recursos em `fim_assistir`, na saída da sala ou com `ao_vivo:false`.
- Testável: lógica de estado em funções puras, com testes em `tests/`.
- Áudio em estéreo: o espectador cria a resposta com `createAnswer` + `opusEstereo` (`stereo=1` no fmtp do Opus) e, se `setLocalDescription` recusar o SDP alterado, usa a resposta original. Não mexer em outras partes do SDP.
