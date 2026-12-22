// Eco (windowAudio/restrictOwnAudio), preset Máximo, codec em hardware, estatísticas e sobrecarga.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { MensagemCliente } from '../src/compartilhado/protocolo';
import { Captura, detectarSuporteAudio, opcoesCaptura, SEM_SUPORTE_AUDIO, type DispositivosMidia } from '../src/cliente/captura';
import { detectarCodecEficiente, ordenarCodecs, preferirCodec } from '../src/cliente/rtc/codecs';
import { resumirEnvio, textoEstatistica, textoSobrecarga, VigiaSobrecarga } from '../src/cliente/rtc/estatisticas';
import { TransporteP2P, type ConexaoPar } from '../src/cliente/rtc/p2p';
import { ehQualidade, estimativaUpload, PERFIS, QUALIDADE_PADRAO } from '../src/cliente/rtc/qualidade';
import { TEXTO_CAPTURA } from '../src/cliente/ui/textos';

const COMPLETO = { windowAudio: true, restrictOwnAudio: true };
const esperar = () => new Promise<void>((r) => setTimeout(r, 0));

describe('opções de áudio do getDisplayMedia', () => {
	it('com suporte: windowAudio "window" e restrictOwnAudio', () => {
		const o = opcoesCaptura(true, COMPLETO);
		expect(o.windowAudio).toBe('window');
		expect(o.audio).toEqual({ suppressLocalAudioPlayback: false, restrictOwnAudio: true });
		expect(o.monitorTypeSurfaces).toBe('include'); // a tela inteira continua no seletor
	});

	it('sem suporte: as opções novas nem aparecem', () => {
		const o = opcoesCaptura(true, SEM_SUPORTE_AUDIO);
		expect('windowAudio' in o).toBe(false);
		expect(o.audio).toEqual({ suppressLocalAudioPlayback: false });
	});

	it('nunca mistura windowAudio "exclude" com systemAudio "include"', () => {
		for (const audio of [true, false])
			for (const windowAudio of [true, false])
				for (const restrictOwnAudio of [true, false]) {
					const o = opcoesCaptura(audio, { windowAudio, restrictOwnAudio });
					expect(o.windowAudio === 'exclude' && o.systemAudio === 'include').toBe(false);
				}
	});

	it('pede 60 fps e nunca largura ou altura', () => {
		for (const audio of [true, false]) expect(opcoesCaptura(audio, COMPLETO).video).toEqual({ frameRate: { ideal: 60 } });
	});
});

