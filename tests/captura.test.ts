// Captura local (etapa 4) com mocks de getDisplayMedia: nada de navegador real aqui.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { avisosDaCaptura, capacidade, Captura, opcoesCaptura, type DispositivosMidia, type OpcoesCaptura } from '../src/cliente/captura';

// ---------- mocks ----------

class FaixaFalsa {
	readonly kind: 'video' | 'audio';
	readonly superficie: string | undefined;
	parada = false;
	private ouvintes: Record<string, (() => void)[]> = {};
	constructor(kind: 'video' | 'audio', superficie?: string) {
		this.kind = kind;
		this.superficie = superficie;
	}
	stop = vi.fn(() => {
		this.parada = true; // como no navegador: stop() NÃO dispara "ended"
	});
	getSettings() {
		return this.kind === 'video' ? { displaySurface: this.superficie } : {};
	}
	addEventListener(tipo: string, fn: () => void) {
		(this.ouvintes[tipo] ??= []).push(fn);
	}
	/** Simula o usuário clicando em "Parar compartilhamento" na barra do navegador. */
	encerrarPeloNavegador() {
		this.parada = true;
		for (const fn of this.ouvintes.ended ?? []) fn();
	}
}

function streamFalso(faixas: FaixaFalsa[]): MediaStream {
	return {
		getTracks: () => faixas,
		getVideoTracks: () => faixas.filter((f) => f.kind === 'video'),
		getAudioTracks: () => faixas.filter((f) => f.kind === 'audio'),
	} as unknown as MediaStream;
}

function erroDom(name: string): Error {
	const e = new Error(name);
	e.name = name;
	return e;
}

/** mediaDevices falso. `audio`: o navegador sabe capturar áudio (como Chrome/Edge/Opera GX). */
function dispositivos(resposta: () => Promise<MediaStream>, audio = true) {
	const getDisplayMedia = vi.fn((_o: OpcoesCaptura) => resposta());
	const getUserMedia = vi.fn(() => {
		throw new Error('getUserMedia é proibido (microfone)');
	});
	const md = {
		getDisplayMedia,
		getUserMedia,
		getSupportedConstraints: () => (audio ? { suppressLocalAudioPlayback: true, width: true } : { width: true }),
	};
	return md as DispositivosMidia & typeof md;
}

// ---------- testes ----------

describe('capacidade (pelo recurso, nunca pelo nome do navegador)', () => {
	it('sem getDisplayMedia (celular Android, contexto inseguro): não compartilha', () => {
		expect(capacidade(undefined)).toEqual({ tela: false, audio: false });
		expect(capacidade({})).toEqual({ tela: false, audio: false });
	});

	it('Chromium (Chrome, Edge, Opera GX): tela e áudio', () => {
		expect(capacidade(dispositivos(async () => streamFalso([])))).toEqual({ tela: true, audio: true });
	});

	it('Firefox/Safari desktop: tela sim, áudio não', () => {
		expect(capacidade(dispositivos(async () => streamFalso([]), false))).toEqual({ tela: true, audio: false });
	});
});

describe('opções de getDisplayMedia', () => {
	it('com áudio: só da transmissão, systemAudio "include", sem silenciar o som local', () => {
		expect(opcoesCaptura(true)).toEqual({
			video: { frameRate: { ideal: 60 } },
			audio: { suppressLocalAudioPlayback: false },
			systemAudio: 'include',
			selfBrowserSurface: 'exclude',
			surfaceSwitching: 'include',
			monitorTypeSurfaces: 'include',
		});
	});

	it('sem áudio: audio false e systemAudio "exclude"', () => {
		const o = opcoesCaptura(false);
		expect(o.audio).toBe(false);
		expect(o.systemAudio).toBe('exclude');
	});
});

