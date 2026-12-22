// Proteção do envio em mesh: quem compartilha manda UMA cópia codificada para cada espectador, todas pelo
// mesmo upload. Cada conexão tem a sua estimativa de banda e não sabe das outras; somadas, passam do upload e
// todas engasgam juntas. Aqui fica um ORÇAMENTO TOTAL dividido entre os espectadores, que se ajusta à
// internet e ao PC medidos. Função pura (sem navegador): os números vêm do getStats (estatisticas.ts).
//
// Medido no Edge (RTX 5060 Ti, fonte 1080p60 com movimento, conexões locais), base das regras abaixo:
// - H.264 em hardware, 10 Mbps/60 fps: 1 a 4 espectadores a ~58 fps, 4,5 → 7,7 ms por quadro. O PC aguenta;
//   o que não aguenta é o upload (4 × 10 = 40 Mbps).
// - VP8 (software, PC sem codificador em hardware): 1 espectador 8,5 ms/quadro; 3 espectadores 23 ms/quadro
//   (passa dos 16,7 ms de 60 fps) e cai para 41 fps. A 30 fps: 17,5 ms, dentro dos 33 ms.
// - Mesmo bitrate, 30 contra 60 fps (QP menor = imagem melhor): 4 Mbps → QP 46 a 30 fps, 50 a 60 fps;
//   2,5 Mbps a 60 fps o próprio navegador já caía para 31 fps. Abaixo de ~5 Mbps por pessoa, 30 fps é melhor.
import type { Perfil } from './qualidade';

/** Upload que o Máximo pode usar no começo, somando todos: 1 ou 2 pessoas a 10 Mbps, 3 a 6,7, 4 a 5. */
export const ORCAMENTO_INICIAL = 20_000_000;
/** Abaixo disso a imagem 1080p fica ruim demais; a estimativa de banda do navegador cuida do resto. */
export const PISO_POR_ESPECTADOR = 2_000_000;
/** Com menos que isto por pessoa, 30 fps dá imagem melhor que 60 (medido). */
export const BITRATE_PARA_60FPS = 5_000_000;
export const FPS_REDUZIDO = 30;
/** Conexão nova: a estimativa de banda ainda está subindo (~10 s); não conta como internet apertada. */
export const IDADE_MINIMA_MS = 20_000;
/** Leituras seguidas (a cada 2 s) antes de agir: ~6 s para apertar, ~10 s para soltar. */
export const LEITURAS_APERTO = 3;
export const LEITURAS_FOLGA = 5;
export const LEITURAS_PC = 3;

export type LeituraEnvio = {
	bitrate: number | null;
	/** availableOutgoingBitrate da conexão (bits/s) */
	banda: number | null;
	/** ms médios para codificar um quadro */
	msQuadro: number | null;
	limitacao: string;
	/** desde quando a conexão está conectada */
	idadeMs: number;
};

export type MotivoProtecao = 'nenhum' | 'espectadores' | 'internet' | 'pc';

export type Limites = {
	maxBitrate: number;
	maxFramerate: number;
	motivo: MotivoProtecao;
	/** orçamento total (bits/s) e espectadores */
	total: number;
	n: number;
};

type Teto = Pick<Perfil, 'maxBitrate' | 'maxFramerate'>;

export class OrcamentoEnvio {
	private total = ORCAMENTO_INICIAL;
	private internetNoLimite = false;
	private pcLento = false;
	private apertos = 0;
	private folgas = 0;
	private lentas = 0;

	/** Limites de cada espectador, para `n` espectadores e o teto do preset. */
	limites(perfil: Teto, n: number): Limites {
		const parte = Math.max(PISO_POR_ESPECTADOR, Math.min(perfil.maxBitrate, Math.floor(this.total / Math.max(1, n))));
		let fps = perfil.maxFramerate;
		if (fps > FPS_REDUZIDO && (parte < BITRATE_PARA_60FPS || this.pcLento)) fps = FPS_REDUZIDO;
		const reduzido = parte < perfil.maxBitrate || fps < perfil.maxFramerate;
		const motivo: MotivoProtecao = this.pcLento ? 'pc' : !reduzido ? 'nenhum' : this.internetNoLimite ? 'internet' : 'espectadores';
		return { maxBitrate: parte, maxFramerate: fps, motivo, total: this.total, n };
	}

