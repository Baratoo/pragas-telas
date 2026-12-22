// Junta a conexão com o auxiliar, a trilha de áudio e o que fica lembrado no navegador.
// Usa o DOM (AudioContext, WebSocket, localStorage): a lógica testável fica em conexao.ts e buffer.ts.
import { ConexaoAuxiliar, permissaoRedeLocal, type EstadoAuxiliar, type SocketAuxiliar } from './conexao';
import type { MsgDoProcessador } from './processador';
import { novoCodigoSessao, urlIniciar, type InfoAuxiliar } from './protocolo';
import { TrilhaAuxiliar } from './trilha';

const CHAVE_CODIGO = 'pragas-telas:codigo-auxiliar';
const CHAVE_ATRASO = 'pragas-telas:atraso-auxiliar';
/** Versão do auxiliar que já conectou neste navegador: sinal de que pragas:// está registrado. */
const CHAVE_INSTALADO = 'pragas-telas:auxiliar-instalado';
const CHAVE_EXCLUIR_NAVEGADOR = 'pragas-telas:excluir-navegador';

/** Estados em que o auxiliar está (ou deve estar logo) mandando som. */
const ATIVOS: readonly EstadoAuxiliar[] = ['conectado', 'abrindo', 'conectando', 'reconectando'];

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
	private _excluirNavegador: boolean;

	/** `lancar`: abre um endereço pragas:// (no navegador, location.href). */
	constructor(
		private readonly ouvir: OuvintesAuxiliar,
		private readonly lancar: (url: string) => void,
	) {
		this._atraso = Number(ler(CHAVE_ATRASO) ?? 0) || 0;
		this._excluirNavegador = ler(CHAVE_EXCLUIR_NAVEGADOR) !== 'nao';
		this.conexao = new ConexaoAuxiliar({
			criarSocket: (url) => new WebSocket(url) as unknown as SocketAuxiliar,
			permissao: () => permissaoRedeLocal(navigator.permissions),
			agendar: (fn, ms) => {
				const id = setTimeout(fn, ms);
				return () => clearTimeout(id);
			},
		});
		let anterior: EstadoAuxiliar = 'desligado';
		this.conexao.aoEstado((e) => {
			// Abriu o pragas:// e nada respondeu em ~20 s: provavelmente foi desinstalado. Esquece a instalação,
			// para o próximo "Compartilhar" cair no fallback em vez de tentar abrir de novo.
			if (anterior === 'abrindo' && e === 'nao_encontrado') gravar(CHAVE_INSTALADO, null);
			anterior = e;
			// Caiu ou trocou: o que sobrou no buffer é áudio velho.
			if (e !== 'conectado') this.trilha?.limpar();
			if (e === 'codigo_incorreto') gravar(CHAVE_CODIGO, null); // o auxiliar abriu de novo com outro código
			this.ouvir.estado(e, this.conexao.info, this.conexao.erroCaptura);
		});
		this.conexao.aoPcm((pcm) => this.trilha?.alimentar(pcm));
		this.conexao.aoAceito((codigo, app) => {
			gravar(CHAVE_CODIGO, codigo);
			gravar(CHAVE_INSTALADO, app ?? '?');
		});
		this.conexao.configurar(this._excluirNavegador);
	}

	/** O auxiliar já conectou neste navegador (então o pragas:// deve estar registrado). */
	get instalado(): boolean {
		return ler(CHAVE_INSTALADO) !== null;
	}
	/** Conectado ou a caminho (abrindo, reconectando): vale juntar a trilha à transmissão. */
	get ativo(): boolean {
		return ATIVOS.includes(this.conexao.estado);
	}
	get excluirNavegador(): boolean {
		return this._excluirNavegador;
	}

	/** Liga/desliga "tirar o som deste navegador"; vale na hora se já estiver conectado. */
	definirExcluirNavegador(sim: boolean): void {
		this._excluirNavegador = sim;
		gravar(CHAVE_EXCLUIR_NAVEGADOR, sim ? 'sim' : 'nao');
		this.conexao.configurar(sim);
	}

	/**
	 * Abre o auxiliar pelo pragas:// com um código novo e conecta assim que ele subir.
	 * Chame DIRETO num clique: o navegador só abre programas externos com gesto do usuário.
	 */
	abrir(): void {
		this.garantirTrilha();
		const codigo = novoCodigoSessao((a) => crypto.getRandomValues(a));
		this.lancar(urlIniciar(codigo));
		this.conexao.abrir(codigo);
	}

	/** Parei de compartilhar: o auxiliar aberto pelo site fecha (o aberto à mão continua). */
	encerrar(): void {
		this.conexao.encerrar();
		this.trilha?.limpar();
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

	/**
	 * Uma cópia da faixa para UMA transmissão (pare-a ao terminar). null se o auxiliar não estiver
	 * conectado nem a caminho. Abrindo, a faixa vai em silêncio até o som chegar.
	 */
	faixaParaTransmitir(): MediaStreamTrack | null {
		return this.ativo && this.trilha ? this.trilha.faixa.clone() : null;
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
