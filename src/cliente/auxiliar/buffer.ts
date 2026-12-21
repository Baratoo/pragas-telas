// Buffer anti-engasgo do áudio do auxiliar (roda dentro do AudioWorklet). Lógica pura, testada em tests/.
//
// - Só começa a tocar quando junta o ALVO (base + atraso escolhido no slider de sincronia).
// - O relógio do auxiliar (placa de som/Windows) e o do AudioContext nunca batem exatamente:
//   a velocidade de leitura varia no máximo ±0,5% (inaudível) para manter o nível perto do alvo.
// - Faltou áudio (engasgo): toca silêncio e volta a juntar o alvo antes de recomeçar.
// - Sobrou muito (aba travou e chegou tudo de uma vez): descarta o excesso de uma vez.

/** Folga mínima contra travadas da página (as mensagens passam pela thread principal). */
export const BASE_MS = 50;
export const MAX_ATRASO_MS = 500;
/** Acima do alvo + isto, descarta o excesso na hora, em vez de corrigir devagar. */
export const EXCESSO_MS = 150;
/** Ajuste por segundo de erro e teto do ajuste de velocidade. */
const GANHO = 0.2;
const MAX_AJUSTE = 0.005;
/** O nível oscila a cada pacote (10 ms): o ajuste usa a média dos últimos ~1 s. */
const SUAVIZACAO_S = 1;

export class BufferPcm {
	private readonly cap: number;
	private readonly esq: Float32Array;
	private readonly dir: Float32Array;
	/** Posições absolutas em quadros de ENTRADA; `leitura` é fracionária (reamostragem). */
	private escrita = 0;
	private leitura = 0;
	private tocando = false;
	private alvo = 0;
	/** Média móvel do erro de nível, em segundos. */
	private erroMedio = 0;
	/** Quadros de entrada por quadro de saída, sem ajuste (1 quando as taxas batem). */
	private readonly passoBase: number;
	engasgos = 0;
	descartes = 0;

	constructor(
		private readonly taxaEntrada: number,
		taxaSaida = taxaEntrada,
		atrasoMs = 0,
	) {
		this.cap = taxaEntrada * 2; // 2 s
		this.esq = new Float32Array(this.cap);
		this.dir = new Float32Array(this.cap);
		this.passoBase = taxaEntrada / taxaSaida;
		this.definirAtraso(atrasoMs);
	}

	/** Quadros de entrada guardados e ainda não lidos. */
	get nivel(): number {
		return this.escrita - this.leitura;
	}

	get nivelMs(): number {
		return (this.nivel / this.taxaEntrada) * 1000;
	}

	get alvoMs(): number {
		return (this.alvo / this.taxaEntrada) * 1000;
	}

	private ms(ms: number): number {
		return Math.round((ms * this.taxaEntrada) / 1000);
	}

	/** Atraso do áudio (sincronia). Aumentar espera juntar mais; diminuir descarta a diferença. */
	definirAtraso(ms: number): void {
		const atraso = Math.min(MAX_ATRASO_MS, Math.max(0, Number.isFinite(ms) ? ms : 0));
		this.alvo = this.ms(BASE_MS + atraso);
		if (this.nivel > this.alvo + this.ms(20)) this.leitura = this.escrita - this.alvo;
		else if (this.alvo > this.nivel + this.ms(20)) this.tocando = false;
	}

	limpar(): void {
		this.leitura = this.escrita;
		this.tocando = false;
	}

	/** PCM s16 estéreo intercalado. */
	escrever(pcm: Int16Array): void {
		let quadros = pcm.length >> 1;
		let inicio = 0;
		if (quadros > this.cap) {
			inicio = quadros - this.cap;
			quadros = this.cap;
		}
		for (let i = 0; i < quadros; i++) {
			const k = (this.escrita + i) % this.cap;
			this.esq[k] = pcm[2 * (inicio + i)]! / 32768;
			this.dir[k] = pcm[2 * (inicio + i) + 1]! / 32768;
		}
		this.escrita += quadros;
		if (this.nivel > this.alvo + this.ms(EXCESSO_MS) || this.nivel > this.cap - 2) {
			this.leitura = this.escrita - this.alvo;
			this.descartes++;
		}
	}

	/** Preenche as saídas (mesmo tamanho). Devolve false quando tocou silêncio. */
	ler(saidaEsq: Float32Array, saidaDir: Float32Array): boolean {
		const n = saidaEsq.length;
		if (!this.tocando) {
			if (this.nivel < this.alvo) return silencio(saidaEsq, saidaDir);
			this.tocando = true;
			this.erroMedio = 0;
		}
		const erroS = (this.nivel - this.alvo) / this.taxaEntrada;
		this.erroMedio += (erroS - this.erroMedio) * Math.min(1, (n * this.passoBase) / this.taxaEntrada / SUAVIZACAO_S);
		const passo = this.passoBase * (1 + Math.min(MAX_AJUSTE, Math.max(-MAX_AJUSTE, this.erroMedio * GANHO)));
		if (this.nivel < n * passo + 2) {
			this.engasgos++;
			this.tocando = false;
			return silencio(saidaEsq, saidaDir);
		}
		let pos = this.leitura;
		for (let i = 0; i < n; i++) {
			const i0 = Math.floor(pos);
			const frac = pos - i0;
			const a = i0 % this.cap;
			const b = (i0 + 1) % this.cap;
			saidaEsq[i] = this.esq[a]! + (this.esq[b]! - this.esq[a]!) * frac;
			saidaDir[i] = this.dir[a]! + (this.dir[b]! - this.dir[a]!) * frac;
			pos += passo;
		}
		this.leitura = pos;
		return true;
	}
}

function silencio(a: Float32Array, b: Float32Array): false {
	a.fill(0);
	b.fill(0);
	return false;
}

/** Pico (0..1) em dB, de -60 a 0, como fração 0..1 para o medidor. */
export function fracaoDoMedidor(pico: number): number {
	if (!(pico > 0)) return 0;
	return Math.min(1, Math.max(0, (20 * Math.log10(pico) + 60) / 60));
}
