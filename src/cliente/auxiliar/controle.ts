// Junta a conexão com o auxiliar, a trilha de áudio e o que fica lembrado no navegador.
// Usa o DOM (AudioContext, WebSocket, localStorage): a lógica testável fica em conexao.ts e buffer.ts.
import { ConexaoAuxiliar, permissaoRedeLocal, type EstadoAuxiliar, type SocketAuxiliar } from './conexao';
import type { MsgDoProcessador } from './processador';
import type { InfoAuxiliar } from './protocolo';
import { TrilhaAuxiliar } from './trilha';

const CHAVE_CODIGO = 'pragas-telas:codigo-auxiliar';
const CHAVE_ATRASO = 'pragas-telas:atraso-auxiliar';

function ler(chave: string): string | null {
	try {
		return localStorage.getItem(chave);
	} catch {
		return null;
	}
}
function gravar(chave: string, valor: string | null): void {
	try {
		if (valor === null) localStorage.removeItem(chave);
		else localStorage.setItem(chave, valor);
	} catch {
		// sem storage: vale só nesta visita
	}
}

export type OuvintesAuxiliar = {
	estado(e: EstadoAuxiliar, info: InfoAuxiliar | null, erroCaptura: string | null): void;
	nivel(m: MsgDoProcessador): void;
};

export class ControleAuxiliar {
	private readonly conexao: ConexaoAuxiliar;
	private trilha: TrilhaAuxiliar | null = null;
	private _atraso: number;

	constructor(private readonly ouvir: OuvintesAuxiliar) {
		this._atraso = Number(ler(CHAVE_ATRASO) ?? 0) || 0;
		this.conexao = new ConexaoAuxiliar({
			criarSocket: (url) => new WebSocket(url) as unknown as SocketAuxiliar,
			permissao: () => permissaoRedeLocal(navigator.permissions),
			agendar: (fn, ms) => {
				const id = setTimeout(fn, ms);
				return () => clearTimeout(id);
			},
		});
		this.conexao.aoEstado((e) => {
			// Caiu ou trocou: o que sobrou no buffer é áudio velho.
			if (e !== 'conectado') this.trilha?.limpar();
			if (e === 'codigo_incorreto') gravar(CHAVE_CODIGO, null); // o auxiliar abriu de novo com outro código
			this.ouvir.estado(e, this.conexao.info, this.conexao.erroCaptura);
		});
		this.conexao.aoPcm((pcm) => this.trilha?.alimentar(pcm));
		this.conexao.aoAceito((codigo) => gravar(CHAVE_CODIGO, codigo));
	}

	get codigoLembrado(): string {
		return ler(CHAVE_CODIGO) ?? '';
	}
	get atraso(): number {
		return this._atraso;
	}
	get conectado(): boolean {
		return this.conexao.conectado;
	}
	get estado(): EstadoAuxiliar {
		return this.conexao.estado;
	}

	/**
	 * Conecta com o código. Chame num clique (ou com a permissão já dada): pode abrir o pedido
	 * de permissão de rede local do navegador, e o AudioContext precisa de ativação.
	 */
	conectar(codigo: string, substituir = true): void {
		this.garantirTrilha();
		this.conexao.ligar(codigo, substituir);
	}

	/**
	 * Na abertura da página: reconecta sozinho só se nada for perguntar ao usuário,
	 * e sem tomar o auxiliar de outra aba que esteja usando.
	 */
	async conectarSePermitido(codigo: string, paginaLocal: boolean): Promise<void> {
		if (!codigo) return;
		const p = await permissaoRedeLocal(navigator.permissions);
		if (paginaLocal || p === 'granted') this.conectar(codigo, false);
	}

	desligar(): void {
		this.conexao.desligar();
		this.trilha?.fechar();
		this.trilha = null;
	}

	/** Em cada clique: retoma o AudioContext se ele nasceu suspenso. */
	retomar(): void {
		this.trilha?.retomar();
	}

	definirAtraso(ms: number): void {
		this._atraso = ms;
		gravar(CHAVE_ATRASO, String(ms));
		this.trilha?.atraso(ms);
	}

	/** Uma cópia da faixa para UMA transmissão (pare-a ao terminar). null se não estiver conectado. */
	faixaParaTransmitir(): MediaStreamTrack | null {
		return this.conexao.conectado && this.trilha ? this.trilha.faixa.clone() : null;
	}

	private garantirTrilha(): void {
		if (!this.trilha) {
			this.trilha = new TrilhaAuxiliar();
			this.trilha.atraso(this._atraso);
			this.trilha.aoNivel((m) => this.ouvir.nivel(m));
			this.trilha.pronta.catch((e: unknown) => console.error('[auxiliar] AudioWorklet não carregou', e));
		}
		this.trilha.retomar();
	}
}
