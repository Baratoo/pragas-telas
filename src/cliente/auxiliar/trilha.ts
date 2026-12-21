// Trilha de áudio da transmissão feita com o PCM do auxiliar:
// AudioWorklet (buffer anti-engasgo) → MediaStreamAudioDestinationNode → MediaStreamTrack.
// NUNCA liga no alto-falante (ctx.destination): quem compartilha não ouve o próprio som duas vezes.
// O Vite compila o processador como um script à parte e devolve a URL (`?worker&url`).
import urlProcessador from './processador.ts?worker&url';
import type { MsgDoProcessador, MsgParaProcessador } from './processador';
import { TAXA_AUXILIAR } from './protocolo';

export class TrilhaAuxiliar {
	private readonly ctx: AudioContext;
	private readonly destino: MediaStreamAudioDestinationNode;
	private no: AudioWorkletNode | null = null;
	private atrasoMs = 0;
	private ouvirNivel: ((m: MsgDoProcessador) => void) | null = null;
	readonly pronta: Promise<void>;

	/** Crie dentro de um clique (ou depois de um): o AudioContext precisa de ativação do usuário. */
	constructor() {
		this.ctx = new AudioContext({ sampleRate: TAXA_AUXILIAR, latencyHint: 'interactive' });
		this.destino = new MediaStreamAudioDestinationNode(this.ctx, { channelCount: 2, channelCountMode: 'explicit' });
		this.pronta = this.ctx.audioWorklet.addModule(urlProcessador).then(() => {
			const no = new AudioWorkletNode(this.ctx, 'pragas-auxiliar', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
			no.port.onmessage = (e: MessageEvent<MsgDoProcessador>) => this.ouvirNivel?.(e.data);
			no.connect(this.destino);
			this.no = no;
			this.enviar({ tipo: 'atraso', ms: this.atrasoMs });
		});
	}

	/** A faixa de áudio (uma só, para sempre). Use clone() para cada transmissão. */
	get faixa(): MediaStreamTrack {
		return this.destino.stream.getAudioTracks()[0]!;
	}

	/** Chame em cada clique: um AudioContext criado sem ativação começa suspenso. */
	retomar(): void {
		if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
	}

	alimentar(pcm: ArrayBuffer): void {
		if (this.no) this.no.port.postMessage({ tipo: 'pcm', dados: pcm } satisfies MsgParaProcessador, [pcm]);
	}

	atraso(ms: number): void {
		this.atrasoMs = ms;
		this.enviar({ tipo: 'atraso', ms });
	}

	limpar(): void {
		this.enviar({ tipo: 'limpar' });
	}

	aoNivel(fn: (m: MsgDoProcessador) => void): void {
		this.ouvirNivel = fn;
	}

	fechar(): void {
		this.no?.disconnect();
		this.no = null;
		for (const t of this.destino.stream.getTracks()) t.stop();
		void this.ctx.close().catch(() => {});
	}

	private enviar(m: MsgParaProcessador): void {
		this.no?.port.postMessage(m);
	}
}
