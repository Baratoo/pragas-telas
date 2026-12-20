// O ÚNICO Durable Object do app: presença do lobby e repasse de sinalização.
// Usa a WebSocket Hibernation API; o estado de cada conexão vive no attachment do WebSocket,
// então nada se perde quando o objeto hiberna. Sem timers/alarms (impediriam a hibernação).
import { DurableObject } from 'cloudflare:workers';
import { lerMensagemCliente, type CodigoErro, type MensagemServidor } from '../compartilhado/protocolo';
import {
	definirCompartilhando,
	destinoDoSinal,
	encerrarAssistir,
	entrarNaSala,
	escolherNick,
	montarLobby,
	novaSessao,
	pararAssistir,
	pedirAssistir,
	sairDaSala,
	type Sessao,
} from './presenca';
import { verificarCodigo } from './senha';

type Par = { ws: WebSocket; s: Sessao };

export class Lobby extends DurableObject<Env> {
	/** Já avisou no console que o servidor está sem senha (uma vez por vez que o objeto acorda). */
	private avisouSemSenha = false;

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
				// Senha do servidor ANTES de olhar o nick.
				const veredito = verificarCodigo(sessao, msg.codigo, this.env.SENHA_SERVIDOR);
				if (veredito === 'aberto') this.avisarSemSenha();
				else if (veredito !== 'ok') {
					ws.serializeAttachment(sessao); // guarda o contador de tentativas
					this.erro(ws, veredito);
					if (veredito === 'tentativas_excedidas') ws.close(1008, 'tentativas_excedidas');
					return;
				}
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
				const pares = this.pares();
				const erro = entrarNaSala(sessao, msg.sala, pares.map((p) => p.s));
				if (erro) return this.erro(ws, erro);
				if (sessao.sala === antes) return; // já estava nessa sala
				this.encerrarAssistir(ws, sessao, pares);
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			case 'sair': {
				const pares = this.pares();
				if (!sairDaSala(sessao)) return; // já estava no lobby: nada a fazer
				this.encerrarAssistir(ws, sessao, pares);
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			case 'compartilhando': {
				const r = definirCompartilhando(sessao, msg.ativo, msg.audio);
				if (r === 'fora_da_sala') return this.erro(ws, 'fora_da_sala');
				if (r === 'igual') return;
				// Parou: descarta os pedidos de quem me assistia (eu continuo assistindo os outros).
				if (!sessao.ao_vivo) this.encerrarAssistir(ws, sessao, this.pares(), false);
				ws.serializeAttachment(sessao);
				this.difundirLobby();
				return;
			}
			case 'assistir': {
				const pares = this.pares();
				const alvo = pedirAssistir(sessao, msg.alvo, pares.map((p) => p.s));
				if (typeof alvo === 'string') return this.erro(ws, alvo);
				ws.serializeAttachment(sessao);
				const wsAlvo = pares.find((p) => p.s.id === alvo.id)?.ws;
				if (wsAlvo) this.enviar(wsAlvo, { tipo: 'pedido_assistir', de: sessao.id });
				return;
			}
			case 'parar_assistir': {
				if (!pararAssistir(sessao, msg.alvo)) return; // não assistia: nada a fazer
				ws.serializeAttachment(sessao);
				const wsAlvo = this.pares().find((p) => p.s.id === msg.alvo)?.ws;
				if (wsAlvo) this.enviar(wsAlvo, { tipo: 'fim_assistir', de: sessao.id });
				return;
			}
			case 'sinal': {
				const pares = this.pares();
				const destino = destinoDoSinal(sessao, msg.para, pares.map((p) => p.s));
				if (typeof destino === 'string') return this.erro(ws, destino);
				const wsDestino = pares.find((p) => p.s.id === destino.id)?.ws;
				// Repasse cego: `dados` vai exatamente como veio, sem ser lido nem alterado.
				if (wsDestino) this.enviar(wsDestino, { tipo: 'sinal', de: sessao.id, dados: msg.dados });
				return;
			}
		}
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		try {
			ws.close(code, reason);
		} catch {
			// Já fechado: tudo bem.
		}
		this.desconectou(ws);
	}

	async webSocketError(ws: WebSocket): Promise<void> {
		try {
			ws.close(1011, 'erro');
		} catch {
			// ignora
		}
		this.desconectou(ws);
	}

	// ---------- auxiliares ----------

	private desconectou(ws: WebSocket): void {
		const sessao = this.sessao(ws);
		if (sessao) this.encerrarAssistir(ws, sessao, this.pares(ws));
		this.difundirLobby(ws);
	}

	/**
	 * Avisa com `fim_assistir` quem `sessao` assistia e limpa as listas de quem a assistia.
	 * Não grava o attachment da própria `sessao` (quem chama grava, ou ela está fechando).
	 */
	private encerrarAssistir(ws: WebSocket, sessao: Sessao, pares: Par[], incluirMinhaLista = true): void {
		const outros = pares.filter((p) => p.ws !== ws);
		const { parouDeAssistir, espectadores } = encerrarAssistir(
			sessao,
			outros.map((p) => p.s),
			incluirMinhaLista,
		);
		for (const p of outros) {
			if (parouDeAssistir.includes(p.s.id)) this.enviar(p.ws, { tipo: 'fim_assistir', de: sessao.id });
			if (espectadores.includes(p.s)) p.ws.serializeAttachment(p.s);
		}
	}

	private avisarSemSenha(): void {
		if (this.avisouSemSenha) return;
		this.avisouSemSenha = true;
		console.warn('[pragas-telas] SENHA_SERVIDOR não definida: servidor ABERTO, sem código. Só use assim em desenvolvimento.');
	}

	private sessao(ws: WebSocket): Sessao | null {
		const s = (ws.deserializeAttachment() as Sessao | null) ?? null;
		if (!s) return null;
		// Attachments de versões anteriores.
		if (!Array.isArray(s.assistindo)) s.assistindo = [];
		if (typeof s.tentativas !== 'number') s.tentativas = 0;
		return s;
	}

	/** Conexões abertas com a sessão de cada uma, menos `excluir` (conexão que está fechando). */
	private pares(excluir?: WebSocket): Par[] {
		const pares: Par[] = [];
		for (const w of this.ctx.getWebSockets()) {
			if (w === excluir) continue;
			const s = this.sessao(w);
			if (s) pares.push({ ws: w, s });
		}
		return pares;
	}

	private sessoes(excluir?: WebSocket): Sessao[] {
		return this.pares(excluir).map((p) => p.s);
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
		const pares = this.pares(excluir);
		const texto = JSON.stringify(montarLobby(pares.map((p) => p.s)));
		for (const p of pares) {
			if (p.s.nick === null) continue;
			try {
				p.ws.send(texto);
			} catch {
				// ignora
			}
		}
	}
}
