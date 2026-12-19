// Lógica pura de presença: sem APIs do Workers, para poder testar com vitest em Node.
import { nickUnico, normalizarNick, SALAS, type IdSala, type MsgLobby } from '../compartilhado/protocolo';

/** Estado de uma conexão, guardado no attachment do WebSocket (precisa ficar < 16 KB). */
export type Sessao = {
	id: string;
	/** null até o hello ser aceito */
	nick: string | null;
	sala: IdSala | null;
	ao_vivo: boolean;
	/** a transmissão tem áudio (só faz sentido com ao_vivo) */
	audio: boolean;
};

export function novaSessao(id: string): Sessao {
	return { id, nick: null, sala: null, ao_vivo: false, audio: false };
}

/**
 * Decide o nick final de quem mandou hello: valida e, se já houver alguém com o mesmo nick,
 * acrescenta o sufixo " (2)", " (3)"... Retorna null se o nick for inválido.
 */
export function escolherNick(desejado: unknown, eu: Sessao, todas: readonly Sessao[]): string | null {
	const nick = normalizarNick(desejado);
	if (!nick) return null;
	const outros = todas.filter((s) => s.id !== eu.id && s.nick !== null).map((s) => s.nick as string);
	return nickUnico(nick, outros);
}

/** Monta a mensagem `lobby`: as 4 salas, na ordem, com seus membros e quem está conectado sem sala. */
export function montarLobby(sessoes: readonly Sessao[]): MsgLobby {
	const identificadas = sessoes.filter((x) => x.nick !== null);
	return {
		tipo: 'lobby',
		salas: SALAS.map((s) => ({
			id: s.id,
			nome: s.nome,
			membros: identificadas
				.filter((x) => x.sala === s.id)
				.map((x) => ({ id: x.id, nick: x.nick as string, ao_vivo: x.ao_vivo, audio: x.ao_vivo && x.audio })),
		})),
		no_lobby: identificadas.filter((x) => x.sala === null).map((x) => ({ id: x.id, nick: x.nick as string })),
	};
}
