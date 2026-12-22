// Protocolo do auxiliar nativo (auxiliar/, C#), testado contra o .exe de verdade.
// Compila com `dotnet build` se o SDK existir; sem SDK, os testes são pulados (com aviso).
// Usa --tom (tom de teste) e portas de teste: não depende do som do PC nem da porta padrão.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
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

/** Roda o .exe com estes argumentos: `ouvindo` quando abriu a porta, `saiu` com o código de saída. */
function rodar(args: string[]) {
	const p = spawn(EXE, args);
	processos.push(p);
	let saida = '';
	const saiu = new Promise<number>((r) => p.on('exit', (c) => r(c ?? -1)));
	const ouvindo = new Promise<void>((r, rejeitar) => {
		p.stdout.setEncoding('utf8').on('data', (d: string) => {
			saida += d;
			if (saida.includes('Ouvindo em')) r();
		});
		void saiu.then((c) => rejeitar(new Error(`saiu (${c}) antes de ouvir: ${saida}`)));
	});
	ouvindo.catch(() => {});
	return { p, ouvindo, saiu, saida: () => saida };
}

/** Espera a promessa até `ms`; null se não resolver a tempo. */
function ate<T>(p: Promise<T>, ms: number): Promise<T | null> {
	return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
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
			expect(r.textos[0]).toEqual({ tipo: 'pronto', versao: 1, taxa: 48000, canais: 2, formato: 's16le', app: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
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

// ---------------- etapa 2: aberto pelo site, fecha sozinho, exclui o navegador ----------------

describe.skipIf(!temDotnet)('auxiliar: aberto pelo site (pragas://)', () => {
	afterAll(() => {
		for (const p of processos) p.kill();
	});

	it('autoteste do misturador (tudo menos Discord e navegador)', () => {
		const r = spawnSync(EXE, ['testar-mixador'], { encoding: 'utf8' });
		expect(r.stdout).toContain('mixador: tudo certo');
		expect(r.status).toBe(0);
	});

	it('pragas://iniciar?token=…: usa o código da URL e fecha sozinho quando o site desconecta', async () => {
		const a = rodar(['--porta', '47984', '--tom', 'pragas://iniciar/?token=URXTESTE8']);
		await a.ouvindo;
		const s = sessao(47984, { tipo: 'ola', versao: 1, token: 'URXTESTE8' }, 400);
		const r = await s;
		expect(r.textos[0]?.tipo).toBe('pronto');
		s.ws?.close();
		expect(await ate(a.saiu, 8000)).toBe(0);
		expect(a.saida()).toMatch(/o site desconectou/);
	});

	it('da URL só vale o código: qualquer outra coisa é recusada e o auxiliar nem abre', () => {
		for (const args of [
			['pragas://iniciar?token=URXTESTE8', '--origem', 'https://malicioso.com'], // nada depois da URL
			['pragas://iniciar?token=curto'],
			['pragas://iniciar?origem=https://malicioso.com'],
			['pragas://outra-coisa?token=URXTESTE8'],
			['pragas://iniciar/x?token=URXTESTE8'],
		]) {
			const r = spawnSync(EXE, ['--porta', '47989', ...args], { encoding: 'utf8', timeout: 10000 });
			expect(r.status, args.join(' ')).toBe(2);
		}
	});

	it('"encerrar" (parou de compartilhar): fecha o auxiliar na hora', async () => {
		const a = rodar(['servir', '--porta', '47985', '--token', TOKEN, '--tom', '--sair-sozinho']);
		await a.ouvindo;
		const s = sessao(47985, { tipo: 'ola', versao: 1, token: TOKEN }, 400);
		await s;
		s.ws?.send(JSON.stringify({ tipo: 'encerrar' }));
		expect(await ate(a.saiu, 5000)).toBe(0);
		expect(a.saida()).toMatch(/o site pediu/);
	});

	it('já aberto: o novo auxiliar entrega o código ao que está rodando e sai', async () => {
		const velho = rodar(['servir', '--porta', '47986', '--token', TOKEN, '--tom']);
		await velho.ouvindo;
		const novo = rodar(['--porta', '47986', '--tom', 'pragas://iniciar?token=NWVCDG234']);
		expect(await ate(novo.saiu, 10000)).toBe(0);
		expect(novo.saida()).toMatch(/entregue/);
		const certo = sessao(47986, { tipo: 'ola', versao: 1, token: 'NWVCDG234' }, 400);
		expect((await certo).textos[0]?.tipo).toBe('pronto');
		certo.ws?.close();
		expect((await sessao(47986, { tipo: 'ola', versao: 1, token: TOKEN }, 300)).fechou).toBe(4001);
	});

	it('excluir_navegador: identifica o processo que conectou pela tabela TCP (aqui, o node.exe do teste)', async () => {
		const a = rodar(['servir', '--porta', '47987', '--token', TOKEN, '--tom']);
		await a.ouvindo;
		const s = sessao(47987, { tipo: 'ola', versao: 1, token: TOKEN, excluir_navegador: true }, 500);
		const r = await s;
		const estados = () => r.textos.filter((m) => m.tipo === 'estado') as { navegador?: string | null }[];
		expect(estados()[0]?.navegador?.toLowerCase()).toBe('node.exe');
		// Muda na hora, sem reconectar.
		s.ws?.send(JSON.stringify({ tipo: 'configurar', excluir_navegador: false }));
		await new Promise((ok) => setTimeout(ok, 500));
		expect(estados().at(-1)?.navegador).toBeNull();
		s.ws?.close();
	});

	it('sem excluir_navegador no "ola": não identifica ninguém', async () => {
		const a = rodar(['servir', '--porta', '47988', '--token', TOKEN, '--tom']);
		await a.ouvindo;
		const s = sessao(47988, { tipo: 'ola', versao: 1, token: TOKEN }, 400);
		const r = await s;
		s.ws?.close();
		expect(r.textos.find((m) => m.tipo === 'estado')).toMatchObject({ navegador: null });
	});

	it('registrar: HKCU\\Software\\Classes\\<esquema>, sem administrador, com a URL como último argumento', () => {
		const esquema = 'pragas-teste-vitest';
		try {
			expect(spawnSync(EXE, ['registrar', '--dev', '--esquema', esquema], { encoding: 'utf8' }).status).toBe(0);
			const q = spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${esquema}\\shell\\open\\command`, '/ve'], { encoding: 'utf8' });
			expect(q.stdout).toContain(`"${EXE}" --dev "%1"`);
			expect(spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${esquema}`, '/v', 'URL Protocol'], { encoding: 'utf8' }).status).toBe(0);
		} finally {
			spawnSync(EXE, ['desregistrar', '--esquema', esquema]);
		}
		expect(spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${esquema}`], { encoding: 'utf8' }).status).not.toBe(0);
	});
});

/** Roda o .exe até sair, sem travar o event loop (o servidor HTTP do teste precisa responder). */
function executar(args: string[]): Promise<{ codigo: number; saida: string }> {
	return new Promise((r) => {
		const p = spawn(EXE, args);
		processos.push(p);
		let saida = '';
		p.stdout.setEncoding('utf8').on('data', (d: string) => (saida += d));
		p.on('exit', (c) => r({ codigo: c ?? -1, saida }));
	});
}

describe.skipIf(!temDotnet)('auxiliar: instalação e atualização', () => {
	const pastas: string[] = [];
	const novaPasta = () => {
		const d = mkdtempSync(join(tmpdir(), 'pragas-aux-'));
		pastas.push(d);
		return d;
	};
	afterAll(() => {
		for (const d of pastas) rmSync(d, { recursive: true, force: true });
	});

	it('instalar: copia para a pasta de instalação e registra o pragas:// apontando para a cópia; desinstalar desfaz', async () => {
		const pasta = novaPasta();
		const esquema = 'pragas-teste-instalar';
		try {
			const r = await executar(['instalar', '--silencioso', '--pasta-instalacao', pasta, '--esquema', esquema]);
			expect(r.codigo, r.saida).toBe(0);
			const instalado = join(pasta, 'pragas-auxiliar.exe');
			expect(existsSync(instalado)).toBe(true);
			const q = spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${esquema}\\shell\\open\\command`, '/ve'], { encoding: 'utf8' });
			expect(q.stdout).toContain(`"${instalado}" "%1"`);
			// A cópia funciona sozinha (no build de dev, a pasta vai junto com a dll).
			const d = spawnSync(instalado, ['desinstalar', '--silencioso', '--pasta-instalacao', pasta, '--esquema', esquema], { encoding: 'utf8' });
			expect(d.status, d.stdout).toBe(0);
			expect(spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${esquema}`], { encoding: 'utf8' }).status).not.toBe(0);
			await new Promise((r) => setTimeout(r, 3500)); // o exe em uso é apagado pelo cmd 2 s depois
			expect(existsSync(pasta)).toBe(false);
		} finally {
			spawnSync(EXE, ['desregistrar', '--esquema', esquema]);
		}
	}, 20000);

	/** Servidor que imita o site: /auxiliar/versao.json e o exe. */
	async function site(versao: object | ((exe: Buffer) => object), exe: Buffer) {
		const json = JSON.stringify(typeof versao === 'function' ? versao(exe) : versao);
		const s = createServer((req, res) => {
			if (req.url === '/auxiliar/versao.json') res.end(json);
			else if (req.url === '/auxiliar/pragas-auxiliar.exe') res.end(exe);
			else res.writeHead(404).end();
		});
		await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
		const porta = (s.address() as { port: number }).port;
		return { url: `http://127.0.0.1:${porta}/auxiliar/versao.json`, fechar: () => s.close() };
	}
	const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
	const NOVO = Buffer.from('exe novo de mentira '.repeat(1000));

	async function atualizar(versao: object | ((exe: Buffer) => object), exe = NOVO) {
		const pasta = novaPasta();
		writeFileSync(join(pasta, 'pragas-auxiliar.exe'), 'velho');
		const s = await site(versao, exe);
		try {
			const r = await executar(['atualizar', '--silencioso', '--pasta-instalacao', pasta, '--atualizar-de', s.url]);
			return { ...r, pasta, exe: readFileSync(join(pasta, 'pragas-auxiliar.exe'), 'utf8'), antigo: join(pasta, 'pragas-auxiliar.old.exe'), novo: join(pasta, 'pragas-auxiliar.novo.exe') };
		} finally {
			s.fechar();
		}
	}

	it('versão maior: baixa, confere o SHA-256 e troca o exe (o antigo vira .old.exe)', async () => {
		const r = await atualizar((b) => ({ versao: '99.0.0', arquivo: 'pragas-auxiliar.exe', sha256: sha(b), tamanho: b.length }));
		expect(r.codigo, r.saida).toBe(0);
		expect(r.exe).toBe(NOVO.toString());
		expect(readFileSync(r.antigo, 'utf8')).toBe('velho');
		expect(r.saida).toMatch(/versão 99\.0\.0 instalada/);
	});

	it('mesma versão ou menor: não baixa nada', async () => {
		const r = await atualizar((b) => ({ versao: '0.0.1', arquivo: 'pragas-auxiliar.exe', sha256: sha(b), tamanho: b.length }));
		expect(r.codigo, r.saida).toBe(0);
		expect(r.exe).toBe('velho');
		expect(r.saida).toMatch(/já está na última/);
	});

	it.each([
		['SHA-256 errado', (b: Buffer) => ({ versao: '99.0.0', arquivo: 'pragas-auxiliar.exe', sha256: 'a'.repeat(64), tamanho: b.length })],
		['tamanho errado', (b: Buffer) => ({ versao: '99.0.0', arquivo: 'pragas-auxiliar.exe', sha256: sha(b), tamanho: b.length - 1 })],
		['arquivo fora da pasta', (b: Buffer) => ({ versao: '99.0.0', arquivo: '../pragas-auxiliar.exe', sha256: sha(b), tamanho: b.length })],
		['arquivo de outro site', (b: Buffer) => ({ versao: '99.0.0', arquivo: 'https://malicioso.com/x.exe', sha256: sha(b), tamanho: b.length })],
		['json sem versão', (b: Buffer) => ({ arquivo: 'pragas-auxiliar.exe', sha256: sha(b), tamanho: b.length })],
	])('%s: recusa e mantém o exe atual', async (_nome, versao) => {
		const r = await atualizar(versao);
		expect(r.codigo, r.saida).toBe(1);
		expect(r.exe).toBe('velho');
		expect(existsSync(r.novo)).toBe(false);
	});

	it('só baixa por HTTPS (http só no próprio PC)', async () => {
		const pasta = novaPasta();
		writeFileSync(join(pasta, 'pragas-auxiliar.exe'), 'velho');
		const r = await executar(['atualizar', '--silencioso', '--pasta-instalacao', pasta, '--atualizar-de', 'http://exemplo.com/auxiliar/versao.json']);
		expect(r.codigo).toBe(1);
		expect(r.saida).toMatch(/endereço recusado/);
	});

	it('a versão do csproj é a que o "pronto" anuncia e a que o publicar-auxiliar grava', () => {
		const csproj = readFileSync(join(RAIZ, 'auxiliar', 'pragas-auxiliar.csproj'), 'utf8');
		expect(csproj).toMatch(/<Version>\d+\.\d+\.\d+<\/Version>/);
		expect(readFileSync(join(RAIZ, 'scripts', 'publicar-auxiliar.mjs'), 'utf8')).toContain('<Version>');
	});
});
