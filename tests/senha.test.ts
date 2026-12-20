// Etapa 6: senha do servidor (código certo, errado, ausente, tentativas) e Origin do WebSocket.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { origemPermitida } from '../src/servidor/origem';
import { compararXor, senhaConfere, TENTATIVAS_MAX, verificarCodigo } from '../src/servidor/senha';

const SENHA = 'rato-de-oculos';
const conexao = () => ({ tentativas: 0 });
const ler = (caminho: string) => readFileSync(new URL(`../${caminho}`, import.meta.url), 'utf8');

describe('senhaConfere (tempo constante)', () => {
	it('aceita a senha igual, inclusive com acento', () => {
		expect(senhaConfere(SENHA, SENHA)).toBe(true);
		expect(senhaConfere('pão-de-queijo', 'pão-de-queijo')).toBe(true);
	});

	it('recusa diferente, prefixo, vazio e maiúsculas', () => {
		expect(senhaConfere('rato-de-oculoz', SENHA)).toBe(false);
		expect(senhaConfere('rato', SENHA)).toBe(false);
		expect(senhaConfere(SENHA + 'x', SENHA)).toBe(false);
		expect(senhaConfere('', SENHA)).toBe(false);
		expect(senhaConfere(SENHA.toUpperCase(), SENHA)).toBe(false);
	});

	it('não sai mais cedo quando os tamanhos diferem: sempre roda a comparação', () => {
		const comparar = vi.fn(compararXor);
		expect(senhaConfere('curta', SENHA, comparar)).toBe(false);
		expect(comparar).toHaveBeenCalledTimes(1);
		expect(senhaConfere(SENHA, SENHA, comparar)).toBe(true);
		expect(comparar).toHaveBeenCalledTimes(2);
	});

	it('compararXor exige tamanhos iguais e compara byte a byte', () => {
		expect(compararXor(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
		expect(compararXor(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
		expect(() => compararXor(new Uint8Array([1]), new Uint8Array([1, 2]))).toThrow(RangeError);
	});

	it('o código do servidor não usa === nem comparação que sai no primeiro byte diferente', () => {
		const fonte = ler('src/servidor/senha.ts');
		expect(fonte).not.toMatch(/digitada\s*===\s*esperada|codigo\s*===\s*senha/);
		expect(fonte).toMatch(/timingSafeEqual/);
	});
});

describe('verificarCodigo (hello)', () => {
	it('sem senha configurada: aberto, para qualquer código', () => {
		expect(verificarCodigo(conexao(), undefined, undefined)).toBe('aberto');
		expect(verificarCodigo(conexao(), 'qualquer', '')).toBe('aberto');
	});

	it('código certo: ok, sem gastar tentativa', () => {
		const c = conexao();
		expect(verificarCodigo(c, SENHA, SENHA)).toBe('ok');
		expect(c.tentativas).toBe(0);
	});

	it('código errado: senha_incorreta e conta a tentativa', () => {
		const c = conexao();
		expect(verificarCodigo(c, 'errado', SENHA)).toBe('senha_incorreta');
		expect(c.tentativas).toBe(1);
	});

	it('código ausente com senha configurada: senha_incorreta', () => {
		const c = conexao();
		expect(verificarCodigo(c, undefined, SENHA)).toBe('senha_incorreta');
		expect(verificarCodigo(c, '', SENHA)).toBe('senha_incorreta');
		expect(c.tentativas).toBe(2);
	});

	it(`${TENTATIVAS_MAX} erros: a última vira tentativas_excedidas, e depois nem o certo passa`, () => {
		const c = conexao();
		for (let i = 1; i < TENTATIVAS_MAX; i++) expect(verificarCodigo(c, `errado-${i}`, SENHA)).toBe('senha_incorreta');
		expect(verificarCodigo(c, 'errado-final', SENHA)).toBe('tentativas_excedidas');
		expect(c.tentativas).toBe(TENTATIVAS_MAX);
		expect(verificarCodigo(c, SENHA, SENHA)).toBe('tentativas_excedidas');
	});

	it('acertar depois de errar (antes do limite) entra normalmente', () => {
		const c = conexao();
		verificarCodigo(c, 'errado', SENHA);
		expect(verificarCodigo(c, SENHA, SENHA)).toBe('ok');
	});
});

describe('hello no Durable Object', () => {
	const lobby = ler('src/servidor/lobby.ts');

	it('confere o código ANTES do nick e fecha a conexão nas tentativas excedidas', () => {
		const inicioHello = lobby.indexOf("case 'hello'");
		const codigo = lobby.indexOf('verificarCodigo(', inicioHello);
		const nick = lobby.indexOf('escolherNick(', inicioHello);
		expect(codigo).toBeGreaterThan(inicioHello);
		expect(codigo).toBeLessThan(nick);
		expect(lobby).toMatch(/tentativas_excedidas'\)\s*ws\.close\(/);
	});

	it('nunca registra nem envia a senha', () => {
		expect(lobby).not.toMatch(/console\.\w+\([^)]*env\.SENHA_SERVIDOR/);
		expect(lobby).not.toMatch(/enviar\([^)]*SENHA_SERVIDOR/);
	});

	it('sem timers nem alarms no servidor (impediriam a hibernação)', () => {
		for (const arq of ['src/servidor/lobby.ts', 'src/servidor/senha.ts', 'src/servidor/index.ts']) {
			expect(ler(arq)).not.toMatch(/setTimeout|setInterval|setAlarm/);
		}
	});

	it('a senha é obrigatória no deploy (secrets.required) e não está no wrangler.jsonc', () => {
		const cfg = ler('wrangler.jsonc');
		expect(cfg).toMatch(/"secrets"\s*:\s*\{\s*"required"\s*:\s*\[\s*"SENHA_SERVIDOR"\s*\]/);
		expect(cfg).not.toMatch(/"vars"\s*:/);
	});
});

describe('Origin do WebSocket', () => {
	const pedido = (url: string, origem?: string) =>
		new Request(url, { headers: origem === undefined ? {} : { Origin: origem } });

	it('aceita o próprio site (produção e dev)', () => {
		expect(origemPermitida(pedido('https://pragas-telas.exemplo.workers.dev/ws', 'https://pragas-telas.exemplo.workers.dev'))).toBe(true);
		expect(origemPermitida(pedido('http://localhost:8787/ws', 'http://localhost:8787'))).toBe(true);
	});

	it('recusa outro site, outro esquema, outra porta, "null" e Origin ausente', () => {
		const url = 'https://pragas-telas.exemplo.workers.dev/ws';
		expect(origemPermitida(pedido(url, 'https://site-malicioso.com'))).toBe(false);
		expect(origemPermitida(pedido(url, 'http://pragas-telas.exemplo.workers.dev'))).toBe(false);
		expect(origemPermitida(pedido(url, 'https://pragas-telas.exemplo.workers.dev:8443'))).toBe(false);
		expect(origemPermitida(pedido(url, 'https://pragas-telas.exemplo.workers.dev.site-malicioso.com'))).toBe(false);
		expect(origemPermitida(pedido(url, 'null'))).toBe(false);
		expect(origemPermitida(pedido(url))).toBe(false);
	});

	it('o Worker checa a Origin antes de acordar o Durable Object', () => {
		const index = ler('src/servidor/index.ts');
		const checa = index.indexOf('origemPermitida(request)');
		expect(checa).toBeGreaterThan(-1);
		expect(checa).toBeLessThan(index.indexOf('getByName('));
		expect(index).toMatch(/status:\s*403/);
	});
});
