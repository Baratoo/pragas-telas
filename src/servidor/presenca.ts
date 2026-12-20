// Lógica pura de presença: sem APIs do Workers, para poder testar com vitest em Node.
import {
	ehIdSala,
	LIMITE_POR_SALA,
	nickUnico,
	normalizarNick,
	SALAS,
	type CodigoErro,
	type IdSala,
	type MsgLobby,
} from '../compartilhado/protocolo';

/** Estado de uma conexão, guardado no attachment do WebSocket (precisa ficar < 16 KB). */
export type Sessao = {
	id: string;
	/** null até o hello ser aceito */
	nick: string | null;
	sala: IdSala | null;
	ao_vivo: boolean;
	/** a transmissão tem áudio (só faz sentido com ao_vivo) */
	audio: boolean;
	/** ids de quem esta sessão está assistindo (máx. 5: os outros da sala) */
	assistindo: string[];
	/** códigos do servidor errados nesta conexão (ver senha.ts) */
	tentativas: number;
};

export function novaSessao(id: string): Sessao {
	return { id, nick: null, sala: null, ao_vivo: false, audio: false, assistindo: [], tentativas: 0 };
}

/** Outra sessão identificada na MESMA sala que `eu` (e diferente de mim), ou null. */
function naMesmaSala(eu: Sessao, outroId: string, todas: readonly Sessao[]): Sessao | null {
	if (eu.sala === null || outroId === eu.id) return null;
	const outro = todas.find((s) => s.id === outroId);
	return outro && outro.nick !== null && outro.sala === eu.sala ? outro : null;
}

/**
 * `assistir {alvo}`: só dentro de uma sala, alvo na MESMA sala e AO VIVO.
 * Em caso de sucesso registra o alvo em `eu.assistindo` e devolve a sessão do alvo
 * (o servidor manda `pedido_assistir` para ela). Pedir de novo é permitido (tentar de novo).
 */
export function pedirAssistir(eu: Sessao, alvoId: string, todas: readonly Sessao[]): CodigoErro | Sessao {
	if (eu.sala === null) return 'fora_da_sala';
	const alvo = naMesmaSala(eu, alvoId, todas);
	if (!alvo || !alvo.ao_vivo) return 'alvo_invalido';
	if (!eu.assistindo.includes(alvoId)) eu.assistindo.push(alvoId);
	return alvo;
}

/** `parar_assistir {alvo}`: tira da lista. Devolve true se estava assistindo (avisar o alvo). */
export function pararAssistir(eu: Sessao, alvoId: string): boolean {
	const i = eu.assistindo.indexOf(alvoId);
	if (i < 0) return false;
	eu.assistindo.splice(i, 1);
	return true;
}

/** `sinal {para}`: só entre pessoas da MESMA sala. O conteúdo (`dados`) nunca é lido. */
export function destinoDoSinal(eu: Sessao, paraId: string, todas: readonly Sessao[]): CodigoErro | Sessao {
	if (eu.sala === null) return 'fora_da_sala';
	return naMesmaSala(eu, paraId, todas) ?? 'alvo_invalido';
}

/**
 * Limpeza quando `eu` sai da sala, troca de sala, para de compartilhar ou desconecta.
 * - `parouDeAssistir`: ids que `eu` assistia → recebem `fim_assistir {de: eu}`; a lista de `eu` é zerada.
 * - `espectadores`: sessões que assistiam `eu` e foram alteradas (gravar o attachment delas).
 *   Elas fecham a conexão sozinhas ao ver no `lobby` que `eu` não está mais ao vivo/na sala.
 * `incluirMinhaLista = false` quando só parei de compartilhar (continuo assistindo os outros).
 */
export function encerrarAssistir(
	eu: Sessao,
	todas: readonly Sessao[],
	incluirMinhaLista = true,
): { parouDeAssistir: string[]; espectadores: Sessao[] } {
	const parouDeAssistir = incluirMinhaLista ? eu.assistindo.splice(0) : [];
	const espectadores = todas.filter((s) => s.id !== eu.id && pararAssistir(s, eu.id));
	return { parouDeAssistir, espectadores };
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

/** Quantas pessoas identificadas estão na sala (sem contar `exceto`). */
export function ocupacao(sala: IdSala, todas: readonly Sessao[], exceto?: string): number {
	return todas.filter((s) => s.nick !== null && s.sala === sala && s.id !== exceto).length;
}

/**
 * Coloca `eu` na sala pedida. A validação do limite acontece AQUI, no servidor.
 * Se já estiver em outra sala, sai dela automaticamente (e deixa de estar ao vivo).
 * Retorna o código de erro, ou null em caso de sucesso (altera `eu`).
 */
export function entrarNaSala(eu: Sessao, sala: unknown, todas: readonly Sessao[]): CodigoErro | null {
	if (!ehIdSala(sala)) return 'sala_inexistente';
	if (eu.sala === sala) return null; // já está nela: nada muda
	if (ocupacao(sala, todas, eu.id) >= LIMITE_POR_SALA) return 'sala_cheia';
	eu.sala = sala;
	eu.ao_vivo = false;
	eu.audio = false;
	return null;
}

/** Tira `eu` da sala atual (volta para "No lobby"). Idempotente. Retorna true se mudou algo. */
export function sairDaSala(eu: Sessao): boolean {
	if (eu.sala === null) return false;
	eu.sala = null;
	eu.ao_vivo = false;
	eu.audio = false;
	return true;
}

/**
 * Marca ou desmarca o próprio AO VIVO. Só dentro de uma sala.
 * Sem transmissão não há áudio (`audio` vira false quando `ativo` é false).
 * Retorna 'fora_da_sala', 'mudou' ou 'igual' (nada a difundir).
 */
export function definirCompartilhando(eu: Sessao, ativo: boolean, audio: boolean): 'fora_da_sala' | 'mudou' | 'igual' {
	if (eu.sala === null) return 'fora_da_sala';
	const comAudio = ativo && audio;
	if (eu.ao_vivo === ativo && eu.audio === comAudio) return 'igual';
	eu.ao_vivo = ativo;
	eu.audio = comAudio;
	return 'mudou';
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
