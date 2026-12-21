// Protocolo do auxiliar nativo (auxiliar/, C#), testado contra o .exe de verdade.
// Compila com `dotnet build` se o SDK existir; sem SDK, os testes são pulados (com aviso).
// Usa --tom (tom de teste) e portas de teste: não depende do som do PC nem da porta padrão.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const RAIZ = join(import.meta.dirname, '..');
const EXE = join(RAIZ, 'auxiliar', 'bin', 'Release', 'net8.0', 'pragas-auxiliar.exe');
const PRODUCAO = 'https://pragas-telas.pragas-telas.workers.dev';
const DEV = 'http://localhost:8787';
const TOKEN = 'TESTE7';
const temDotnet = process.platform === 'win32' && spawnSync('dotnet', ['--version'], { encoding: 'utf8' }).status === 0;
if (!temDotnet) console.warn('[auxiliar] sem .NET SDK no Windows: testes do protocolo do auxiliar PULADOS');

const P_NORMAL = 47981;
const P_DEV = 47982;
const P_FORCA = 47983;
const processos: ChildProcess[] = [];

function subir(porta: number, ...extras: string[]): Promise<void> {
	return new Promise((resolver, rejeitar) => {
		const p = spawn(EXE, ['servir', '--porta', String(porta), '--token', TOKEN, '--tom', ...extras]);
		processos.push(p);
		let saida = '';
		p.stdout.setEncoding('utf8').on('data', (d: string) => {
			saida += d;
			if (saida.includes('Ouvindo em')) resolver();
		});
		p.on('exit', (c) => rejeitar(new Error(`auxiliar saiu (${c}): ${saida}`)));
		setTimeout(() => rejeitar(new Error(`auxiliar não subiu: ${saida}`)), 15000);
	});
}

