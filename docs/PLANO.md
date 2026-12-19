# Plano de etapas: Pragas Telas

Uma etapa por vez. Cada uma termina com lint + testes, um commit `etapa N: descrição`
e uma PARADA até o usuário dizer "segue".

| # | Etapa | Pronto quando |
|---|---|---|
| 0 | Fundação: projeto, docs, regras, hook de segredos | Feito (`etapa 0`). |
| 1 | Esqueleto: Vite + Worker + DO único, `protocolo.ts`, `tema.css`, logo e favicon | Feito (`etapa 1`). |
| 2 | Nick e lobby com presença em tempo real, 4 salas, logo no topo, lista "No lobby" (`no_lobby`), nicks de até 20 caracteres com sufixo em repetidos, favicons pequenos | Feito (`etapa 2`). |
| 3 | Entrar e sair de sala (limite de 6 validado no servidor), contagem e nomes em tempo real, tela da sala com placeholders, link direto `#/sala/N` | Feito (`etapa 3`). |
| 4 | Compartilhar tela: captura local, botão "Parar", aviso fixo "você está compartilhando", selo AO VIVO. **Checkbox "Incluir áudio" (ligada por padrão)**, captura com áudio da transmissão, **aviso de eco** se `displaySurface === "monitor"` com áudio, aviso "compartilhar com áudio só funciona no Chrome/Edge do computador" nos outros navegadores. Tratar `NotAllowedError` e o fim pelo botão do navegador (`ended`). `compartilhando {ativo, audio}`. | Minha tela aparece na minha miniatura (muda), e o selo mostra o ícone de som quando há áudio. |
| 5 | Assistir sob demanda: WebRTC P2P entre 2 abas, interface `Transporte` isolando a rede em `src/cliente/rtc`. **Enviar a faixa de áudio junto com o vídeo.** | A aba B vê **e ouve** a transmissão da aba A. |
| 6 | Vários espectadores e vários compartilhando, grade, clique para ampliar (tela cheia), qualidade "texto" (`detail`) ou "jogo" (`motion`). **Volume e mudo por miniatura; a própria miniatura sempre muda.** | 3 abas: duas compartilhando e todas assistindo, cada uma com volume próprio. |
| 7 | `/api/ice` com STUN e TURN. Criar a chave TURN é ação na conta: PARAR e guiar pelo painel. | `/api/ice` responde; sem TURN, só STUN. |
| 8 | Reconexão e limpeza: caiu a internet, fechou a aba, voltou | A tela volta sem F5. |
| 9 | Senha do servidor (variável de ambiente) e preparação do deploy | Comando de deploy entregue; deploy só com "pode fazer o deploy". |
