import { describe, expect, it } from 'vitest';
import { montarLobby, novaSessao, type Sessao } from '../src/servidor/presenca';

describe('montarLobby', () => {
	it('sempre devolve as 4 salas vazias quando ninguém entrou', () => {
		const lobby = montarLobby([novaSessao('a')]);
		expect(lobby.tipo).toBe('lobby');
		expect(lobby.salas.map((s) => s.id)).toEqual(['sala-1', 'sala-2', 'sala-3', 'sala-4']);
		expect(lobby.salas.every((s) => s.membros.length === 0)).toBe(true);
	});

	it('lista só identificados e expõe ao_vivo e audio', () => {
		const sessoes: Sessao[] = [
			{ id: 'a', nick: 'Ana', sala: 'sala-2', ao_vivo: true, audio: true },
			{ id: 'b', nick: null, sala: 'sala-2', ao_vivo: false, audio: false },
			{ id: 'c', nick: 'Caio', sala: 'sala-2', ao_vivo: false, audio: true },
		];
		const sala2 = montarLobby(sessoes).salas[1];
		expect(sala2.membros).toEqual([
			{ id: 'a', nick: 'Ana', ao_vivo: true, audio: true },
			{ id: 'c', nick: 'Caio', ao_vivo: false, audio: false },
		]);
	});
});