describe('detecção do suporte de áudio', () => {
	const navegador = (conhece: boolean, restrict: boolean) => {
		const getDisplayMedia = vi.fn((o: unknown) => {
			if (conhece) void (o as { windowAudio?: unknown }).windowAudio; // como o navegador: só lê o que conhece
			return Promise.reject(new TypeError('video: false'));
		});
		return { getDisplayMedia, getSupportedConstraints: () => ({ restrictOwnAudio: restrict }) };
	};

	it('pelo recurso, com uma chamada que nunca abre o seletor (video: false)', () => {
		const md = navegador(true, true);
		expect(detectarSuporteAudio(md as unknown as DispositivosMidia)).toEqual(COMPLETO);
		expect((md.getDisplayMedia.mock.calls[0][0] as { video: unknown }).video).toBe(false);
	});

	it('navegador antigo, sem API ou que lança erro: tudo falso, sem quebrar', () => {
		expect(detectarSuporteAudio(navegador(false, false) as unknown as DispositivosMidia)).toEqual(SEM_SUPORTE_AUDIO);
		expect(detectarSuporteAudio(undefined)).toEqual(SEM_SUPORTE_AUDIO);
		expect(detectarSuporteAudio({ getDisplayMedia: () => { throw new Error('x'); } })).toEqual(SEM_SUPORTE_AUDIO);
	});

	it('a Captura usa o suporte detectado e registra [audio] com a superfície', async () => {
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		const faixa = (kind: string, cfg: object) => ({ kind, getSettings: () => cfg, addEventListener() {}, stop() {} });
		const v = faixa('video', { displaySurface: 'window' });
		const a = faixa('audio', { restrictOwnAudio: true });
		const getDisplayMedia = vi.fn(async () => ({ getTracks: () => [v, a], getVideoTracks: () => [v], getAudioTracks: () => [a] }) as unknown as MediaStream);
		const md = { getDisplayMedia, getSupportedConstraints: () => ({ suppressLocalAudioPlayback: true }) };
		const r = await new Captura(md, COMPLETO).iniciar(true);
		expect(getDisplayMedia).toHaveBeenCalledWith(opcoesCaptura(true, COMPLETO));
		expect(info).toHaveBeenCalledWith('[audio]', expect.objectContaining({ superficie: 'window', temAudio: true }));
		expect(r.tipo === 'ok' && r.avisos).toEqual([]);
		info.mockRestore();
	});

	it('opções novas recusadas (TypeError): tenta uma vez com as antigas; cancelar não reabre o seletor', async () => {
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		const suporta = { getSupportedConstraints: () => ({ suppressLocalAudioPlayback: true }) };
		const v = { kind: 'video', getSettings: () => ({}), addEventListener() {}, stop() {} };
		const stream = { getTracks: () => [v], getVideoTracks: () => [v], getAudioTracks: () => [] } as unknown as MediaStream;
		const recusa = vi.fn<(o: unknown) => Promise<MediaStream>>().mockRejectedValueOnce(new TypeError('windowAudio')).mockResolvedValue(stream);
		expect((await new Captura({ ...suporta, getDisplayMedia: recusa }, COMPLETO).iniciar(true)).tipo).toBe('ok');
		expect(recusa.mock.calls.map((c) => c[0])).toEqual([opcoesCaptura(true, COMPLETO), opcoesCaptura(true)]);

		const cancela = vi.fn(() => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })));
		expect((await new Captura({ ...suporta, getDisplayMedia: cancela }, COMPLETO).iniciar(true)).tipo).toBe('cancelado');
		expect(cancela).toHaveBeenCalledTimes(1);
		info.mockRestore();
	});

	it('texto do aviso de tela inteira', () => {
		expect(TEXTO_CAPTURA.eco).toBe('Tela inteira inclui o áudio da call (eco). Para compartilhar com som, escolha uma janela ou uma aba.');
	});
});

describe('preset Máximo', () => {
	it('motion, 60 fps, 10 milhões de bits por segundo, sem sacrificar resolução', () => {
		expect(PERFIS.maximo).toMatchObject({ contentHint: 'motion', maxFramerate: 60, maxBitrate: 10_000_000, alturaMax: 1440, degradationPreference: 'maintain-resolution' });
		expect(ehQualidade('maximo')).toBe(true);
	});

	it('Jogo e Texto não mudaram, e o padrão agora é Máximo (com a proteção de orcamento.ts)', () => {
		expect(PERFIS.jogo).toMatchObject({ maxBitrate: 5_000_000, maxFramerate: 30, preferirHardware: false });
		expect(PERFIS.texto).toMatchObject({ maxBitrate: 3_000_000, maxFramerate: 15, preferirHardware: false });
		expect(QUALIDADE_PADRAO).toBe('maximo');
	});

	it('estimativa de upload', () => {
		expect(estimativaUpload('maximo')).toBe('até 10 Mbps por pessoa');
		expect(estimativaUpload('jogo')).toBe('até 5 Mbps por pessoa');
	});
});

