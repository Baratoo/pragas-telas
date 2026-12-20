// Etapa 7: qualidade (contentHint + limites por espectador), grade, eco, HTTPS e wrangler.jsonc.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { MensagemCliente } from '../src/compartilhado/protocolo';
import { TransporteP2P, type ConexaoPar } from '../src/cliente/rtc/p2p';
import { aplicarNoEmissor, fatorReducao, PERFIS, type EmissorRtp } from '../src/cliente/rtc/qualidade';
import { urlHttps } from '../src/cliente/rotas';
import { inicioDoSom, membrosNaGrade } from '../src/cliente/ui/telaSala';
import { TEXTO_CAPTURA, TEXTO_SALA } from '../src/cliente/ui/textos';

const ler = (c: string) => readFileSync(new URL(`../${c}`, import.meta.url), 'utf8');

function emissor(kind: 'video' | 'audio', encodings: RTCRtpEncodingParameters[] = [{}]) {
	let transacao = 0;
	const aplicados: RTCRtpSendParameters[] = [];
	const e: EmissorRtp & { aplicados: RTCRtpSendParameters[] } = {
		track: { kind },
		aplicados,
		getParameters: () => ({ transactionId: String(++transacao), encodings: structuredClone(encodings) }) as unknown as RTCRtpSendParameters,
		setParameters: async (p) => {
			if (p.transactionId !== String(transacao)) throw Object.assign(new Error('velho'), { name: 'InvalidModificationError' });
			aplicados.push(structuredClone(p));
		},
	};
	return e;
}

describe('perfis de qualidade', () => {
	it('"texto" = detail, nitidez; "jogo" = motion, fluidez', () => {
		expect(PERFIS.texto.contentHint).toBe('detail');
		expect(PERFIS.jogo.contentHint).toBe('motion');
		expect(PERFIS.texto.alturaMax).toBeGreaterThan(PERFIS.jogo.alturaMax);
		expect(PERFIS.jogo.maxFramerate).toBeGreaterThan(PERFIS.texto.maxFramerate);
		expect(PERFIS.texto.degradationPreference).toBe('maintain-resolution');
		expect(PERFIS.jogo.degradationPreference).toBe('maintain-framerate');
	});

	it('limites sensatos por espectador: até 5 cópias cabem em ~12 Mbps de upload', () => {
		for (const p of Object.values(PERFIS)) {
			expect(p.maxBitrate * 5).toBeLessThanOrEqual(12_500_000);
			expect(p.maxFramerate).toBeLessThanOrEqual(30);
			expect(p.alturaMax).toBeLessThanOrEqual(1080);
		}
	});

	it('fatorReducao: nunca menor que 1; reduz telas maiores que o limite', () => {
		expect(fatorReducao(undefined, 720)).toBe(1);
		expect(fatorReducao(480, 720)).toBe(1);
		expect(fatorReducao(1080, 720)).toBe(1.5);
		expect(fatorReducao(1440, 720)).toBe(2);
		expect(fatorReducao(2160, 1080)).toBe(2);
	});

	it('aplicarNoEmissor: getParameters → altera → setParameters (mesma transação), só no vídeo', async () => {
		const v = emissor('video');
		expect(await aplicarNoEmissor(v, PERFIS.jogo, 1440)).toBe(true);
		const p = v.aplicados[0] as RTCRtpSendParameters & { degradationPreference?: string };
		expect(p.encodings[0]).toMatchObject({ maxBitrate: 2_500_000, maxFramerate: 30, scaleResolutionDownBy: 2 });
		expect(p.degradationPreference).toBe('maintain-framerate');

		const a = emissor('audio');
		expect(await aplicarNoEmissor(a, PERFIS.jogo, 1440)).toBe(false);
		expect(a.aplicados).toHaveLength(0);
	});

	it('encodings vazios (antes de negociar): cria um; erro do navegador é engolido', async () => {
		const v = emissor('video', []);
		await aplicarNoEmissor(v, PERFIS.texto, 1080);
		expect(v.aplicados[0].encodings).toHaveLength(1);
		const quebrado: EmissorRtp = { track: { kind: 'video' }, getParameters: () => { throw new Error('InvalidStateError'); }, setParameters: vi.fn() };
		expect(await aplicarNoEmissor(quebrado, PERFIS.texto, 1080)).toBe(false);
	});
});

describe('transporte aplica a qualidade', () => {
	function pcFalsa(): ConexaoPar & { emissores: ReturnType<typeof emissor>[] } {
		const emissores: ReturnType<typeof emissor>[] = [];
		return {
			emissores,
			addTrack: (t: MediaStreamTrack) => void emissores.push(emissor(t.kind as 'video' | 'audio')),
			getSenders: () => emissores,
			setLocalDescription: async function (this: { localDescription: unknown }) {
				this.localDescription = { type: 'offer', sdp: 'x' };
			},
			setRemoteDescription: async () => {},
			addIceCandidate: async () => {},
			close: () => {},
			localDescription: null,
			connectionState: 'new',
			onicecandidate: null,
			ontrack: null,
			onconnectionstatechange: null,
		} as unknown as ConexaoPar & { emissores: ReturnType<typeof emissor>[] };
	}

	it('contentHint na faixa capturada e limites em cada espectador; trocar vale na hora', async () => {
		const pcs: ReturnType<typeof pcFalsa>[] = [];
		const t = new TransporteP2P({ enviar: (_m: MensagemCliente) => {}, criarConexao: () => (pcs.push(pcFalsa()), pcs.at(-1)!), iceServers: [] });
		const video = { kind: 'video', contentHint: '', getSettings: () => ({ height: 1080 }), stop() {} };
		const audio = { kind: 'audio', contentHint: '', stop() {} };
		t.definirQualidade('texto');
		t.definirTransmissao({ getTracks: () => [video, audio] } as unknown as MediaStream);
		expect(video.contentHint).toBe('detail');
		expect(audio.contentHint).toBe(''); // dica de vídeo nunca vai na faixa de áudio

		t.receber({ tipo: 'pedido_assistir', de: 'B' });
		t.receber({ tipo: 'pedido_assistir', de: 'C' });
		await new Promise((r) => setTimeout(r, 0));
		for (const pc of pcs) {
			expect(pc.emissores[0].aplicados.at(-1)?.encodings[0]).toMatchObject({ maxBitrate: 1_500_000, maxFramerate: 15, scaleResolutionDownBy: 1 });
			expect(pc.emissores[1].aplicados).toHaveLength(0);
		}

		t.definirQualidade('jogo');
		await new Promise((r) => setTimeout(r, 0));
		expect(video.contentHint).toBe('motion');
		expect(t.qualidadeAtual()).toBe('jogo');
		for (const pc of pcs) expect(pc.emissores[0].aplicados.at(-1)?.encodings[0]).toMatchObject({ maxBitrate: 2_500_000, maxFramerate: 30, scaleResolutionDownBy: 1.5 });
	});
});

