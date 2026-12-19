import { describe, expect, it } from 'vitest';
import { escolherNick, montarLobby, novaSessao, type Sessao } from '../src/servidor/presenca';

const s = (id: string, nick: string | null, sala: Sessao['sala'] = null, ao_vivo = false, audio = false): Sessao => ({ id, nick, sala, ao_vivo, audio });

describe('montarLobby', () => {
	it('sempre devolve as 4 salas, mesmo vazias', () => {
		const lobby = montarLobby([novaSessao('a')]);
		expect(lobby.tipo).toBe('lobby');
		expect(lobby.salas.map((x) => x.id)).toEqual(['sala-1', 'sala-2', 'sala-3', 'sala-4']);
		expect(lobby.salas.every((x) => x.membros.length === 0)).toBe(true);
		expect(lobby.no_lobby).toEqual([]);
	});

	it('lista só identificados e expõe ao_vivo e audio', () => {
		const sala2 = montarLobby([s('a', 'Ana', 'sala-2', true, true), s('b', null, 'sala-2'), s('c', 'Caio', 'sala-2', false, true)]).salas[1];
		expect(sala2.membros).toEqual([
			{ id: 'a', nick: 'Ana', ao_vivo: true, audio: true },
			{ id: 'c', nick: 'Caio', ao_vivo: false, audio: false },
		]);
	});

	it('no_lobby tem quem está conectado sem sala (sem os não identificados)', () => {
		const lobby = montarLobby([s('a', 'Ana'), s('b', null), s('c', 'Caio', 'sala-1')]);
		expect(lobby.no_lobby).toEqual([{ id: 'a', nick: 'Ana' }]);
	});

	it('quem desconecta some de tudo (a sessão sai da lista)', () => {
		const todas = [s('a', 'Ana'), s('c', 'Caio', 'sala-1')];
		const depois = montarLobby(todas.filter((x) => x.id !== 'c'));
		expect(depois.salas[0].membros).toEqual([]);
		expect(depois.no_lobby.map((p) => p.id)).toEqual(['a']);
	});
});

describe('escolherNick', () => {
	it('valida e evita repetidos, ignorando a própria sessão e os não identificados', () => {
		const eu = s('eu', null);
		const todas = [eu, s('a', 'Léo'), s('b', null)];
		expect(escolherNick('  Léo ', eu, todas)).toBe('Léo (2)');
		expect(escolherNick('Bia', eu, todas)).toBe('Bia');
		expect(escolherNick('', eu, todas)).toBeNull();
		expect(escolherNick('x'.repeat(21), eu, todas)).toBeNull();
	});
});
