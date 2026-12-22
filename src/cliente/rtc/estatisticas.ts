// Números reais do envio para cada espectador e o aviso de sobrecarga. Funções puras (testáveis).
import type { Qualidade } from './qualidade';

export type EstatisticaEnvio = {
	largura: number;
	altura: number;
	fps: number;
	/** bits por segundo desde a leitura anterior (null na primeira) */
	bitrate: number | null;
	/** none | cpu | bandwidth | other */
	limitacao: string;
	codec: string;
	/** ex.: "libvpx" (software) ou "MediaFoundation… (NVIDIA…)" (hardware) */
	codificador: string;
	/** null quando o navegador não informa */
	hardware: boolean | null;
	/** tempo médio de codificação por quadro desde a leitura anterior, em ms (null na primeira) */
	msQuadro: number | null;
	/** estimativa de banda de saída desta conexão (availableOutgoingBitrate), em bits/s; null se não houver */
	banda: number | null;
};

export type Amostra = { bytes: number; ms: number; quadros?: number; codificacao?: number };

type Registro = Record<string, unknown>;

/** Resume o getStats() de uma conexão de saída. null enquanto não há vídeo codificado. */
export function resumirEnvio(relatorio: Iterable<unknown>, anterior: Amostra | null): { estat: EstatisticaEnvio; amostra: Amostra } | null {
	const itens = [...relatorio] as Registro[];
	const v = itens.find((s) => s.type === 'outbound-rtp' && s.kind === 'video');
	if (!v || typeof v.frameWidth !== 'number') return null;
	const num = (x: unknown) => (typeof x === 'number' ? x : 0);
	const amostra = { bytes: num(v.bytesSent), ms: num(v.timestamp), quadros: num(v.framesEncoded), codificacao: num(v.totalEncodeTime) };
	const dt = anterior ? amostra.ms - anterior.ms : 0;
	const codec = itens.find((s) => s.type === 'codec' && s.id === v.codecId);
	const par = itens.find((s) => s.type === 'candidate-pair' && s.nominated === true && typeof s.availableOutgoingBitrate === 'number');
	const quadros = anterior?.quadros !== undefined ? amostra.quadros - anterior.quadros : 0;
	return {
		amostra,
		estat: {
			largura: v.frameWidth,
			altura: num(v.frameHeight),
			fps: Math.round(num(v.framesPerSecond)),
			bitrate: anterior && dt > 0 ? Math.max(0, Math.round(((amostra.bytes - anterior.bytes) * 8000) / dt)) : null,
			limitacao: typeof v.qualityLimitationReason === 'string' ? v.qualityLimitationReason : 'none',
			codec: typeof codec?.mimeType === 'string' ? codec.mimeType.replace(/^video\//, '') : '?',
			codificador: typeof v.encoderImplementation === 'string' ? v.encoderImplementation : '?',
			hardware: typeof v.powerEfficientEncoder === 'boolean' ? v.powerEfficientEncoder : null,
			msQuadro: quadros > 0 ? Math.round(((amostra.codificacao - (anterior?.codificacao ?? 0)) / quadros) * 1000 * 100) / 100 : null,
			banda: par ? (par.availableOutgoingBitrate as number) : null,
		},
	};
}

export type Sobrecarga = 'cpu' | 'bandwidth';
export const PRAZO_SOBRECARGA_MS = 5000;

/** Diz quando algum espectador está limitado por CPU ou banda, sem parar, há MAIS de 5 s. */
export class VigiaSobrecarga {
	private readonly desde = new Map<string, number>();

	avaliar(leituras: ReadonlyMap<string, { limitacao: string }>, agoraMs: number): Sobrecarga | null {
		for (const id of [...this.desde.keys()]) if (!leituras.has(id)) this.desde.delete(id);
		let resultado: Sobrecarga | null = null;
		for (const [id, { limitacao }] of leituras) {
			if (limitacao !== 'cpu' && limitacao !== 'bandwidth') {
				this.desde.delete(id);
				continue;
			}
			const inicio = this.desde.get(id) ?? agoraMs;
			this.desde.set(id, inicio);
			// CPU tem prioridade: afeta todos os espectadores.
			if (agoraMs - inicio > PRAZO_SOBRECARGA_MS && resultado !== 'cpu') resultado = limitacao;
		}
		return resultado;
	}

	/** Trocou de preset ou parou: conta do zero. */
	zerar(): void {
		this.desde.clear();
	}
}

/** O aviso sugere um preset mais leve, quando existe um. */
export function textoSobrecarga(causa: Sobrecarga, q: Qualidade): string {
	const quem = causa === 'cpu' ? 'Seu PC' : 'Sua internet';
	const troca = { maximo: '; troque para Jogo', jogo: '; troque para Texto', texto: '' }[q];
	return `${quem} não está aguentando este preset${troca}.`;
}

export function textoEstatistica(e: EstatisticaEnvio): string {
	const limite = { none: 'sem limitação', cpu: 'limitado pelo PC', bandwidth: 'limitado pela internet' }[e.limitacao] ?? `limitação: ${e.limitacao}`;
	const tipo = e.hardware === null ? '' : e.hardware ? ', hardware' : ', software';
	const mbps = e.bitrate === null ? '…' : (e.bitrate / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
	return `${e.largura}×${e.altura} · ${e.fps} fps · ${mbps} Mbps · ${limite} · ${e.codec} (${e.codificador}${tipo})`;
}
