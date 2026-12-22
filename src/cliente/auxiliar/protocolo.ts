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

/**
 * `substituir: false`: se outra aba estiver usando o auxiliar, recusa (ocupado) em vez de tomar o lugar dela.
 * `excluir_navegador`: tira da captura o navegador desta conexão (para assistir no mesmo PC sem eco).
 */
export type OlaAuxiliar = { tipo: 'ola'; versao: number; token: string; substituir: boolean; excluir_navegador: boolean };

/** Site → auxiliar, depois do "pronto". */
export type MsgParaAuxiliar =
	/** Parei de compartilhar: o auxiliar aberto pelo site fecha. */
	| { tipo: 'encerrar' }
	| { tipo: 'configurar'; excluir_navegador: boolean };

export type InfoAuxiliar = {
	/** "wasapi": som do PC; "tom": tom de teste (--tom). */
	fonte: 'wasapi' | 'tom';
	/** Processo excluído (ex.: "Discord.exe"); null = Discord fechado, vai o som do PC inteiro. */
	excluindo: string | null;
	/** Quantos Discords estão abertos (todos ficam de fora). */
	discords: number;
	/** Navegador tirado da captura (ex.: "chrome.exe"); null = não excluído (ou não identificado). */
	navegador: string | null;
};

export type MsgAuxiliar =
	| { tipo: 'pronto'; versao: number; taxa: number; canais: number; formato: string; app: string | null }
	| ({ tipo: 'estado' } & InfoAuxiliar)
	| { tipo: 'erro'; codigo: string; detalhe?: string };

/** Onde o site publica o auxiliar (scripts/publicar-auxiliar.mjs copia para public/auxiliar/). */
export const URL_DOWNLOAD_AUXILIAR = '/auxiliar/pragas-auxiliar.exe';
export const URL_VERSAO_AUXILIAR = '/auxiliar/versao.json';

export type VersaoPublicada = { versao: string; tamanho: number };

/** Lê o /auxiliar/versao.json (o mesmo que o auxiliar usa para se atualizar); null se não for válido. */
export function lerVersaoPublicada(texto: string): VersaoPublicada | null {
	try {
		const o = JSON.parse(texto) as Record<string, unknown>;
		return typeof o.versao === 'string' && /^\d+\.\d+\.\d+$/.test(o.versao) && typeof o.tamanho === 'number' && o.tamanho > 0
			? { versao: o.versao, tamanho: o.tamanho }
			: null;
	} catch {
		return null;
	}
}

/** Endereço que o Windows entrega ao auxiliar (registrado em HKCU pelo próprio auxiliar). */
export const ESQUEMA_AUXILIAR = 'pragas';
export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Tamanho do código gerado pelo site a cada abertura (o auxiliar aceita de 6 a 32). */
export const TAMANHO_CODIGO_SESSAO = 16;

/** Código de uso único para uma abertura do auxiliar. `aleatorio`: crypto.getRandomValues. */
export function novoCodigoSessao(aleatorio: (a: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>): string {
	const n = ALFABETO_CODIGO.length; // 31
	const limite = 256 - (256 % n); // descarta o resto para não enviesar
	let s = '';
	while (s.length < TAMANHO_CODIGO_SESSAO) {
		for (const b of aleatorio(new Uint8Array(32))) {
			if (b < limite && s.length < TAMANHO_CODIGO_SESSAO) s += ALFABETO_CODIGO[b % n];
		}
	}
	return s;
}

/** pragas://iniciar?token=… (o auxiliar só aceita exatamente este formato). */
export function urlIniciar(codigo: string): string {
	return `${ESQUEMA_AUXILIAR}://iniciar?token=${codigo}`;
}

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
				? { tipo: 'pronto', versao: o.versao, taxa: o.taxa, canais: o.canais, formato: o.formato, app: typeof o.app === 'string' ? o.app : null }
				: null;
		case 'estado':
			return (o.fonte === 'wasapi' || o.fonte === 'tom') && (o.excluindo === null || typeof o.excluindo === 'string')
				? { tipo: 'estado', fonte: o.fonte, excluindo: o.excluindo, discords: typeof o.discords === 'number' ? o.discords : 0, navegador: typeof o.navegador === 'string' ? o.navegador : null }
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