describe('codec em hardware', () => {
	const midia = (eficientes: string[]) => ({
		encodingInfo: async (c: MediaEncodingConfiguration) => ({ supported: true, powerEfficient: eficientes.some((m) => c.video!.contentType.startsWith(m)) }),
	});

	it('escolhe só o que o navegador marca como eficiente', async () => {
		expect(await detectarCodecEficiente(midia(['video/H264', 'video/AV1']))).toBe('video/H264');
		expect(await detectarCodecEficiente(midia(['video/AV1']))).toBe('video/AV1');
		expect(await detectarCodecEficiente(midia([]))).toBeNull();
	});

	it('sem certeza não mexe: API ausente, erro, ou "eficiente" para tudo', async () => {
		expect(await detectarCodecEficiente(undefined)).toBeNull();
		expect(await detectarCodecEficiente({ encodingInfo: async () => { throw new TypeError(); } })).toBeNull();
		expect(await detectarCodecEficiente(midia(['video/']))).toBeNull();
	});

	const lista = ['video/VP8', 'video/rtx', 'video/H264', 'video/AV1', 'video/H264'].map((mimeType, i) => ({ mimeType, clockRate: 90000, sdpFmtpLine: String(i) }));

	it('só reordena: nenhum codec some (é a reserva)', () => {
		const r = ordenarCodecs(lista, 'video/H264')!;
		expect(r.map((c) => c.sdpFmtpLine)).toEqual(['2', '4', '0', '1', '3']);
		expect(ordenarCodecs(lista, 'video/VP9')).toBeNull();
	});

	it('erro do navegador deixa o padrão', () => {
		const t = { sender: { track: { kind: 'video' } }, setCodecPreferences: () => { throw new Error('InvalidModificationError'); } };
		expect(preferirCodec([t], lista, 'video/H264')).toBe(false);
	});

	it('no transporte: só o Máximo usa, antes da oferta; entrar e sair dele refaz a conexão', async () => {
		const eventos: string[] = [];
		const fechadas: number[] = [];
		let n = 0;
		const criarConexao = () => {
			const id = ++n;
			const track = { kind: 'video' };
			return {
				addTrack() {},
				getSenders: () => [],
				getTransceivers: () => [{ sender: { track }, setCodecPreferences: (c: RTCRtpCodec[]) => eventos.push(`${id}:codec ${c[0].mimeType}`) }],
				getStats: async () => new Map(),
				localDescription: null as unknown,
				async setLocalDescription(this: { localDescription: unknown }) {
					eventos.push(`${id}:oferta`);
					this.localDescription = { type: 'offer', sdp: 'x' };
				},
				close: () => fechadas.push(id),
				connectionState: 'new',
			} as unknown as ConexaoPar;
		};
		const enviadas: MensagemCliente[] = [];
		const t = new TransporteP2P({ enviar: (m) => enviadas.push(m), criarConexao, iceServers: [], codecEficiente: () => ({ mime: 'video/H264', codecs: lista }) });
		const video = { kind: 'video', contentHint: '', stop() {} };
		t.definirQualidade('jogo'); // o padrão é Máximo; começa fora dele
		t.definirTransmissao({ getTracks: () => [video] } as unknown as MediaStream);
		t.receber({ tipo: 'pedido_assistir', de: 'B' });
		await esperar();
		t.definirQualidade('texto'); // sem troca de codec: mesma conexão
		await esperar();
		t.definirQualidade('maximo');
		await esperar();
		t.definirQualidade('jogo');
		await esperar();
		expect(eventos).toEqual(['1:oferta', '2:codec video/H264', '2:oferta', '3:oferta']);
		expect(fechadas).toEqual([1, 2]);
		expect(enviadas.filter((m) => m.tipo === 'sinal')).toHaveLength(3);
		expect(t.espectadores()).toEqual(['B']);
	});
});

