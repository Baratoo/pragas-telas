// Transporte P2P (etapa 5) com RTCPeerConnection SIMULADA e um "servidor" de mentira que
// repassa as mensagens como o Durable Object faz.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MensagemCliente, MensagemServidor } from '../src/compartilhado/protocolo';
import { lerDadosSinal, TransporteP2P, type ConexaoPar } from '../src/cliente/rtc/p2p';
import type { MsgTransporte } from '../src/cliente/rtc/transporte';
import { opusEstereo } from '../src/cliente/rtc/codecs';

// ---------- simulações ----------

/** RTCRtpSender simulado: guarda o último setParameters e exige o transactionId do getParameters. */
class EmissorFalso {
	aplicados: RTCRtpSendParameters[] = [];
	private transacao = 0;
	constructor(readonly track: { kind: string }) {}
	getParameters(): RTCRtpSendParameters {
		this.transacao++;
		return { transactionId: String(this.transacao), encodings: [{}], headerExtensions: [], rtcp: {}, codecs: [] } as RTCRtpSendParameters;
	}
	async setParameters(p: RTCRtpSendParameters) {
		if (p.transactionId !== String(this.transacao)) throw Object.assign(new Error('transação velha'), { name: 'InvalidModificationError' });
		this.aplicados.push(structuredClone(p));
	}
	get ultimo() {
		return this.aplicados.at(-1);
	}
}

class PCFalsa implements ConexaoPar {
	static todas: PCFalsa[] = [];
	readonly config: RTCConfiguration;
	readonly faixas: { faixa: MediaStreamTrack; streams: MediaStream[] }[] = [];
	localDescription: { type: RTCSdpType; sdp: string } | null = null;
	remoteDescription: RTCSessionDescriptionInit | null = null;
	connectionState = 'new';
	fechada = false;
	readonly candidatosAplicados: RTCIceCandidateInit[] = [];
	erros: string[] = [];
	onicecandidate: ConexaoPar['onicecandidate'] = null;
	ontrack: ConexaoPar['ontrack'] = null;
	onconnectionstatechange: ConexaoPar['onconnectionstatechange'] = null;

	constructor(config: RTCConfiguration) {
		this.config = config;
		PCFalsa.todas.push(this);
	}
	addTrack(faixa: MediaStreamTrack, ...streams: MediaStream[]) {
		this.faixas.push({ faixa, streams });
		this.emissores.push(new EmissorFalso(faixa));
	}
	readonly emissores: EmissorFalso[] = [];
	getSenders() {
		return this.emissores;
	}
	getTransceivers() {
		return this.emissores.map((sender) => ({ sender }));
	}
	async getStats() {
		return new Map<string, unknown>();
	}
	/** SDP da resposta criada (os testes podem trocar). */
	sdpResposta = 'sdp-answer';
	/** Simula um navegador que recusa SDP alterado (InvalidModificationError). */
	recusaAlterado = false;
	async createAnswer(): Promise<RTCSessionDescriptionInit> {
		return { type: 'answer', sdp: this.sdpResposta };
	}
	async setLocalDescription(d?: RTCSessionDescriptionInit) {
		if (d?.sdp !== undefined && d.sdp !== this.sdpResposta && this.recusaAlterado) {
			throw Object.assign(new Error('SDP alterado'), { name: 'InvalidModificationError' });
		}
		const type: RTCSdpType = this.remoteDescription?.type === 'offer' ? 'answer' : 'offer';
		this.localDescription = { type, sdp: d?.sdp ?? `sdp-${type}` };
	}
	async setRemoteDescription(d: RTCSessionDescriptionInit) {
		await Promise.resolve();
		this.remoteDescription = d;
	}
	async addIceCandidate(c: RTCIceCandidateInit) {
		// Como o navegador (MDN): sem descrição remota → InvalidStateError.
		if (!this.remoteDescription) {
			this.erros.push('InvalidStateError');
			throw Object.assign(new Error('sem remoteDescription'), { name: 'InvalidStateError' });
		}
		this.candidatosAplicados.push(c);
	}
	close() {
		this.fechada = true;
		this.connectionState = 'closed';
	}
	// --- ajudantes do teste ---
	gerarCandidato(c: RTCIceCandidateInit | null) {
		this.onicecandidate?.({ candidate: c ? { toJSON: () => c } : null });
	}
	mudarEstado(s: string) {
		this.connectionState = s;
		this.onconnectionstatechange?.();
	}
}

