import { describe, expect, it } from 'vitest';
import { nomeDaSala, rotaDaSala, salaDaRota } from '../src/cliente/rotas';

describe('rotas por hash', () => {
	it('lê o link direto da sala', () => {
		expect(salaDaRota('#/sala/2')).toBe('sala-2');
		expect(salaDaRota('#/sala/4/')).toBe('sala-4');
		expect(salaDaRota('#/sala/02')).toBe('sala-2');
	});

	it('lobby e hashes inválidos viram null', () => {
		expect(salaDaRota('')).toBeNull();
		expect(salaDaRota('#/')).toBeNull();
		expect(salaDaRota('#/sala/5')).toBeNull();
		expect(salaDaRota('#/sala/0')).toBeNull();
		expect(salaDaRota('#/sala/abc')).toBeNull();
		expect(salaDaRota('#/sala/2<script>')).toBeNull();
	});

	it('gera o hash da sala e do lobby (ida e volta)', () => {
		expect(rotaDaSala('sala-3')).toBe('#/sala/3');
		expect(rotaDaSala(null)).toBe('#/');
		expect(salaDaRota(rotaDaSala('sala-1'))).toBe('sala-1');
		expect(nomeDaSala('sala-2')).toBe('Sala 2');
	});
});
