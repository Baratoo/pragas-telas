// Conexão do site com o auxiliar nativo (ws://127.0.0.1:47913/audio). Sem DOM: testável com mocks.
//
// Permissão de rede local do navegador (Chrome 147+ cobra também em WebSocket para 127.0.0.1):
// - Só tentamos conectar depois de um clique do usuário, ou sozinhos quando a permissão já foi dada.
//   Assim, quem não usa o auxiliar nunca vê o pedido de permissão.
// - O nome da permissão mudou entre versões ('loopback-network', 'local-network',
//   'local-network-access'): consultamos os três; se nenhum existir, o estado fica "desconhecido".
// - Recusada: o WebSocket falha igual a "auxiliar fechado"; a consulta separa os dois casos.
import { FECHAMENTO_AUXILIAR, lerMsgAuxiliar, normalizarCodigo, URL_AUXILIAR, VERSAO_AUXILIAR, type InfoAuxiliar, type OlaAuxiliar } from './protocolo';

export type EstadoAuxiliar =
	| 'desligado'
	| 'sem_codigo'
	| 'conectando'
	| 'conectado'
	/** Estava conectado e caiu: tentando de novo. */
	| 'reconectando'
	/** Não abriu (auxiliar fechado, ou permissão ainda não dada): tentando de novo de tempos em tempos. */
	| 'nao_encontrado'
	/** O navegador recusou a permissão de rede local. */
	| 'bloqueado'
	| 'codigo_incorreto'
	/** Outra aba conectou ao auxiliar e tomou o lugar desta. */
	| 'em_outra_aba'
	| 'versao_incompativel';

export type EstadoPermissao = PermissionState | 'desconhecido';

/** O que a conexão usa de um WebSocket. */
export type SocketAuxiliar = {
	binaryType: string;
	onopen: (() => void) | null;
	onmessage: ((e: { data: unknown }) => void) | null;
	onclose: ((e: { code: number }) => void) | null;
	send(dados: string): void;
	close(codigo?: number): void;
};

export type DependenciasAuxiliar = {
	criarSocket(url: string): SocketAuxiliar;
	permissao(): Promise<EstadoPermissao>;
	/** setTimeout; devolve a função que cancela. */
	agendar(fn: () => void, ms: number): () => void;
};

export const NOMES_PERMISSAO = ['loopback-network', 'local-network', 'local-network-access'] as const;

/** Estado da permissão de rede local, tentando os nomes conhecidos. */
export async function permissaoRedeLocal(perms: Pick<Permissions, 'query'> | undefined): Promise<EstadoPermissao> {
	for (const nome of NOMES_PERMISSAO) {
		try {
			const s = await perms?.query({ name: nome as PermissionName });
			if (s) return s.state;
		} catch {
			// nome desconhecido nesta versão: tenta o próximo
		}
	}
	return 'desconhecido';
}

/** Espera entre tentativas: logo depois de cair, e quando o auxiliar não foi encontrado. */
export const ESPERA_RECONECTAR_MS = 1000;
export const ESPERA_PROCURAR_MS = 4000;

export class ConexaoAuxiliar {
	private ws: SocketAuxiliar | null = null;
	private codigo = '';
	private desejado = false;
	private substituir = false;
	private cancelarEspera: (() => void) | null = null;
	private _estado: EstadoAuxiliar = 'desligado';
	private _info: InfoAuxiliar | null = null;
	private _erroCaptura: string | null = null;
	private ouvirEstado: ((e: EstadoAuxiliar) => void) | null = null;
	private ouvirPcm: ((pcm: ArrayBuffer) => void) | null = null;
	private ouvirAceito: ((codigo: string) => void) | null = null;

	constructor(private readonly deps: DependenciasAuxiliar) {}

	get estado(): EstadoAuxiliar {
		return this._estado;
	}
	get info(): InfoAuxiliar | null {
		return this._info;
	}
	/** Última falha de captura relatada pelo auxiliar (some quando a captura volta). */
	get erroCaptura(): string | null {
		return this._erroCaptura;
	}
	get conectado(): boolean {
		return this._estado === 'conectado';
	}

	aoEstado(fn: (e: EstadoAuxiliar) => void): void {
		this.ouvirEstado = fn;
	}
	aoPcm(fn: (pcm: ArrayBuffer) => void): void {
		this.ouvirPcm = fn;
	}
	/** O auxiliar aceitou este código (para lembrar no navegador). */
	aoAceito(fn: (codigo: string) => void): void {
		this.ouvirAceito = fn;
	}