const faixaFalsa = (kind: 'video' | 'audio') => ({ kind, stop: vi.fn() }) as unknown as MediaStreamTrack & { stop: ReturnType<typeof vi.fn> };
const streamFalso = (faixas: MediaStreamTrack[]) =>
	({ getTracks: () => faixas, addTrack: (t: MediaStreamTrack) => faixas.push(t) }) as unknown as MediaStream;

const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const esperar = () => new Promise<void>((r) => setTimeout(r, 0));

function novoTransporte(enviar: (m: MensagemCliente) => void, prazoConexaoMs?: number) {
	return new TransporteP2P({ enviar, criarConexao: (c) => new PCFalsa(c), iceServers: ICE, prazoConexaoMs });
}

/** Duas pontas ligadas por um "servidor" que repassa assistir/parar/sinal como o DO. */
function duasPontas() {
	const enviadas: { de: string; msg: MensagemCliente }[] = [];
	const pontas: Record<string, TransporteP2P> = {};
	const servidor = (de: string) => (msg: MensagemCliente) => {
		enviadas.push({ de, msg });
		let saida: { para: string; msg: MensagemServidor } | null = null;
		if (msg.tipo === 'assistir') saida = { para: msg.alvo, msg: { tipo: 'pedido_assistir', de } };
		if (msg.tipo === 'parar_assistir') saida = { para: msg.alvo, msg: { tipo: 'fim_assistir', de } };
		if (msg.tipo === 'sinal') saida = { para: msg.para, msg: { tipo: 'sinal', de, dados: msg.dados } };
		// JSON ida e volta: igual ao WebSocket (nada de objetos compartilhados).
		if (saida) queueMicrotask(() => pontas[saida.para]?.receber(JSON.parse(JSON.stringify(saida.msg)) as MsgTransporte));
	};
	pontas.A = novoTransporte(servidor('A'));
	pontas.B = novoTransporte(servidor('B'));
	return { A: pontas.A, B: pontas.B, enviadas };
}

afterEach(() => {
	PCFalsa.todas = [];
	vi.useRealTimers();
});

// ---------- testes ----------

describe('fluxo completo: B assiste A', () => {
	it('quem compartilha cria a oferta com vídeo e áudio; o espectador responde; fica Ao vivo', async () => {
		const { A, B, enviadas } = duasPontas();
		const video = faixaFalsa('video');
		const audio = faixaFalsa('audio');
		const transmissao = streamFalso([video, audio]);
		A.definirTransmissao(transmissao);

		const estados: string[] = [];
		const midias: MediaStream[] = [];
		B.aoEstado((alvo, e) => estados.push(`${alvo}:${e}`));
		B.aoMidia((_alvo, s) => midias.push(s));

		B.assistir('A');
		await esperar();
		await esperar();

		const [pcA, pcB] = PCFalsa.todas;
		expect(pcA.config.iceServers).toEqual(ICE); // só STUN nesta etapa
		// Vídeo e áudio na MESMA conexão e no mesmo stream.
		expect(pcA.faixas.map((f) => f.faixa)).toEqual([video, audio]);
		expect(pcA.faixas.every((f) => f.streams[0] === transmissao)).toBe(true);
		// Oferta saiu de A; resposta saiu de B.
		const sinais = enviadas.filter((e) => e.msg.tipo === 'sinal');
		expect(sinais[0]).toMatchObject({ de: 'A', msg: { para: 'B', dados: { papel: 'emissor', sdp: { type: 'offer' } } } });
		expect(sinais[1]).toMatchObject({ de: 'B', msg: { para: 'A', dados: { papel: 'espectador', sdp: { type: 'answer' } } } });
		expect(pcB.remoteDescription?.type).toBe('offer');
		expect(pcA.remoteDescription?.type).toBe('answer');

		// Trickle ICE nos dois sentidos; o candidato null (fim) não é repassado.
		pcA.gerarCandidato({ candidate: 'candidate:a1', sdpMid: '0' });
		pcB.gerarCandidato({ candidate: 'candidate:b1', sdpMid: '0' });
		pcA.gerarCandidato(null);
		await esperar();
		expect(pcB.candidatosAplicados).toEqual([{ candidate: 'candidate:a1', sdpMid: '0' }]);
		expect(pcA.candidatosAplicados).toEqual([{ candidate: 'candidate:b1', sdpMid: '0' }]);
		expect(enviadas.filter((e) => e.msg.tipo === 'sinal')).toHaveLength(4);

		// Mídia e estado.
		const recebido = streamFalso([]);
		pcB.ontrack?.({ track: faixaFalsa('video'), streams: [recebido] });
		pcB.ontrack?.({ track: faixaFalsa('audio'), streams: [recebido] });
		pcB.mudarEstado('connected');
		expect(midias[0]).toBe(recebido);
		expect(estados).toEqual(['A:conectando', 'A:ao_vivo']);
		expect(B.assistindo()).toEqual(['A']);
		expect(A.espectadores()).toEqual(['B']);
	});

	it('A e B se assistindo ao mesmo tempo: o `papel` mantém as duas conexões separadas', async () => {
		const { A, B } = duasPontas();
		A.definirTransmissao(streamFalso([faixaFalsa('video')]));
		B.definirTransmissao(streamFalso([faixaFalsa('video')]));
		B.assistir('A');
		A.assistir('B');
		for (let i = 0; i < 4; i++) await esperar();
		expect(PCFalsa.todas).toHaveLength(4);
		expect(PCFalsa.todas.every((pc) => pc.localDescription && pc.remoteDescription)).toBe(true);
		expect(PCFalsa.todas.every((pc) => pc.erros.length === 0)).toBe(true);
	});
});

