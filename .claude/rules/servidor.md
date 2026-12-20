---
paths:
  - "src/servidor/**"
---

# Regras: servidor (src/servidor)

- Existe **um único** Durable Object (nome fixo, ex.: `getByName("lobby")`). Nunca um por sala.
- WebSocket com Hibernation API: `ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`, `webSocketError`.
- Estado por conexão em `serializeAttachment` (≤ 16 KB): `{ id, nick, sala, ao_vivo, audio, assistindo, tentativas }`. Reconstruir a presença com `ctx.getWebSockets()`.
- Sem `setTimeout`, `setInterval` nem alarms no DO (impedem a hibernação).
- `sinal`: validar que `para` existe e está na mesma sala, e repassar `dados` **sem ler nem alterar**.
- Validar toda mensagem contra `src/compartilhado/protocolo.ts`. Inválida → `erro {codigo}`, sem derrubar o DO.
- Sala com no máximo 6 pessoas; salas fixas `sala-1`..`sala-4`.
- Segredos (`TURN_KEY_ID`, `TURN_KEY_API_TOKEN`, `SENHA_SERVIDOR`) só via `env`, nunca no código nem nas respostas.
- `/ws` só com `Origin` igual à origem do próprio site (`origem.ts`), senão 403 antes do DO.
- Senha (`senha.ts`): conferir o código no `hello` ANTES do nick, em tempo constante; 5 tentativas
  por conexão (contador no attachment); sem senha configurada = aberto com aviso no console.
- `/api/ice`: sem chave TURN, responder só `stun:stun.cloudflare.com:3478`.
- Mudou o `wrangler.jsonc`? Rode `npm run cf-typegen`.