describe('Captura', () => {
	it('captura com áudio: devolve as faixas, sem avisos, e nunca chama getUserMedia', async () => {
		const video = new FaixaFalsa('video', 'browser');
		const md = dispositivos(async () => streamFalso([video, new FaixaFalsa('audio')]));
		const c = new Captura(md);
		const r = await c.iniciar(true);
		expect(r.tipo).toBe('ok');
		if (r.tipo !== 'ok') return;
		expect(r.audio).toBe(true);
		expect(r.superficie).toBe('browser');
		expect(r.avisos).toEqual([]);
		expect(c.ativa).toBe(true);
		expect(md.getDisplayMedia).toHaveBeenCalledWith(opcoesCaptura(true));
		expect(md.getUserMedia).not.toHaveBeenCalled();
	});

	it('pediu áudio e não veio: aviso "sem_audio"', async () => {
		const c = new Captura(dispositivos(async () => streamFalso([new FaixaFalsa('video', 'window')])));
		const r = await c.iniciar(true);
		expect(r.tipo === 'ok' && r.audio).toBe(false);
		expect(r.tipo === 'ok' && r.avisos).toEqual(['sem_audio']);
	});

	it('sem pedir áudio: não pede áudio e não avisa', async () => {
		const md = dispositivos(async () => streamFalso([new FaixaFalsa('video', 'window')]));
		const r = await new Captura(md).iniciar(false);
		expect(md.getDisplayMedia).toHaveBeenCalledWith(opcoesCaptura(false));
		expect(r.tipo === 'ok' && r.avisos).toEqual([]);
	});

	it('navegador sem captura de áudio: não pede áudio e avisa que só funciona no Chrome/Edge', async () => {
		const md = dispositivos(async () => streamFalso([new FaixaFalsa('video', 'monitor')]), false);
		const r = await new Captura(md).iniciar(true);
		expect(md.getDisplayMedia).toHaveBeenCalledWith(opcoesCaptura(false));
		expect(r.tipo === 'ok' && r.avisos).toEqual(['audio_sem_suporte']);
	});

	it('tela inteira ("monitor") com áudio: aviso de eco', async () => {
		const c = new Captura(dispositivos(async () => streamFalso([new FaixaFalsa('video', 'monitor'), new FaixaFalsa('audio')])));
		const r = await c.iniciar(true);
		expect(r.tipo === 'ok' && r.avisos).toEqual(['eco']);
	});

	it('tela inteira sem áudio: sem aviso de eco', () => {
		expect(avisosDaCaptura(false, false, 'monitor', { tela: true, audio: true })).toEqual([]);
	});

	it('cancelar o seletor (NotAllowedError): "cancelado", sem erro', async () => {
		const c = new Captura(dispositivos(() => Promise.reject(erroDom('NotAllowedError'))));
		expect(await c.iniciar(true)).toEqual({ tipo: 'cancelado' });
		expect(c.ativa).toBe(false);
	});

	it('outros erros viram códigos com mensagem amigável', async () => {
		const casos: [string, string][] = [
			['InvalidStateError', 'clique_de_novo'],
			['NotReadableError', 'ilegivel'],
			['NotFoundError', 'sem_tela'],
			['AbortError', 'desconhecido'],
		];
		for (const [nome, codigo] of casos) {
			const r = await new Captura(dispositivos(() => Promise.reject(erroDom(nome)))).iniciar(true);
			expect(r).toEqual({ tipo: 'erro', codigo });
		}
	});

	it('sem getDisplayMedia: "sem_suporte" (o resto do app segue)', async () => {
		expect(await new Captura(undefined).iniciar(true)).toEqual({ tipo: 'sem_suporte' });
	});

	it('"ended" (parar pelo navegador): para tudo e avisa uma vez', async () => {
		const video = new FaixaFalsa('video', 'browser');
		const audio = new FaixaFalsa('audio');
		const c = new Captura(dispositivos(async () => streamFalso([video, audio])));
		const terminou = vi.fn();
		c.quandoTerminar(terminou);
		await c.iniciar(true);
		video.encerrarPeloNavegador();
		expect(terminou).toHaveBeenCalledTimes(1);
		expect(c.ativa).toBe(false);
		expect(audio.stop).toHaveBeenCalled();
	});

	it('parar(): encerra as faixas sem disparar o aviso de "ended"', async () => {
		const video = new FaixaFalsa('video', 'browser');
		const c = new Captura(dispositivos(async () => streamFalso([video])));
		const terminou = vi.fn();
		c.quandoTerminar(terminou);
		await c.iniciar(false);
		c.parar();
		c.parar(); // idempotente
		expect(video.stop).toHaveBeenCalledTimes(1);
		expect(terminou).not.toHaveBeenCalled();
		expect(c.ativa).toBe(false);
	});

	it('saiu da sala com o seletor aberto: a captura que chegar depois é descartada', async () => {
		const video = new FaixaFalsa('video', 'browser');
		let entregar!: (s: MediaStream) => void;
		const c = new Captura(dispositivos(() => new Promise((ok) => (entregar = ok))));
		const promessa = c.iniciar(true);
		c.parar(); // saiu da sala / trocou / caiu
		entregar(streamFalso([video]));
		expect(await promessa).toEqual({ tipo: 'abandonado' });
		expect(video.stop).toHaveBeenCalled();
		expect(c.ativa).toBe(false);
	});
});

describe('miniatura local', () => {
	it('fica muda e recebe só a faixa de vídeo (nunca o áudio da própria transmissão)', async () => {
		const original = { document: (globalThis as { document?: unknown }).document, MediaStream: (globalThis as { MediaStream?: unknown }).MediaStream };
		const criado: Record<string, unknown>[] = [];
		(globalThis as { document?: unknown }).document = {
			createElement: (tag: string) => {
				const e: Record<string, unknown> = { tag, attrs: {} as Record<string, string>, setAttribute: (k: string, v: string) => ((e.attrs as Record<string, string>)[k] = v), append() {} };
				criado.push(e);
				return e;
			},
		};
		(globalThis as { MediaStream?: unknown }).MediaStream = class {
			faixas: unknown[];
			constructor(f: unknown[]) {
				this.faixas = f;
			}
		};
		try {
			const { miniaturaLocal } = await import('../src/cliente/ui/telaSala');
			const video = new FaixaFalsa('video', 'browser');
			const el = miniaturaLocal(video as unknown as MediaStreamTrack) as unknown as Record<string, unknown>;
			expect(el.tag).toBe('video');
			expect(el.muted).toBe(true);
			expect(el.volume).toBe(0);
			expect((el.attrs as Record<string, string>).muted).toBe('');
			expect((el.srcObject as { faixas: unknown[] }).faixas).toEqual([video]);
		} finally {
			(globalThis as { document?: unknown }).document = original.document;
			(globalThis as { MediaStream?: unknown }).MediaStream = original.MediaStream;
		}
	});
});

describe('regra do microfone', () => {
	it('nenhum código do cliente chama getUserMedia', () => {
		const listar = (dir: string): string[] =>
			readdirSync(dir).flatMap((n) => {
				const p = join(dir, n);
				return statSync(p).isDirectory() ? listar(p) : p.endsWith('.ts') ? [p] : [];
			});
		const semComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
		const violacoes = listar(join(import.meta.dirname, '..', 'src')).filter((p) => /getUserMedia/.test(semComentarios(readFileSync(p, 'utf8'))));
		expect(violacoes).toEqual([]);
	});
});
