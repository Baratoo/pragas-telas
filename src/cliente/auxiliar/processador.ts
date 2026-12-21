// AudioWorkletProcessor: recebe o PCM do auxiliar pela porta e o toca na trilha da transmissão.
// Roda no escopo do AudioWorklet (sem DOM). Empacotado pelo Vite com `?worker&url` (ver trilha.ts).
import { BufferPcm } from './buffer';
import { TAXA_AUXILIAR } from './protocolo';

// Globais do AudioWorkletGlobalScope (o lib.dom do TypeScript não tem).
declare const sampleRate: number;
declare class AudioWorkletProcessor {
	readonly port: MessagePort;
}
declare function registerProcessor(nome: string, classe: new () => AudioWorkletProcessor): void;

export type MsgParaProcessador = { tipo: 'pcm'; dados: ArrayBuffer } | { tipo: 'atraso'; ms: number } | { tipo: 'limpar' };
export type MsgDoProcessador = { tipo: 'nivel'; pico: number; bufferMs: number; engasgos: number; descartes: number };

class ProcessadorAuxiliar extends AudioWorkletProcessor {
	private readonly buffer = new BufferPcm(TAXA_AUXILIAR, sampleRate);
	private pico = 0;
	private quadros = 0;
	private reserva = new Float32Array(128);

	constructor() {
		super();
		this.port.onmessage = (e: MessageEvent<MsgParaProcessador>) => {
			const m = e.data;
			if (m.tipo === 'pcm') this.buffer.escrever(new Int16Array(m.dados));
			else if (m.tipo === 'atraso') this.buffer.definirAtraso(m.ms);
			else if (m.tipo === 'limpar') this.buffer.limpar();
		};
	}

	process(_entradas: Float32Array[][], saidas: Float32Array[][]): boolean {
		const esq = saidas[0]?.[0];
		if (!esq) return true;
		if (this.reserva.length !== esq.length) this.reserva = new Float32Array(esq.length);
		const dir = saidas[0]![1] ?? this.reserva;
		this.buffer.ler(esq, dir);
		for (let i = 0; i < esq.length; i++) this.pico = Math.max(this.pico, Math.abs(esq[i]!), Math.abs(dir[i]!));
		this.quadros += esq.length;
		if (this.quadros >= sampleRate / 10) {
			const b = this.buffer;
			const m: MsgDoProcessador = { tipo: 'nivel', pico: this.pico, bufferMs: Math.round(b.nivelMs), engasgos: b.engasgos, descartes: b.descartes };
			this.port.postMessage(m);
			this.pico = 0;
			this.quadros = 0;
		}
		return true;
	}
}

registerProcessor('pragas-auxiliar', ProcessadorAuxiliar);
