import { describe, expect, it } from 'vitest';
import { lerMensagemCliente, lerMensagemServidor, MENSAGEM_MAX, normalizarNick, SALAS } from '../src/compartilhado/protocolo';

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
	it('apara espaços e limita tamanho', () => {
		expect(normalizarNick('  Rato  ')).toBe('Rato');
		expect(normalizarNick('')).toBeNull();
		expect(normalizarNick('   ')).toBeNull();
		expect(normalizarNick('a'.repeat(24))).toBe('a'.repeat(24));
		expect(normalizarNick('a'.repeat(25))).toBeNull();
		expect(normalizarNick('linha\nnova')).toBeNull();
		expect(normalizarNick(42)).toBeNull();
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
