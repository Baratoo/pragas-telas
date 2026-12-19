// Lógica pura de presença: sem APIs do Workers, para poder testar com vitest em Node.
import { SALAS, type IdSala, type MsgLobby } from '../compartilhado/protocolo';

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

/** Monta a mensagem `lobby` com as 4 salas, na ordem, e os membros identificados de cada uma. */
export function montarLobby(sessoes: readonly Sessao[]): MsgLobby {
	return {
		tipo: 'lobby',
		salas: SALAS.map((s) => ({
			id: s.id,
			nome: s.nome,
			membros: sessoes
				.filter((x) => x.nick !== null && x.sala === s.id)
				.map((x) => ({ id: x.id, nick: x.nick as string, ao_vivo: x.ao_vivo, audio: x.ao_vivo && x.audio })),
		})),
	};
}