describe('candidatos ICE antes da descrição remota', () => {
	it('espectador: candidatos que chegam antes da oferta vão para a fila e entram depois', async () => {
		const enviadas: MensagemCliente[] = [];
		const B = novoTransporte((m) => enviadas.push(m));
		B.assistir('A');
		B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', candidato: { candidate: 'cedo-1', sdpMid: '0' } } });
		B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } } });
		// Este chega enquanto setRemoteDescription ainda está pendente.
		B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', candidato: { candidate: 'cedo-2', sdpMid: '0' } } });
		await esperar();
		const pc = PCFalsa.todas[0];
		expect(pc.erros).toEqual([]); // nenhum addIceCandidate antes da hora
		expect(pc.candidatosAplicados.map((c) => c.candidate)).toEqual(['cedo-1', 'cedo-2']);
		expect(enviadas.at(-1)).toMatchObject({ tipo: 'sinal', para: 'A', dados: { papel: 'espectador', sdp: { type: 'answer' } } });
	});

	it('quem compartilha: candidatos do espectador antes da resposta também esperam', async () => {
		const A = novoTransporte(() => {});
		A.definirTransmissao(streamFalso([faixaFalsa('video')]));
		A.receber({ tipo: 'pedido_assistir', de: 'B' });
		await esperar();
		A.receber({ tipo: 'sinal', de: 'B', dados: { papel: 'espectador', candidato: { candidate: 'b-cedo', sdpMid: '0' } } });
		A.receber({ tipo: 'sinal', de: 'B', dados: { papel: 'espectador', sdp: { type: 'answer', sdp: 'y' } } });
		await esperar();
		const pc = PCFalsa.todas[0];
		expect(pc.erros).toEqual([]);
		expect(pc.candidatosAplicados.map((c) => c.candidate)).toEqual(['b-cedo']);
	});
});

// Resposta real do Chrome (trecho): Opus no payload 111, com fmtp sem stereo.
const RESPOSTA = [
	'v=0',
	'o=- 1 2 IN IP4 127.0.0.1',
	's=-',
	'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 9',
	'a=rtpmap:111 opus/48000/2',
	'a=rtcp-fb:111 transport-cc',
	'a=fmtp:111 minptime=10;useinbandfec=1',
	'a=rtpmap:63 red/48000/2',
	'a=fmtp:63 111/111',
	'a=rtpmap:9 G722/8000',
	'm=video 9 UDP/TLS/RTP/SAVPF 96',
	'a=rtpmap:96 VP8/90000',
	'',
].join('\r\n');