describe('grade da sala', () => {
	const sala = {
		id: 'sala-1' as const,
		nome: 'Sala 1',
		membros: [
			{ id: 'a', nick: 'Ana', ao_vivo: true, audio: true },
			{ id: 'b', nick: 'Beto', ao_vivo: false, audio: false },
			{ id: 'eu', nick: 'Eu', ao_vivo: true, audio: false },
			{ id: 'c', nick: 'Caio', ao_vivo: true, audio: false },
		],
	};

	it('mostra todas as transmissões ao vivo, eu primeiro (só enquanto compartilho)', () => {
		expect(membrosNaGrade(sala, 'eu', true, new Set()).map((m) => m.id)).toEqual(['eu', 'a', 'c']);
		expect(membrosNaGrade(sala, 'eu', false, new Set()).map((m) => m.id)).toEqual(['a', 'c']);
	});

	it('quem não transmite fica fora; quem eu assisto fica até a conexão fechar', () => {
		expect(membrosNaGrade(sala, 'eu', false, new Set(['b'])).map((m) => m.id)).toEqual(['a', 'b', 'c']);
	});

	it('ninguém transmitindo: lista vazia (a tela mostra o estado vazio com o rato)', () => {
		const quieta = { ...sala, membros: sala.membros.map((m) => ({ ...m, ao_vivo: false, audio: false })) };
		expect(membrosNaGrade(quieta, 'eu', false, new Set())).toEqual([]);
		expect(TEXTO_SALA.vazio_titulo).toBe('Ninguém está compartilhando ainda.');
	});
});

describe('eco', () => {
	it('compartilhando a tela inteira com áudio, o que eu assistir começa mudo', () => {
		expect(inicioDoSom(true)).toBe('mudo_eco');
		expect(inicioDoSom(false)).toBe('com_som');
	});

	it('textos: aviso na tela assistida e aviso de eco citando a voz da call e as transmissões', () => {
		expect(TEXTO_SALA.eco_assistir).toBe('Você está compartilhando a tela inteira com áudio. O som que você assistir volta para os outros.');
		expect(TEXTO_CAPTURA.eco).toMatch(/voz da call/);
		expect(TEXTO_CAPTURA.eco).toMatch(/transmissões que você assistir/);
	});

	it('o modo eco liga só com o aviso "eco" da captura e desliga ao parar', () => {
		const main = ler('src/cliente/main.ts');
		expect(main).toMatch(/sala\.modoEco\(r\.avisos\.includes\('eco'\)\)/);
		expect(main).toMatch(/sala\.compartilhando\(null\);\s*sala\.modoEco\(false\)/);
	});

	it('a própria miniatura continua sempre muda e sem controles de volume', () => {
		const tela = ler('src/cliente/ui/telaSala.ts');
		const mini = tela.slice(tela.indexOf('export function miniaturaLocal'), tela.indexOf('export function membrosNaGrade'));
		expect(mini).toMatch(/video\.muted = true/);
		expect(mini).toMatch(/new MediaStream\(\[faixaVideo\]\)/);
		expect(mini).not.toMatch(/range/);
	});
});

describe('HTTPS e wrangler.jsonc', () => {
	const loc = (url: string) => {
		const u = new URL(url);
		return { protocol: u.protocol, hostname: u.hostname, host: u.host, pathname: u.pathname, search: u.search, hash: u.hash };
	};

	it('http:// num domínio de verdade vira https://, mantendo caminho, query e hash', () => {
		expect(urlHttps(loc('http://pragas-telas.pragas-telas.workers.dev/?x=1#/sala/2'))).toBe('https://pragas-telas.pragas-telas.workers.dev/?x=1#/sala/2');
	});

	it('já em https, localhost e IPs (dev local) ficam como estão', () => {
		expect(urlHttps(loc('https://pragas-telas.pragas-telas.workers.dev/'))).toBeNull();
		expect(urlHttps(loc('http://localhost:8787/#/sala/1'))).toBeNull();
		expect(urlHttps(loc('http://127.0.0.1:8787/'))).toBeNull();
		expect(urlHttps(loc('http://192.168.0.10:8787/'))).toBeNull();
		expect(urlHttps(loc('http://[::1]:8787/'))).toBeNull();
	});

	it('workers.dev ligado e Preview URLs desligadas', () => {
		const cfg = ler('wrangler.jsonc');
		expect(cfg).toMatch(/"workers_dev"\s*:\s*true/);
		expect(cfg).toMatch(/"preview_urls"\s*:\s*false/);
	});
});
