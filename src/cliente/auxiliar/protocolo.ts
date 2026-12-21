// Protocolo entre o site e o auxiliar nativo (auxiliar/, C#). Espelha docs/AUXILIAR.md.
// O auxiliar escuta SÓ em 127.0.0.1, confere o Origin no handshake e exige o código da sessão.

export const PORTA_AUXILIAR = 47913;
export const URL_AUXILIAR = `ws://127.0.0.1:${PORTA_AUXILIAR}/audio`;
export const VERSAO_AUXILIAR = 1;
/** PCM que o auxiliar manda: s16le, estéreo intercalado (E, D, E, D...), 48 kHz. */
export const TAXA_AUXILIAR = 48000;

/** Códigos de fechamento do WebSocket usados pelo auxiliar. */
export const FECHAMENTO_AUXILIAR = {
	mensagem_invalida: 4000,
	token_incorreto: 4001,
	substituida: 4002,
	versao_incompativel: 4003,
	tempo_esgotado: 4004,
	ocupado: 4005,
} as const;

/** `substituir: false`: se outra aba estiver usando o auxiliar, recusa (ocupado) em vez de tomar o lugar dela. */
export type OlaAuxiliar = { tipo: 'ola'; versao: number; token: string; substituir: boolean };

export type InfoAuxiliar = {
	/** "wasapi": som do PC; "tom": tom de teste (--tom). */
	fonte: 'wasapi' | 'tom';
	/** Processo excluído (ex.: "Discord.exe"); null = Discord fechado, vai o som do PC inteiro. */
	excluindo: string | null;
	/** Quantos Discords estão abertos (só um é excluído). */
	discords: number;
};

export type MsgAuxiliar =
	| { tipo: 'pronto'; versao: number; taxa: number; canais: number; formato: string }
	| ({ tipo: 'estado' } & InfoAuxiliar)
	| { tipo: 'erro'; codigo: string; detalhe?: string };

/** Lê uma mensagem de texto do auxiliar; null se não for reconhecida. */
export function lerMsgAuxiliar(texto: string): MsgAuxiliar | null {
	let m: unknown;
	try {
		m = JSON.parse(texto);
	} catch {
		return null;
	}
	if (typeof m !== 'object' || m === null) return null;
	const o = m as Record<string, unknown>;
	switch (o.tipo) {
		case 'pronto':
			return typeof o.versao === 'number' && o.taxa === TAXA_AUXILIAR && o.canais === 2 && o.formato === 's16le'
				? { tipo: 'pronto', versao: o.versao, taxa: o.taxa, canais: o.canais, formato: o.formato }
				: null;
		case 'estado':
			return (o.fonte === 'wasapi' || o.fonte === 'tom') && (o.excluindo === null || typeof o.excluindo === 'string')
				? { tipo: 'estado', fonte: o.fonte, excluindo: o.excluindo, discords: typeof o.discords === 'number' ? o.discords : 0 }
				: null;
		case 'erro':
			return typeof o.codigo === 'string' ? { tipo: 'erro', codigo: o.codigo, ...(typeof o.detalhe === 'string' && { detalhe: o.detalhe }) } : null;
		default:
			return null;
	}
}

/** O código aparece como "K7P 29Q": aceita espaço, hífen e minúsculas. */
export function normalizarCodigo(s: string): string {
	return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
