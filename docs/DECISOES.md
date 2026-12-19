# Decisões técnicas: Pragas Telas

Números conferidos na documentação da Cloudflare e do MDN em 2026-12-19.
Confira de novo antes de mudanças grandes, porque os planos mudam.

## 1. WebRTC P2P em mesh, sob demanda
- **Por quê:** é grátis. O vídeo vai direto entre navegadores e não passa pela Cloudflare
  (exceto quando precisa de TURN). Um SFU (Cloudflare Realtime) gasta a franquia de egress.
- **Sob demanda:** o espectador só abre conexão com quem clicou em "Assistir". Na pior
  hipótese da sala cheia (6 pessoas, 6 compartilhando, todos assistindo todos), cada um envia
  5 streams. Isso pesa no upload de quem compartilha, mas raramente acontece de verdade.
- **Saída futura:** todo o código de rede fica atrás da interface `Transporte` em
  `src/cliente/rtc`, para dar para trocar por SFU depois sem mexer na interface.

## 2. Um único Durable Object
- **Por quê:** o lobby precisa ver as 4 salas de uma vez. Com um único DO, toda a presença
  fica num lugar só, sem coordenação entre objetos. O volume é pequeno: dezenas de conexões.
- **Plano gratuito:** só aceita o backend SQLite (`new_sqlite_classes` na migração).
- **Hibernation API:** usamos `ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose` e
  `serializeAttachment` (máx. 16.384 bytes por conexão) para guardar `{id, nick, sala, ao_vivo}`.
  Com isso, o DO não cobra duração enquanto ninguém manda mensagem.
- **Não usamos** `setTimeout`/`setInterval`/alarms no DO, porque impedem a hibernação.
  Keepalive via ping do protocolo, que não é cobrado.

## 3. Limites do plano gratuito (Workers Free)

| Recurso | Limite grátis | Observação |
|---|---|---|
| Requests de Worker | 100.000/dia (reset 00:00 UTC) | Ao estourar: erro 1027 (ou 429 nas rotas de `run_worker_first`). |
| CPU por request de Worker | 10 ms | O Worker só repassa para o DO, o que é leve. |
| Arquivos estáticos | Grátis e ilimitados | Não contam no limite de requests. 20.000 arquivos, 25 MiB cada. |
| Requests de DO | 100.000/dia | Conexão WS nova = 1 request. Mensagens recebidas contam 20:1. Mensagens enviadas não contam. |
| Duração de DO | 13.000 GB-s/dia | Hibernation reduz bastante. |
| SQLite (DO) | 5 GB total | Quase nada é guardado: o estado fica nos attachments. |
| Linhas lidas/escritas | 5 mi / 100 mil por dia | Quase não usamos. |
| Mensagem WS recebida | 32 MiB | Sinais têm poucos KB. |
| TURN (Realtime) | 1.000 GB/mês de egress grátis (compartilhado com SFU), depois US$ 0,05/GB | Só passa por TURN quem não consegue conectar direto. |

**Estimativa:** uma noite com 10 pessoas, 50 conexões P2P e ~30 mensagens de sinal cada dá
~1.500 mensagens recebidas. São ~75 requests cobrados, muito abaixo de 100.000/dia.

**Ao estourar um limite de DO no plano grátis:** as operações falham com erro, sem cobrança.

## 4. STUN/TURN
- STUN: `stun:stun.cloudflare.com:3478`, grátis e sem chave.
- TURN: credenciais de curta duração geradas no servidor em `/api/ice`, via
  `POST https://rtc.live.cloudflare.com/v1/turn/keys/{TURN_KEY_ID}/credentials/generate-ice-servers`
  com `Authorization: Bearer {TURN_KEY_API_TOKEN}` (segredo do Worker; nunca vai ao navegador).
  O TTL vai de 60 a 172.800 s.
- Sem chave TURN configurada, `/api/ice` devolve só o STUN e o app continua funcionando.
- A criação da chave TURN é feita pelo dono da conta no painel (etapa 7).

## 5. Celular só assiste
- MDN/BCD: `getDisplayMedia` **não** existe no Chrome Android, Firefox Android, Samsung Internet
  nem no WebView. No Safari iOS existe a partir da **versão 27**.
- Decisão atual: o botão "Compartilhar" só aparece quando `navigator.mediaDevices?.getDisplayMedia`
  existe **e** o dispositivo não é móvel. Assistir funciona em qualquer navegador com WebRTC.
- `getDisplayMedia` exige HTTPS (ou localhost) e gesto do usuário (clique).

## 6. Qualidade "texto" e "jogo"
- `track.contentHint = "detail"` (texto) ou `"motion"` (jogo).
- Suportado no Chrome 70+ e no Safari 12.1+. O **Firefox ignora**: sem erro, só não tem efeito.

## 7. Front sem framework (proposta)
- TypeScript puro com Vite, sem React: são 3 telas simples (nick, lobby, sala), menos
  dependências e um bundle menor.
- Vite gera `dist/`, e o Worker serve esses arquivos com `assets.directory = "./dist"` e
  `run_worker_first: ["/api/*", "/ws"]`.
- Dev: `vite build --watch` junto com `npx wrangler dev` (porta 8787). O plugin
  `@cloudflare/vite-plugin` daria HMR, mas é uma dependência extra e só entra com aprovação.
