// Protocolo WebSocket do Pragas Telas. Espelha docs/PROTOCOLO.md (fonte única dos tipos).
// Este arquivo é usado pelo servidor (Worker/DO), pelo cliente (navegador) e pelos testes:
// não pode depender de APIs específicas de nenhum deles.

export const SALAS = [
	{ id: 'sala-1', nome: 'Sala 1' },
	{ id: 'sala-2', nome: 'Sala 2' },
	{ id: 'sala-3', nome: 'Sala 3' },
	{ id: 'sala-4', nome: 'Sala 4' },
] as const;

export type IdSala = (typeof SALAS)[number]['id'];

export const LIMITE_POR_SALA = 6;
/** Máximo de caracteres do nick (contando o sufixo " (2)" de nick repetido). */
export const NICK_MAX = 20;
export const CODIGO_MAX = 128;
/** Tamanho máximo (caracteres) de uma mensagem recebida pelo servidor. SDP costuma ter poucos KB. */
export const MENSAGEM_MAX = 64 * 1024;

// ---------- Cliente → servidor ----------
export type MsgHello = { tipo: 'hello'; nick: string; codigo?: string };
export type MsgEntrar = { tipo: 'entrar'; sala: IdSala };
export type MsgSair = { tipo: 'sair' };
/** `audio`: a transmissão tem faixa de áudio de verdade (só da transmissão, nunca microfone). */
export type MsgCompartilhando = { tipo: 'compartilhando'; ativo: boolean; audio: boolean };
export type MsgAssistir = { tipo: 'assistir'; alvo: string };
export type MsgPararAssistir = { tipo: 'parar_assistir'; alvo: string };
export type MsgSinalCliente = { tipo: 'sinal'; para: string; dados: unknown };

export type MensagemCliente =
	| MsgHello
	| MsgEntrar
	| MsgSair
	| MsgCompartilhando
	| MsgAssistir
	| MsgPararAssistir
	| MsgSinalCliente;

// ---------- Servidor → cliente ----------
/** `audio` só é true quando `ao_vivo` também é. */
export type Membro = { id: string; nick: string; ao_vivo: boolean; audio: boolean };
export type SalaLobby = { id: IdSala; nome: string; membros: Membro[] };

export type MsgBemVindo = { tipo: 'bem_vindo'; id: string };
export type PessoaNoLobby = { id: string; nick: string };
/** `no_lobby`: conectados (com hello aceito) que não estão em nenhuma sala. */
export type MsgLobby = { tipo: 'lobby'; salas: SalaLobby[]; no_lobby: PessoaNoLobby[] };
export type MsgSinalServidor = { tipo: 'sinal'; de: string; dados: unknown };
export type MsgErro = { tipo: 'erro'; codigo: CodigoErro };
export type MsgPedidoAssistir = { tipo: 'pedido_assistir'; de: string };
export type MsgFimAssistir = { tipo: 'fim_assistir'; de: string };

export type MensagemServidor =
	| MsgBemVindo
	| MsgLobby
	| MsgSinalServidor
	| MsgErro
	| MsgPedidoAssistir
	| MsgFimAssistir;

export const CODIGOS_ERRO = [
	'mensagem_invalida',
	'nao_identificado',
	'nick_invalido',
	'senha_incorreta',
	'tentativas_excedidas',
	'sala_inexistente',
	'sala_cheia',
	'fora_da_sala',
	'alvo_invalido',
] as const;
export type CodigoErro = (typeof CODIGOS_ERRO)[number];

// ---------- Validação ----------

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ehTextoId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;

export function ehIdSala(v: unknown): v is IdSala {
	return SALAS.some((s) => s.id === v);
}

/** Normaliza (NFC, sem espaços nas pontas) e valida um nick. Retorna o nick limpo ou null se inválido. */
export function normalizarNick(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const nick = v.normalize('NFC').trim();
	if (nick.length < 1 || [...nick].length > NICK_MAX) return null;
	// Sem caracteres de controle (inclui quebras de linha).
	if (/[\u0000-\u001f\u007f-\u009f]/.test(nick)) return null;
	return nick;
}

/**
 * Garante nick único (sem diferenciar maiúsculas): "Léo", "Léo (2)", "Léo (3)"...
 * Corta o nick base se preciso para o total caber em NICK_MAX.
 */
export function nickUnico(desejado: string, existentes: readonly string[]): string {
	const chave = (s: string) => s.normalize('NFC').toLocaleLowerCase('pt-BR');
	const usados = new Set(existentes.map(chave));
	if (!usados.has(chave(desejado))) return desejado;
	for (let n = 2; ; n++) {
		const sufixo = ` (${n})`;
		const base = [...desejado].slice(0, NICK_MAX - sufixo.length).join('').trimEnd();
		const candidato = base + sufixo;
		if (!usados.has(chave(candidato))) return candidato;
	}
}

/**
 * Faz parse e valida a forma de uma mensagem do cliente.
 * Não valida regras de negócio (sala cheia, alvo existente etc.): isso é do servidor.
 * O nick é verificado só quanto ao tipo; normalizarNick valida o conteúdo.
 */
export function lerMensagemCliente(bruto: unknown): MensagemCliente | null {
	if (typeof bruto !== 'string' || bruto.length > MENSAGEM_MAX) return null;
	let m: unknown;
	try {
		m = JSON.parse(bruto);
	} catch {
		return null;
	}
	if (!ehObjeto(m)) return null;
	switch (m.tipo) {
		case 'hello':
			if (typeof m.nick !== 'string') return null;
			if (m.codigo !== undefined && (typeof m.codigo !== 'string' || m.codigo.length > CODIGO_MAX)) return null;
			return m.codigo === undefined ? { tipo: 'hello', nick: m.nick } : { tipo: 'hello', nick: m.nick, codigo: m.codigo };
		case 'entrar':
			return typeof m.sala === 'string' ? ({ tipo: 'entrar', sala: m.sala } as MsgEntrar) : null;
		case 'sair':
			return { tipo: 'sair' };
		case 'compartilhando':
			if (typeof m.ativo !== 'boolean' || typeof m.audio !== 'boolean') return null;
			// Sem transmissão não há áudio.
			return { tipo: 'compartilhando', ativo: m.ativo, audio: m.ativo && m.audio };
		case 'assistir':
		case 'parar_assistir':
			return ehTextoId(m.alvo) ? { tipo: m.tipo, alvo: m.alvo } : null;
		case 'sinal':
			return ehTextoId(m.para) && 'dados' in m ? { tipo: 'sinal', para: m.para, dados: m.dados } : null;
		default:
			return null;
	}
}

/** Faz parse de uma mensagem do servidor (uso no cliente). Validação leve: o servidor é confiável. */
export function lerMensagemServidor(bruto: unknown): MensagemServidor | null {
	if (typeof bruto !== 'string') return null;
	try {
		const m: unknown = JSON.parse(bruto);
		if (!ehObjeto(m) || typeof m.tipo !== 'string') return null;
		const tipos = ['bem_vindo', 'lobby', 'sinal', 'erro', 'pedido_assistir', 'fim_assistir'];
		return tipos.includes(m.tipo) ? (m as MensagemServidor) : null;
	} catch {
		return null;
	}
}
