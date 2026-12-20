// Regras do servidor para assistir e sinal (etapa 5): só na MESMA sala, alvo AO VIVO,
// e o conteúdo de `sinal` nunca é lido.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerMensagemCliente } from '../src/compartilhado/protocolo';
import { destinoDoSinal, encerrarAssistir, pararAssistir, pedirAssistir, type Sessao } from '../src/servidor/presenca';

const s = (id: string, sala: Sessao['sala'], ao_vivo = false, assistindo: string[] = []): Sessao => ({
	id,
	nick: id.toUpperCase(),
	tentativas: 0,
	sala,
	ao_vivo,
	audio: ao_vivo,
	assistindo,
});

describe('assistir', () => {
	it('mesma sala e alvo AO VIVO: aceita, registra e devolve o alvo', () => {
		const eu = s('b', 'sala-1');
		const alvo = s('a', 'sala-1', true);
		expect(pedirAssistir(eu, 'a', [eu, alvo])).toBe(alvo);
		expect(eu.assistindo).toEqual(['a']);
		// Pedir de novo (tentar de novo) não duplica.
		pedirAssistir(eu, 'a', [eu, alvo]);
		expect(eu.assistindo).toEqual(['a']);
	});

	it('alvo sem compartilhar: alvo_invalido', () => {
		const eu = s('b', 'sala-1');
		expect(pedirAssistir(eu, 'a', [eu, s('a', 'sala-1', false)])).toBe('alvo_invalido');
		expect(eu.assistindo).toEqual([]);
	});

	it('alvo em OUTRA sala (mesmo ao vivo): alvo_invalido', () => {
		const eu = s('b', 'sala-1');
		expect(pedirAssistir(eu, 'a', [eu, s('a', 'sala-2', true)])).toBe('alvo_invalido');
	});

	it('alvo no lobby, inexistente ou eu mesmo: alvo_invalido', () => {
		const eu = s('b', 'sala-1', true);
		expect(pedirAssistir(eu, 'a', [eu, s('a', null, true)])).toBe('alvo_invalido');
		expect(pedirAssistir(eu, 'zzz', [eu])).toBe('alvo_invalido');
		expect(pedirAssistir(eu, 'b', [eu])).toBe('alvo_invalido');
	});

	it('eu fora de sala: fora_da_sala', () => {
		const eu = s('b', null);
		expect(pedirAssistir(eu, 'a', [eu, s('a', 'sala-1', true)])).toBe('fora_da_sala');
	});

	it('não identificado (sem hello) não conta como alvo', () => {
		const eu = s('b', 'sala-1');
		const fantasma: Sessao = { ...s('a', 'sala-1', true), nick: null };
		expect(pedirAssistir(eu, 'a', [eu, fantasma])).toBe('alvo_invalido');
	});

	it('parar_assistir: tira da lista; repetir não faz nada', () => {
		const eu = s('b', 'sala-1', false, ['a']);
		expect(pararAssistir(eu, 'a')).toBe(true);
		expect(pararAssistir(eu, 'a')).toBe(false);
	});
});

describe('sinal', () => {
	it('mesma sala: vale (mesmo sem estar ao vivo)', () => {
		const eu = s('a', 'sala-3');
		const outro = s('b', 'sala-3');
		expect(destinoDoSinal(eu, 'b', [eu, outro])).toBe(outro);
	});

	it('outra sala, lobby, inexistente ou para mim mesmo: alvo_invalido', () => {
		const eu = s('a', 'sala-3');
		expect(destinoDoSinal(eu, 'b', [eu, s('b', 'sala-4')])).toBe('alvo_invalido');
		expect(destinoDoSinal(eu, 'b', [eu, s('b', null)])).toBe('alvo_invalido');
		expect(destinoDoSinal(eu, 'zzz', [eu])).toBe('alvo_invalido');
		expect(destinoDoSinal(eu, 'a', [eu])).toBe('alvo_invalido');
	});

	it('eu fora de sala: fora_da_sala', () => {
		expect(destinoDoSinal(s('a', null), 'b', [s('b', 'sala-1')])).toBe('fora_da_sala');
	});

	it('`dados` passa intacto pela validação (qualquer formato, sem ser interpretado)', () => {
		const dados = { qualquer: ['coisa', 1, { sdp: 'v=0...' }], papel: 'x' };
		const m = lerMensagemCliente(JSON.stringify({ tipo: 'sinal', para: 'b', dados }));
		expect(m).toEqual({ tipo: 'sinal', para: 'b', dados });
	});

	it('o servidor repassa `dados` sem ler: lobby.ts não acessa nenhum campo de msg.dados', () => {
		const codigo = readFileSync(join(import.meta.dirname, '..', 'src', 'servidor', 'lobby.ts'), 'utf8');
		expect(codigo).toContain('dados: msg.dados');
		expect(codigo).not.toMatch(/msg\.dados\s*[.[]/); // nada de msg.dados.sdp, msg.dados['x']...
		expect(codigo).not.toMatch(/\b(sdp|candidat)/i);
	});
});

describe('limpeza ao sair, trocar de sala, parar ou desconectar', () => {
	it('quem eu assistia recebe fim_assistir; quem me assistia é limpo', () => {
		const eu = s('a', 'sala-1', true, ['c']);
		const b = s('b', 'sala-1', false, ['a']);
		const c = s('c', 'sala-1', true, []);
		const r = encerrarAssistir(eu, [b, c]);
		expect(r.parouDeAssistir).toEqual(['c']);
		expect(r.espectadores).toEqual([b]);
		expect(eu.assistindo).toEqual([]);
		expect(b.assistindo).toEqual([]);
	});

	it('só parei de compartilhar: continuo assistindo os outros', () => {
		const eu = s('a', 'sala-1', false, ['c']);
		const b = s('b', 'sala-1', false, ['a']);
		const r = encerrarAssistir(eu, [b, s('c', 'sala-1', true)], false);
		expect(r.parouDeAssistir).toEqual([]);
		expect(eu.assistindo).toEqual(['c']);
		expect(b.assistindo).toEqual([]);
	});
});
