import { describe, expect, it } from 'vitest';
import { lerMensagemCliente, lerMensagemServidor, MENSAGEM_MAX, nickUnico, normalizarNick, SALAS } from '../src/compartilhado/protocolo';

const ler = (o: unknown) => lerMensagemCliente(JSON.stringify(o));

describe('lerMensagemCliente', () => {
	it('aceita hello com e sem código', () => {
		expect(ler({ tipo: 'hello', nick: 'Rato' })).toEqual({ tipo: 'hello', nick: 'Rato' });
		expect(ler({ tipo: 'hello', nick: 'Rato', codigo: 'x' })).toEqual({ tipo: 'hello', nick: 'Rato', codigo: 'x' });
	});

	it('rejeita JSON quebrado, tipos desconhecidos, campos errados e mensagens grandes', () => {
		expect(lerMensagemCliente('{nao é json')).toBeNull();
		expect(lerMensagemCliente(new ArrayBuffer(4))).toBeNull();
		expect(ler(['hello'])).toBeNull();
		expect(ler({ tipo: 'chat', texto: 'oi' })).toBeNull();
		expect(ler({ tipo: 'hello' })).toBeNull();
		expect(ler({ tipo: 'hello', nick: 1 })).toBeNull();
		expect(ler({ tipo: 'assistir', alvo: '' })).toBeNull();
		expect(ler({ tipo: 'sinal', para: 'abc' })).toBeNull();
		expect(lerMensagemCliente(JSON.stringify({ tipo: 'hello', nick: 'x'.repeat(MENSAGEM_MAX) }))).toBeNull();
	});

	it('compartilhando exige ativo e audio; sem transmissão não há áudio', () => {
		expect(ler({ tipo: 'compartilhando', ativo: true })).toBeNull();
		expect(ler({ tipo: 'compartilhando', ativo: true, audio: true })).toEqual({ tipo: 'compartilhando', ativo: true, audio: true });
		expect(ler({ tipo: 'compartilhando', ativo: false, audio: true })).toEqual({ tipo: 'compartilhando', ativo: false, audio: false });
	});

	it('repassa dados de sinal sem alterar', () => {
		const dados = { sdp: { type: 'offer', sdp: 'v=0...' }, extra: [1, 2] };
		expect(ler({ tipo: 'sinal', para: 'id-b', dados })).toEqual({ tipo: 'sinal', para: 'id-b', dados });
	});
});

describe('normalizarNick', () => {
	it('apara espaços e limita a 20 caracteres', () => {
		expect(normalizarNick('  Rato  ')).toBe('Rato');
		expect(normalizarNick('')).toBeNull();
		expect(normalizarNick('   ')).toBeNull();
		expect(normalizarNick('a'.repeat(20))).toBe('a'.repeat(20));
		expect(normalizarNick('a'.repeat(21))).toBeNull();
		expect(normalizarNick('linha\nnova')).toBeNull();
		expect(normalizarNick(42)).toBeNull();
	});

	it('normaliza acentos para NFC (Léo digitado de dois jeitos é o mesmo nick)', () => {
		expect(normalizarNick('Le\u0301o')).toBe('Léo');
	});
});

describe('nickUnico', () => {
	it('mantém nick livre e acrescenta sufixo em repetidos', () => {
		expect(nickUnico('Léo', [])).toBe('Léo');
		expect(nickUnico('Léo', ['Léo'])).toBe('Léo (2)');
		expect(nickUnico('Léo', ['Léo', 'Léo (2)'])).toBe('Léo (3)');
		expect(nickUnico('léo', ['LÉO'])).toBe('léo (2)');
	});

	it('corta o nick para o total caber em 20 caracteres', () => {
		const longo = 'abcdefghijklmnopqrst'; // 20
		const r = nickUnico(longo, [longo]);
		expect(r).toBe('abcdefghijklmnop (2)');
		expect([...r].length).toBeLessThanOrEqual(20);
	});
});

describe('lerMensagemServidor e salas', () => {
	it('reconhece pedido_assistir e fim_assistir', () => {
		expect(lerMensagemServidor(JSON.stringify({ tipo: 'pedido_assistir', de: 'a' }))).toEqual({ tipo: 'pedido_assistir', de: 'a' });
		expect(lerMensagemServidor(JSON.stringify({ tipo: 'fim_assistir', de: 'a' }))).toEqual({ tipo: 'fim_assistir', de: 'a' });
		expect(lerMensagemServidor(JSON.stringify({ tipo: 'outro' }))).toBeNull();
	});

	it('tem exatamente 4 salas fixas', () => {
		expect(SALAS.map((s) => s.nome)).toEqual(['Sala 1', 'Sala 2', 'Sala 3', 'Sala 4']);
	});
});