/** Handshake por TCP cru, para ver o status HTTP exato. Devolve a 1ª linha da resposta. */
function handshake(porta: number, cabecalhos: Record<string, string | string[]>, caminho = '/audio', host = `127.0.0.1:${porta}`): Promise<string> {
	return new Promise((resolver, rejeitar) => {
		const s = connect(porta, '127.0.0.1');
		const linhas = [`GET ${caminho} HTTP/1.1`, `Host: ${host}`, 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='];
		for (const [k, v] of Object.entries(cabecalhos)) for (const x of [v].flat()) linhas.push(`${k}: ${x}`);
		s.on('connect', () => s.write(linhas.join('\r\n') + '\r\n\r\n'));
		let r = '';
		s.setEncoding('utf8').on('data', (d: string) => {
			r += d;
			if (r.includes('\r\n')) {
				resolver(r.split('\r\n')[0]!);
				s.destroy();
			}
		});
		s.on('error', rejeitar);
		s.on('close', () => resolver(r.split('\r\n')[0] ?? ''));
	});
}

type Resultado = { textos: { tipo: string; codigo?: string; fonte?: string }[]; binarios: ArrayBuffer[]; fechou: number | null };

/** Conecta como o site, manda o "ola" e coleta por `ms`. */
function sessao(porta: number, ola: object, ms = 600, origem = PRODUCAO): Promise<Resultado> & { ws?: WebSocket } {
	const r: Resultado = { textos: [], binarios: [], fechou: null };
	const ws = new (WebSocket as unknown as new (u: string, o: object) => WebSocket)(`ws://127.0.0.1:${porta}/audio`, { headers: { Origin: origem } });
	ws.binaryType = 'arraybuffer';
	ws.onopen = () => ws.send(JSON.stringify(ola));
	ws.onmessage = (e) => (typeof e.data === 'string' ? r.textos.push(JSON.parse(e.data)) : r.binarios.push(e.data as ArrayBuffer));
	ws.onclose = (e) => (r.fechou = e.code);
	const p = new Promise<Resultado>((ok) => setTimeout(() => ok(r), ms)) as Promise<Resultado> & { ws?: WebSocket };
	p.ws = ws;
	return p;
}

describe.skipIf(!temDotnet)('auxiliar: servidor local', () => {
	beforeAll(async () => {
		const b = spawnSync('dotnet', ['build', join(RAIZ, 'auxiliar'), '-c', 'Release', '--nologo', '-v', 'q'], { encoding: 'utf8' });
		if (b.status !== 0 || !existsSync(EXE)) throw new Error(`dotnet build falhou:\n${b.stdout}\n${b.stderr}`);
		await Promise.all([subir(P_NORMAL), subir(P_DEV, '--dev'), subir(P_FORCA)]);
	}, 120_000);
	afterAll(() => {
		for (const p of processos) p.kill();
	});

	describe('handshake (Host e Origin)', () => {
		it('aceita o Origin do site em produção', async () => {
			expect(await handshake(P_NORMAL, { Origin: PRODUCAO })).toBe('HTTP/1.1 101 Switching Protocols');
		});
		it('recusa sem Origin (cliente fora do navegador)', async () => {
			expect(await handshake(P_NORMAL, {})).toBe('HTTP/1.1 403 Forbidden');
		});
		it('recusa Origin de outro site', async () => {
			expect(await handshake(P_NORMAL, { Origin: 'https://site-malicioso.com' })).toBe('HTTP/1.1 403 Forbidden');
		});
		it('recusa parecidos: http://, subdomínio, barra no fim, maiúsculas', async () => {
			for (const o of ['http://pragas-telas.pragas-telas.workers.dev', 'https://x.pragas-telas.pragas-telas.workers.dev', `${PRODUCAO}/`, PRODUCAO.toUpperCase(), 'null'])
				expect(await handshake(P_NORMAL, { Origin: o }), o).toBe('HTTP/1.1 403 Forbidden');
		});
		it('recusa dois Origin no mesmo pedido', async () => {
			expect(await handshake(P_NORMAL, { Origin: ['https://site-malicioso.com', PRODUCAO] })).toBe('HTTP/1.1 403 Forbidden');
		});
		it('localhost:8787 só com --dev', async () => {
			expect(await handshake(P_NORMAL, { Origin: DEV })).toBe('HTTP/1.1 403 Forbidden');
			expect(await handshake(P_DEV, { Origin: DEV })).toBe('HTTP/1.1 101 Switching Protocols');
			expect(await handshake(P_DEV, { Origin: 'http://localhost:9999' })).toBe('HTTP/1.1 403 Forbidden');
		});
		it('recusa Host que não é local (DNS rebinding)', async () => {
			expect(await handshake(P_NORMAL, { Origin: PRODUCAO }, '/audio', `malicioso.com:${P_NORMAL}`)).toBe('HTTP/1.1 403 Forbidden');
		});
		it('recusa outro caminho', async () => {
			expect(await handshake(P_NORMAL, { Origin: PRODUCAO }, '/audio?x=1')).toBe('HTTP/1.1 403 Forbidden');
		});
		it('escuta só em 127.0.0.1: pelo IP da rede, a conexão é recusada', async () => {
			const ip = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
			if (!ip) return; // sem rede: nada a provar
			const erro = await new Promise<string>((ok) => {
				const s = connect(P_NORMAL, ip);
				s.on('connect', () => {
					s.destroy();
					ok('conectou');
				});
				s.on('error', (e: NodeJS.ErrnoException) => ok(e.code ?? 'erro'));
			});
			expect(erro).toBe('ECONNREFUSED');
		});
	});

	describe('código da sessão (token)', () => {
		it('token errado: erro token_incorreto, fecha com 4001 e não manda áudio', async () => {
			const r = await sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: 'ERRADO' });
			expect(r.textos).toEqual([{ tipo: 'erro', codigo: 'token_incorreto' }]);
			expect(r.fechou).toBe(4001);
			expect(r.binarios).toHaveLength(0);
		});
		it('sem token ou mensagem que não é "ola": mensagem_invalida (4000), sem áudio', async () => {
			for (const ola of [{ tipo: 'ola', versao: 1 }, { tipo: 'outra', versao: 1, token: TOKEN }]) {
				const r = await sessao(P_NORMAL, ola, 400);
				expect(r.textos[0]?.codigo).toBe('mensagem_invalida');
				expect(r.fechou).toBe(4000);
				expect(r.binarios).toHaveLength(0);
			}
		});
		it('versão diferente: versao_incompativel (4003)', async () => {
			const r = await sessao(P_NORMAL, { tipo: 'ola', versao: 2, token: TOKEN }, 400);
			expect(r.textos[0]?.codigo).toBe('versao_incompativel');
			expect(r.fechou).toBe(4003);
		});
		it('token certo: pronto, estado e PCM 48 kHz estéreo de 16 bits', async () => {
			const p = sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN }, 700);
			const r = await p;
			p.ws?.close();
			expect(r.textos[0]).toEqual({ tipo: 'pronto', versao: 1, taxa: 48000, canais: 2, formato: 's16le' });
			expect(r.textos.some((m) => m.tipo === 'estado' && m.fonte === 'tom')).toBe(true);
			const bytes = r.binarios.reduce((n, b) => n + b.byteLength, 0);
			expect(r.binarios.every((b) => b.byteLength % 4 === 0)).toBe(true);
			// ~700 ms a 192.000 bytes/s, com folga para o início
			expect(bytes).toBeGreaterThan(48_000);
			expect(new Int16Array(r.binarios[0]!).some((a) => a !== 0)).toBe(true);
		});
		it('uma conexão autorizada nova substitui a anterior (4002)', async () => {
			const primeira = sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN }, 900);
			await new Promise((r) => setTimeout(r, 300));
			const segunda = sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN }, 400);
			const [r1, r2] = await Promise.all([primeira, segunda]);
			segunda.ws?.close();
			expect(r1.fechou).toBe(4002);
			expect(r2.textos[0]?.tipo).toBe('pronto');
		});
		it('"substituir": false não derruba quem está usando: ocupado (4005)', async () => {
			const primeira = sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN }, 1200);
			await new Promise((r) => setTimeout(r, 300));
			const segunda = await sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN, substituir: false }, 400);
			const r1 = await primeira;
			primeira.ws?.close();
			expect(segunda.textos).toEqual([{ tipo: 'erro', codigo: 'ocupado' }]);
			expect(segunda.fechou).toBe(4005);
			expect(segunda.binarios).toHaveLength(0);
			expect(r1.fechou).toBeNull(); // a primeira seguiu recebendo áudio
			// ~1,2 s de áudio (192.000 bytes/s), com folga para o início
			expect(r1.binarios.reduce((n, b) => n + b.byteLength, 0)).toBeGreaterThan(150_000);
		});
		it('"substituir": false sem ninguém usando: conecta normalmente', async () => {
			await new Promise((r) => setTimeout(r, 300)); // a sessão anterior termina de fechar
			const p = sessao(P_NORMAL, { tipo: 'ola', versao: 1, token: TOKEN, substituir: false }, 400);
			const r = await p;
			p.ws?.close();
			expect(r.textos[0]?.tipo).toBe('pronto');
		});
		it('5 tentativas erradas trocam o código: o antigo deixa de valer', async () => {
			for (let i = 0; i < 5; i++) expect((await sessao(P_FORCA, { tipo: 'ola', versao: 1, token: `CHUTE${i + 2}` }, 300)).fechou).toBe(4001);
			const r = await sessao(P_FORCA, { tipo: 'ola', versao: 1, token: TOKEN }, 300);
			expect(r.textos).toEqual([{ tipo: 'erro', codigo: 'token_incorreto' }]);
			expect(r.binarios).toHaveLength(0);
		});
	});
});