describe('Opus em estéreo (RFC 7587: stereo=1 é pedido de quem recebe)', () => {
	it('acrescenta stereo=1 só no fmtp do Opus e mantém o resto igual', () => {
		const r = opusEstereo(RESPOSTA);
		expect(r).toContain('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1\r\n');
		expect(r).toContain('a=fmtp:63 111/111\r\n'); // RED não muda
		expect(r.replace(';stereo=1', '')).toBe(RESPOSTA);
	});

	it('troca stereo=0 por stereo=1, não duplica e é idempotente', () => {
		const com0 = RESPOSTA.replace('useinbandfec=1', 'stereo=0;useinbandfec=1');
		expect(opusEstereo(com0)).toContain('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1');
		expect(opusEstereo(opusEstereo(RESPOSTA))).toBe(opusEstereo(RESPOSTA));
	});

	it('Opus sem fmtp ganha uma linha; sem Opus, o SDP volta intacto; aceita \\n', () => {
		const semFmtp = RESPOSTA.replace('a=fmtp:111 minptime=10;useinbandfec=1\r\n', '');
		expect(opusEstereo(semFmtp)).toContain('a=rtpmap:111 opus/48000/2\r\na=fmtp:111 stereo=1\r\n');
		const semOpus = 'v=0\nm=video 9 UDP/TLS/RTP/SAVPF 96\na=rtpmap:96 VP8/90000\n';
		expect(opusEstereo(semOpus)).toBe(semOpus);
		expect(opusEstereo(RESPOSTA.replaceAll('\r\n', '\n'))).toContain('useinbandfec=1;stereo=1\n');
	});

	it('espectador pede estéreo na PRÓPRIA resposta; se o navegador recusar SDP alterado, usa a original', async () => {
		for (const recusa of [false, true]) {
			PCFalsa.todas.length = 0;
			const enviadas: MensagemCliente[] = [];
			const B = novoTransporte((m) => enviadas.push(m));
			B.assistir('A');
			const original = PCFalsa.prototype.createAnswer;
			PCFalsa.prototype.createAnswer = async function (this: PCFalsa) {
				this.sdpResposta = RESPOSTA;
				this.recusaAlterado = recusa;
				return original.call(this);
			};
			try {
				B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'oferta' } } });
				await esperar();
			} finally {
				PCFalsa.prototype.createAnswer = original;
			}
			const sdp = PCFalsa.todas[0].localDescription?.sdp;
			expect(sdp).toBe(recusa ? RESPOSTA : opusEstereo(RESPOSTA));
			expect(enviadas.at(-1)).toMatchObject({ tipo: 'sinal', para: 'A', dados: { papel: 'espectador', sdp: { type: 'answer', sdp } } });
		}
	});
});

describe('quem compartilha', () => {
	it('pedido sem transmissão ativa é ignorado (nenhuma conexão criada)', async () => {
		const A = novoTransporte(() => {});
		A.receber({ tipo: 'pedido_assistir', de: 'B' });
		await esperar();
		expect(PCFalsa.todas).toHaveLength(0);
	});

	it('fim_assistir fecha a conexão daquele espectador, e só dela', async () => {
		const A = novoTransporte(() => {});
		const video = faixaFalsa('video');
		A.definirTransmissao(streamFalso([video]));
		A.receber({ tipo: 'pedido_assistir', de: 'B' });
		A.receber({ tipo: 'pedido_assistir', de: 'C' });
		await esperar();
		A.receber({ tipo: 'fim_assistir', de: 'B' });
		expect(PCFalsa.todas.map((pc) => pc.fechada)).toEqual([true, false]);
		expect(A.espectadores()).toEqual(['C']);
		expect(video.stop).not.toHaveBeenCalled(); // a captura continua para os outros
	});

	it('parar de compartilhar fecha TODAS as conexões de saída', async () => {
		const A = novoTransporte(() => {});
		A.definirTransmissao(streamFalso([faixaFalsa('video')]));
		A.receber({ tipo: 'pedido_assistir', de: 'B' });
		A.receber({ tipo: 'pedido_assistir', de: 'C' });
		await esperar();
		A.definirTransmissao(null);
		expect(PCFalsa.todas.every((pc) => pc.fechada)).toBe(true);
		expect(A.espectadores()).toEqual([]);
	});

	it('conexão de saída que falha é fechada', async () => {
		const A = novoTransporte(() => {});
		A.definirTransmissao(streamFalso([faixaFalsa('video')]));
		A.receber({ tipo: 'pedido_assistir', de: 'B' });
		await esperar();
		PCFalsa.todas[0].mudarEstado('failed');
		expect(PCFalsa.todas[0].fechada).toBe(true);
		expect(A.espectadores()).toEqual([]);
	});
});