	/**
	 * Conecta com este código (refaz a conexão se já houver uma).
	 * `substituir`: só num clique. Sem ele (conexão automática), não toma o auxiliar de outra aba
	 * que esteja transmitindo. As novas tentativas automáticas nunca substituem.
	 */
	ligar(codigo: string, substituir = true): void {
		this.codigo = normalizarCodigo(codigo);
		this.parar();
		this.desejado = true;
		this.substituir = substituir;
		if (!this.codigo) return this.mudar('sem_codigo');
		this.tentar();
	}

	desligar(): void {
		this.desejado = false;
		this.parar();
		this.mudar('desligado');
	}

	private parar(): void {
		this.cancelarEspera?.();
		this.cancelarEspera = null;
		const ws = this.ws;
		this.ws = null;
		if (ws) {
			ws.onopen = ws.onmessage = ws.onclose = null;
			try {
				ws.close(1000);
			} catch {
				// já fechado
			}
		}
		this._info = null;
		this._erroCaptura = null;
	}

	private tentar(): void {
		this.cancelarEspera = null;
		if (this._estado !== 'reconectando' && this._estado !== 'nao_encontrado' && this._estado !== 'bloqueado') this.mudar('conectando');
		let ws: SocketAuxiliar;
		try {
			ws = this.deps.criarSocket(URL_AUXILIAR);
		} catch {
			// Bloqueado antes de tentar (ex.: conteúdo misto num navegador que não libera 127.0.0.1).
			this.mudar('bloqueado');
			return;
		}
		ws.binaryType = 'arraybuffer';
		this.ws = ws;
		let abriu = false;
		let pronto = false;
		const substituir = this.substituir;
		this.substituir = false; // a partir daqui, só tentativas automáticas
		ws.onopen = () => {
			abriu = true;
			ws.send(JSON.stringify({ tipo: 'ola', versao: VERSAO_AUXILIAR, token: this.codigo, substituir } satisfies OlaAuxiliar));
		};
		ws.onmessage = (e) => {
			if (typeof e.data !== 'string') {
				if (pronto && e.data instanceof ArrayBuffer) this.ouvirPcm?.(e.data);
				return;
			}
			const m = lerMsgAuxiliar(e.data);
			if (m?.tipo === 'pronto') {
				if (m.versao !== VERSAO_AUXILIAR) return;
				pronto = true;
				this.ouvirAceito?.(this.codigo);
				this.mudar('conectado');
			} else if (m?.tipo === 'estado') {
				this._info = { fonte: m.fonte, excluindo: m.excluindo, discords: m.discords };
				this._erroCaptura = null;
				this.avisar();
			} else if (m?.tipo === 'erro' && m.codigo === 'captura_falhou') {
				this._erroCaptura = m.detalhe ?? m.codigo;
				this.avisar();
			}
		};
		ws.onclose = (e) => {
			if (this.ws !== ws) return;
			this.ws = null;
			this._info = null;
			if (!this.desejado) return;
			switch (e.code) {
				case FECHAMENTO_AUXILIAR.token_incorreto:
					return this.mudar('codigo_incorreto'); // não tenta de novo: cada erro conta no auxiliar
				case FECHAMENTO_AUXILIAR.substituida:
				case FECHAMENTO_AUXILIAR.ocupado:
					return this.mudar('em_outra_aba');
				case FECHAMENTO_AUXILIAR.versao_incompativel:
					return this.mudar('versao_incompativel');
			}
			if (pronto) {
				this.mudar('reconectando');
				this.esperar(ESPERA_RECONECTAR_MS);
				return;
			}
			void this.deps.permissao().then((p) => {
				if (!this.desejado || this.ws) return;
				// Depois de cair, continua "reconectando" até voltar (ou até ver a permissão recusada).
				this.mudar(p === 'denied' ? 'bloqueado' : this._estado === 'reconectando' && !abriu ? 'reconectando' : 'nao_encontrado');
				this.esperar(ESPERA_PROCURAR_MS);
			});
		};
	}

	private esperar(ms: number): void {
		this.cancelarEspera?.();
		this.cancelarEspera = this.deps.agendar(() => this.tentar(), ms);
	}

	private mudar(e: EstadoAuxiliar): void {
		this._estado = e;
		this.avisar();
	}

	private avisar(): void {
		this.ouvirEstado?.(this._estado);
	}
}
