// Conexão WebSocket com o servidor (sinalização e presença). Não é WebRTC: a mídia fica em src/cliente/rtc.
// Reconexão automática: etapa 8.
import { lerMensagemServidor, type MensagemCliente, type MensagemServidor } from '../compartilhado/protocolo';

type Ouvinte = (msg: MensagemServidor) => void;

export class Conexao {
	private ws: WebSocket | null = null;
	private readonly ouvintes = new Set<Ouvinte>();
	private readonly ouvintesFechar = new Set<() => void>();

	/** Abre o WebSocket em /ws do mesmo host. Resolve quando abrir; rejeita se falhar. */
	conectar(): Promise<void> {
		const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const ws = new WebSocket(`${protocolo}//${location.host}/ws`);
		this.ws = ws;
		ws.addEventListener('message', (e) => {
			const msg = lerMensagemServidor(e.data);
			if (!msg) return;
			console.debug('[ws] ←', msg);
			for (const o of this.ouvintes) o(msg);
		});
		ws.addEventListener('close', () => {
			if (this.ws === ws) this.ws = null;
			for (const o of this.ouvintesFechar) o();
		});
		return new Promise((resolver, rejeitar) => {
			ws.addEventListener('open', () => resolver(), { once: true });
			ws.addEventListener('error', () => rejeitar(new Error('falha_conexao')), { once: true });
		});
	}

	/** O WebSocket está aberto (dá para mandar outro `hello` sem reconectar). */
	get aberta(): boolean {
		return this.ws?.readyState === WebSocket.OPEN;
	}

	enviar(msg: MensagemCliente): void {
		if (this.ws?.readyState !== WebSocket.OPEN) return;
		console.debug('[ws] →', msg);
		this.ws.send(JSON.stringify(msg));
	}

	aoReceber(o: Ouvinte): () => void {
		this.ouvintes.add(o);
		return () => this.ouvintes.delete(o);
	}

	aoFechar(o: () => void): () => void {
		this.ouvintesFechar.add(o);
		return () => this.ouvintesFechar.delete(o);
	}

	fechar(): void {
		this.ws?.close();
		this.ws = null;
	}
}