describe('estatísticas do envio', () => {
	const relatorio = (bytesSent: number, timestamp: number) => [
		{ type: 'codec', id: 'c1', mimeType: 'video/H264' },
		{ type: 'outbound-rtp', kind: 'audio', bytesSent: 9 },
		{ type: 'outbound-rtp', kind: 'video', codecId: 'c1', frameWidth: 1920, frameHeight: 1080, framesPerSecond: 59.6, bytesSent, timestamp, qualityLimitationReason: 'cpu', encoderImplementation: 'NVIDIA', powerEfficientEncoder: true },
	];

	it('resolução, fps, bitrate entre leituras, limitação e codec', () => {
		const a = resumirEnvio(relatorio(1_000_000, 1000), null)!;
		expect(a.estat.bitrate).toBeNull();
		const b = resumirEnvio(relatorio(3_000_000, 3000), a.amostra)!;
		expect(b.estat).toEqual({ largura: 1920, altura: 1080, fps: 60, bitrate: 8_000_000, limitacao: 'cpu', codec: 'H264', codificador: 'NVIDIA', hardware: true, msQuadro: null, banda: null });
		expect(textoEstatistica(b.estat)).toBe('1920×1080 · 60 fps · 8 Mbps · limitado pelo PC · H264 (NVIDIA, hardware)');
	});

	it('tempo de codificação por quadro e banda estimada do par de candidatos escolhido', () => {
		const rel = (quadros: number, segundos: number, ts: number) => [
			{ type: 'candidate-pair', nominated: false, availableOutgoingBitrate: 99 },
			{ type: 'candidate-pair', nominated: true, availableOutgoingBitrate: 7_500_000 },
			{ type: 'outbound-rtp', kind: 'video', frameWidth: 1920, frameHeight: 1080, framesPerSecond: 60, bytesSent: ts * 1000, timestamp: ts, framesEncoded: quadros, totalEncodeTime: segundos },
		];
		const a = resumirEnvio(rel(100, 0.5, 1000), null)!;
		expect(a.estat.msQuadro).toBeNull();
		const b = resumirEnvio(rel(220, 1.42, 3000), a.amostra)!;
		expect(b.estat.msQuadro).toBe(7.67); // 0,92 s / 120 quadros
		expect(b.estat.banda).toBe(7_500_000);
	});

	it('sem vídeo codificado ainda: null', () => {
		expect(resumirEnvio([{ type: 'outbound-rtp', kind: 'video' }], null)).toBeNull();
	});
});

describe('aviso de sobrecarga', () => {
	const ler = (limitacao: string, id = 'B') => new Map([[id, { limitacao }]]);

	it('só depois de MAIS de 5 s seguidos; cpu e bandwidth contam juntos', () => {
		const v = new VigiaSobrecarga();
		expect(v.avaliar(ler('bandwidth'), 0)).toBeNull();
		expect(v.avaliar(ler('bandwidth'), 5000)).toBeNull();
		expect(v.avaliar(ler('cpu'), 5001)).toBe('cpu');
	});

	it('melhorar, sair ou trocar de preset zera a contagem', () => {
		const v = new VigiaSobrecarga();
		v.avaliar(ler('cpu'), 0);
		v.avaliar(ler('none'), 4000);
		expect(v.avaliar(ler('cpu'), 6000)).toBeNull();
		v.avaliar(new Map(), 7000);
		expect(v.avaliar(ler('cpu'), 12000)).toBeNull();
		v.zerar();
		expect(v.avaliar(ler('cpu'), 18000)).toBeNull();
	});

	it('textos: sugerem um preset mais leve, nunca o próprio', () => {
		expect(textoSobrecarga('cpu', 'maximo')).toBe('Seu PC não está aguentando este preset; troque para Jogo.');
		expect(textoSobrecarga('bandwidth', 'maximo')).toBe('Sua internet não está aguentando este preset; troque para Jogo.');
		expect(textoSobrecarga('cpu', 'jogo')).not.toMatch(/troque para Jogo/);
	});

	it('o aviso e os detalhes usam texto puro na tela', () => {
		const tela = readFileSync(new URL('../src/cliente/ui/telaSala.ts', import.meta.url), 'utf8');
		expect(tela).toMatch(/avisoSobrecarga\.textContent/);
	});
});