describe('quem assiste', () => {
	it('parar de assistir: manda parar_assistir, fecha a conexão e para as faixas recebidas', async () => {
		const enviadas: MensagemCliente[] = [];
		const B = novoTransporte((m) => enviadas.push(m));
		B.assistir('A');
		B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } } });
		await esperar();
		const remota = faixaFalsa('video');
		PCFalsa.todas[0].ontrack?.({ track: remota, streams: [streamFalso([remota])] });
		B.pararDeAssistir('A');
		expect(enviadas.at(-1)).toEqual({ tipo: 'parar_assistir', alvo: 'A' });
		expect(PCFalsa.todas[0].fechada).toBe(true);
		expect(remota.stop).toHaveBeenCalled();
		expect(B.assistindo()).toEqual([]);
	});

	it('alvo parou/saiu (servidor já sabe): fecha sem mandar nada', () => {
		const enviadas: MensagemCliente[] = [];
		const B = novoTransporte((m) => enviadas.push(m));
		B.assistir('A');
		B.pararDeAssistir('A', false);
		expect(enviadas).toEqual([{ tipo: 'assistir', alvo: 'A' }]);
	});

	it('conexão falhou: estado "falhou"; assistir de novo recomeça com outro pedido', async () => {
		const enviadas: MensagemCliente[] = [];
		const B = novoTransporte((m) => enviadas.push(m));
		const estados: string[] = [];
		B.aoEstado((_a, e) => estados.push(e));
		B.assistir('A');
		B.receber({ tipo: 'sinal', de: 'A', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } } });
		await esperar();
		PCFalsa.todas[0].mudarEstado('failed');
		expect(estados).toEqual(['conectando', 'falhou']);
		expect(PCFalsa.todas[0].fechada).toBe(true);
		B.assistir('A');
		expect(estados.at(-1)).toBe('conectando');
		expect(enviadas.filter((m) => m.tipo === 'assistir')).toHaveLength(2);
	});

	it('sem oferta dentro do prazo: "falhou"', async () => {
		vi.useFakeTimers();
		const B = novoTransporte(() => {}, 1000);
		const estados: string[] = [];
		B.aoEstado((_a, e) => estados.push(e));
		B.assistir('A');
		await vi.advanceTimersByTimeAsync(1001);
		expect(estados).toEqual(['conectando', 'falhou']);
	});

	it('oferta de quem eu não pedi para assistir é ignorada', async () => {
		const B = novoTransporte(() => {});
		B.receber({ tipo: 'sinal', de: 'X', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } } });
		await esperar();
		expect(PCFalsa.todas).toHaveLength(0);
	});
});

describe('limpeza total', () => {
	it('encerrarTudo fecha entradas e saídas sem mandar mensagens e sem parar a captura', async () => {
		const enviadas: MensagemCliente[] = [];
		const T = novoTransporte((m) => enviadas.push(m));
		const minha = faixaFalsa('video');
		T.definirTransmissao(streamFalso([minha]));
		T.receber({ tipo: 'pedido_assistir', de: 'B' });
		T.assistir('C');
		T.receber({ tipo: 'sinal', de: 'C', dados: { papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } } });
		await esperar();
		const antes = enviadas.length;
		T.encerrarTudo();
		expect(PCFalsa.todas).toHaveLength(2);
		expect(PCFalsa.todas.every((pc) => pc.fechada && pc.onicecandidate === null && pc.ontrack === null)).toBe(true);
		expect(T.espectadores()).toEqual([]);
		expect(T.assistindo()).toEqual([]);
		expect(enviadas.length).toBe(antes);
		expect(minha.stop).not.toHaveBeenCalled(); // a captura é parada por quem a controla
	});
});

describe('formato de `dados` (só o cliente lê)', () => {
	it('aceita sdp e/ou candidato com papel; rejeita o resto', () => {
		expect(lerDadosSinal({ papel: 'emissor', sdp: { type: 'offer', sdp: 'x' } })).not.toBeNull();
		expect(lerDadosSinal({ papel: 'espectador', candidato: { candidate: 'c' } })).not.toBeNull();
		expect(lerDadosSinal({ papel: 'outro', sdp: { type: 'offer', sdp: 'x' } })).toBeNull();
		expect(lerDadosSinal({ papel: 'emissor' })).toBeNull();
		expect(lerDadosSinal({ papel: 'emissor', sdp: 'texto' })).toBeNull();
		expect(lerDadosSinal(null)).toBeNull();
		expect(lerDadosSinal('x')).toBeNull();
	});
});

describe('som do vídeo recebido', () => {
	it('navegador bloqueou o som: toca mudo e mostra "Clique para ativar o som"', async () => {
		const { tocarComSom } = await import('../src/cliente/ui/telaSala');
		let chamadas = 0;
		const video = {
			muted: false,
			play: vi.fn(() => (chamadas++ === 0 ? Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) : Promise.resolve())),
		};
		const botao = { hidden: true };
		await tocarComSom(video as unknown as HTMLVideoElement, botao);
		expect(video.muted).toBe(true);
		expect(botao.hidden).toBe(false);
		expect(video.play).toHaveBeenCalledTimes(2);
	});

	it('som liberado: toca com som e o botão fica escondido', async () => {
		const { tocarComSom } = await import('../src/cliente/ui/telaSala');
		const video = { muted: true, play: vi.fn(() => Promise.resolve()) };
		const botao = { hidden: false };
		await tocarComSom(video as unknown as HTMLVideoElement, botao);
		expect(video.muted).toBe(false);
		expect(botao.hidden).toBe(true);
	});
});
