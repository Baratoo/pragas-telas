// O ÚNICO Durable Object do app: presença do lobby e repasse de sinalização.
// Usa a WebSocket Hibernation API; o estado de cada conexão vive no attachment do WebSocket,
// então nada se perde quando o objeto hiberna. Sem timers/alarms (impediriam a hibernação).
import { DurableObject } from 'cloudflare:workers';
import { lerMensagemCliente, type CodigoErro, type MensagemServidor } from '../compartilhado/protocolo';
import { definirCompartilhando, entrarNaSala, escolherNick, montarLobby, novaSessao, sairDaSala, type Sessao } from './presenca';

export class Lobby extends DurableObject<Env> {
	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade') !== 'websocket') {
			return new Response('Esperado Upgrade: websocket', { status: 426 });
		}
		const [cliente, servidor] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(servidor);
		servidor.serializeAttachment(novaSessao(crypto.randomUUID()));
		return new Response(null, { status: 101, webSocket: cliente });
	}

	async webSocketMessage(ws: WebSocket, bruto: string | ArrayBuffer): Promise<void> {
		const sessao = this.sessao(ws);
		if (!sessao) return;
		const msg = lerMensagemCliente(bruto);
		if (!msg) return this.erro(ws, 'mensagem_invalida');

		if (msg.tipo !== 'hello' && sessao.nick === null) return this.erro(ws, 'nao_identificado');

		switch (msg.tipo) {
			case 'hello': {
				if (sessao.nick !== null) {
					// hello repetido: só reenvia o estado, sem trocar o nick.
					this.enviar(ws, { tipo: 'bem_vindo', id: sessao.id });
					this.enviar(ws, montarLobby(this.sessoes()));
					return;
				}
				// Senha do servidor: etapa 9.
				const nick = escolherNick(msg.nick, sessao, this.sessoes());
				if (!nick) return this.erro(ws, 'nick_invalido');
				sessao.nick = nick;
				ws.serializeAttachment(sessao);
				this.enviar(ws, { tipo: 'bem_vindo', id: sessao.id });
				this.difundirLobby();
				return;
			}
			case 'entrar': {
				const antes = sessao.sala;
				const erro = entrarNaSala(sessao, msg.sala, this.sessoes());
				if (erro) return this.erro(ws, erro);
				if (sessao.sala === antes) return; // já estava nessa sala
				// Etapa 5: avisar com fim_assistir quem assistia/era assistido na sala anterior.
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			case 'sair': {
				if (!sairDaSala(sessao)) return; // já estava no lobby: nada a fazer
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			case 'compartilhando': {
				const r = definirCompartilhando(sessao, msg.ativo, msg.audio);
				if (r === 'fora_da_sala') return this.erro(ws, 'fora_da_sala');
				if (r === 'igual') return;
				// Etapa 5: ao parar, encerrar os assistir pendentes (fim_assistir).
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			default:
				// assistir/parar_assistir/sinal: etapa 5.
				return;
		}
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		try {
			ws.close(code, reason);
		} catch {
			// Já fechado: tudo bem.
		}
		this.difundirLobby(ws);
	}

	async webSocketError(ws: WebSocket): Promise<void> {
		try {
			ws.close(1011, 'erro');
		} catch {
			// ignora
		}
		this.difundirLobby(ws);
	}

	// ---------- auxiliares ----------

	private sessao(ws: WebSocket): Sessao | null {
		return (ws.deserializeAttachment() as Sessao | null) ?? null;
	}

	/** Sessões de todas as conexões abertas, menos `excluir` (conexão que está fechando). */
	private sessoes(excluir?: WebSocket): Sessao[] {
		return this.ctx
			.getWebSockets()
			.filter((w) => w !== excluir)
			.map((w) => this.sessao(w))
			.filter((s): s is Sessao => s !== null);
	}

	private enviar(ws: WebSocket, msg: MensagemServidor): void {
		try {
			ws.send(JSON.stringify(msg));
		} catch {
			// Conexão caindo; o webSocketClose vai limpar.
		}
	}

	private erro(ws: WebSocket, codigo: CodigoErro): void {
		this.enviar(ws, { tipo: 'erro', codigo });
	}

	/** Envia o lobby atual para todos os identificados, ignorando `excluir` (conexão que está fechando). */
	private difundirLobby(excluir?: WebSocket): void {
		const conexoes = this.ctx.getWebSockets().filter((w) => w !== excluir);
		const texto = JSON.stringify(montarLobby(this.sessoes(excluir)));
		for (const w of conexoes) {
			if (this.sessao(w)?.nick == null) continue;
			try {
				w.send(texto);
			} catch {
				// ignora
			}
		}
	}
}