	/**
	 * Uma leitura por espectador (a cada ~2 s). Devolve true quando os limites mudaram e precisam ser
	 * reaplicados nos emissores.
	 */
	avaliar(leituras: readonly LeituraEnvio[], perfil: Teto): boolean {
		const n = leituras.length;
		if (n === 0) {
			this.apertos = this.folgas = this.lentas = 0;
			return false;
		}
		const antes = this.limites(perfil, n);

		// PC: codificar um quadro está levando quase o tempo inteiro de um quadro (ou o navegador diz "cpu").
		const prazoQuadro = 1000 / antes.maxFramerate;
		const lento = leituras.some((l) => l.limitacao === 'cpu' || (l.msQuadro !== null && l.msQuadro > 0.85 * prazoQuadro));
		this.lentas = lento ? this.lentas + 1 : 0;
		if (this.lentas >= LEITURAS_PC) this.pcLento = true;

		// Internet: a estimativa de banda de alguma conexão madura ficou abaixo do teto que damos a ela.
		const maduras = leituras.filter((l) => l.idadeMs >= IDADE_MINIMA_MS && l.banda !== null) as (LeituraEnvio & { banda: number })[];
		const mediaBanda = maduras.length ? maduras.reduce((s, l) => s + l.banda, 0) / maduras.length : 0;
		const apertada = maduras.some((l) => l.banda < 0.9 * antes.maxBitrate);
		if (apertada) {
			this.apertos++;
			this.folgas = 0;
		} else if (maduras.length === n) {
			this.folgas++;
			this.apertos = 0;
		}
		if (this.apertos >= LEITURAS_APERTO) {
			// O que a internet aguenta, somando todos: 85% das estimativas (a fatia que cada conexão conseguiu).
			const cabe = Math.max(n * PISO_POR_ESPECTADOR, Math.round(mediaBanda * n * 0.85));
			if (cabe < this.total) {
				this.total = cabe;
				this.internetNoLimite = true;
			}
			this.apertos = 0;
		} else if (this.folgas >= LEITURAS_FOLGA && this.internetNoLimite) {
			// Solta aos poucos, só se as estimativas mostram sobra (o navegador sonda acima do que manda).
			if (mediaBanda * n >= 1.2 * this.total) this.total = Math.min(Math.round(this.total * 1.15), Math.round(mediaBanda * n * 0.85), ORCAMENTO_INICIAL);
			if (this.total >= ORCAMENTO_INICIAL) this.internetNoLimite = false;
			this.folgas = 0;
		}

		const depois = this.limites(perfil, n);
		return depois.maxBitrate !== antes.maxBitrate || depois.maxFramerate !== antes.maxFramerate || depois.motivo !== antes.motivo;
	}

	/** Trocou de preset ou parou de compartilhar: começa de novo. */
	zerar(): void {
		this.total = ORCAMENTO_INICIAL;
		this.internetNoLimite = this.pcLento = false;
		this.apertos = this.folgas = this.lentas = 0;
	}
}

/** Linha para quem compartilha; null quando não há redução. */
export function textoProtecao(l: Limites): string | null {
	const mbps = (l.maxBitrate / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
	const cada = `${mbps} Mbps e ${l.maxFramerate} fps para cada pessoa`;
	switch (l.motivo) {
		case 'nenhum':
			return null;
		case 'espectadores':
			return `Dividindo o upload entre ${l.n} pessoas: ${cada}.`;
		case 'internet':
			return `Sua internet está no limite: ${cada}, para ninguém travar.`;
		case 'pc':
			return `Seu PC está no limite para ${l.n} cópia(s): ${cada}.`;
	}
}
