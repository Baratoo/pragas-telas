import { describe, expect, it } from 'vitest';
import { definirCompartilhando, entrarNaSala, escolherNick, montarLobby, novaSessao, ocupacao, sairDaSala, type Sessao } from '../src/servidor/presenca';

const s = (id: string, nick: string | null, sala: Sessao['sala'] = null, ao_vivo = false, audio = false): Sessao => ({ id, nick, sala, ao_vivo, audio, assistindo: [], tentativas: 0 });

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

describe('entrar e sair de sala (validação no servidor)', () => {
	const cheia = () => Array.from({ length: 6 }, (_, i) => s(`p${i}`, `P${i}`, 'sala-1'));

	it('sala cheia: o 7º recebe sala_cheia e não entra', () => {
		const todas = cheia();
		const setimo = s('x', 'Sétimo');
		expect(entrarNaSala(setimo, 'sala-1', [...todas, setimo])).toBe('sala_cheia');
		expect(setimo.sala).toBeNull();
		expect(ocupacao('sala-1', todas)).toBe(6);
	});

	it('quem já está na sala cheia pode "entrar" de novo sem erro (nada muda)', () => {
		const todas = cheia();
		expect(entrarNaSala(todas[0], 'sala-1', todas)).toBeNull();
		expect(todas[0].sala).toBe('sala-1');
	});

	it('não identificados não ocupam vaga', () => {
		const todas = [...Array.from({ length: 5 }, (_, i) => s(`p${i}`, `P${i}`, 'sala-1')), s('fantasma', null, 'sala-1')];
		const novo = s('n', 'Novo');
		expect(entrarNaSala(novo, 'sala-1', [...todas, novo])).toBeNull();
	});

	it('entrar em outra sala sai da anterior automaticamente (e deixa de estar ao vivo)', () => {
		const eu = s('eu', 'Eu', 'sala-1', true, true);
		const todas = [eu, s('a', 'Ana', 'sala-1')];
		expect(entrarNaSala(eu, 'sala-2', todas)).toBeNull();
		const lobby = montarLobby(todas);
		expect(lobby.salas[0].membros.map((m) => m.id)).toEqual(['a']);
		expect(lobby.salas[1].membros).toEqual([{ id: 'eu', nick: 'Eu', ao_vivo: false, audio: false }]);
	});

	it('sala inexistente', () => {
		const eu = s('eu', 'Eu');
		expect(entrarNaSala(eu, 'sala-9', [eu])).toBe('sala_inexistente');
		expect(entrarNaSala(eu, 42, [eu])).toBe('sala_inexistente');
		expect(eu.sala).toBeNull();
	});

	it('sair volta para "No lobby" e é idempotente', () => {
		const eu = s('eu', 'Eu', 'sala-3', true, false);
		expect(sairDaSala(eu)).toBe(true);
		expect(sairDaSala(eu)).toBe(false);
		const lobby = montarLobby([eu]);
		expect(lobby.salas[2].membros).toEqual([]);
		expect(lobby.no_lobby).toEqual([{ id: 'eu', nick: 'Eu' }]);
	});

	it('queda de conexão dentro da sala libera a vaga', () => {
		const todas = cheia();
		const semP3 = todas.filter((x) => x.id !== 'p3'); // conexão p3 caiu
		expect(montarLobby(semP3).salas[0].membros).toHaveLength(5);
		const novo = s('n', 'Novo');
		expect(entrarNaSala(novo, 'sala-1', [...semP3, novo])).toBeNull();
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

describe('compartilhando (AO VIVO com ou sem áudio)', () => {
	it('fora da sala: fora_da_sala e nada muda', () => {
		const eu = s('a', 'Ana');
		expect(definirCompartilhando(eu, true, true)).toBe('fora_da_sala');
		expect(eu.ao_vivo).toBe(false);
	});

	it('na sala: liga AO VIVO com áudio e o lobby mostra o ícone', () => {
		const eu = s('a', 'Ana', 'sala-1');
		expect(definirCompartilhando(eu, true, true)).toBe('mudou');
		expect(montarLobby([eu]).salas[0].membros[0]).toEqual({ id: 'a', nick: 'Ana', ao_vivo: true, audio: true });
	});

	it('repetir o mesmo estado não gera difusão', () => {
		const eu = s('a', 'Ana', 'sala-1', true, false);
		expect(definirCompartilhando(eu, true, false)).toBe('igual');
	});

	it('parar zera o áudio mesmo se vier audio: true', () => {
		const eu = s('a', 'Ana', 'sala-1', true, true);
		expect(definirCompartilhando(eu, false, true)).toBe('mudou');
		expect([eu.ao_vivo, eu.audio]).toEqual([false, false]);
	});

	it('sair ou trocar de sala também tira do AO VIVO', () => {
		const eu = s('a', 'Ana', 'sala-1', true, true);
		entrarNaSala(eu, 'sala-2', [eu]);
		expect([eu.ao_vivo, eu.audio]).toEqual([false, false]);
		definirCompartilhando(eu, true, true);
		sairDaSala(eu);
		expect([eu.ao_vivo, eu.audio]).toEqual([false, false]);
	});
});
