// Transporte P2P em mesh: uma RTCPeerConnection por par (quem compartilha → espectador),
// criada só sob demanda. Quem compartilha cria a oferta. Vídeo e áudio vão na mesma conexão.
//
// Fluxo (docs/PROTOCOLO.md):
//   espectador: assistir {alvo} ─► servidor ─► pedido_assistir {de} ─► quem compartilha
//   quem compartilha: cria a conexão, addTrack (vídeo + áudio), oferta ─► sinal
//   espectador: resposta ─► sinal;  os dois: candidatos ICE ─► sinal (trickle)
//
// Candidatos que chegam antes da descrição remota vão para uma fila (addIceCandidate
// rejeitaria com InvalidStateError, segundo a MDN) e entram logo depois dela.
// Sem dependência direta do navegador: recebe a fábrica de conexões, para testar com simulação.
import type { MensagemCliente } from '../../compartilhado/protocolo';
import { opusEstereo, preferirCodec, type TransceptorRtp } from './codecs';
import { resumirEnvio, type Amostra, type EstatisticaEnvio } from './estatisticas';
import { OrcamentoEnvio, type Limites } from './orcamento';
import { aplicarDica, aplicarNoEmissor, PERFIS, QUALIDADE_PADRAO, type EmissorRtp, type Qualidade } from './qualidade';
import type { EstadoAssistir, MsgTransporte, Transporte } from './transporte';

/** O que usamos de RTCPeerConnection (a real é convertida para este tipo em main.ts). */
export type ConexaoPar = {
	addTrack(track: MediaStreamTrack, ...streams: MediaStream[]): unknown;
	getSenders(): EmissorRtp[];
	getTransceivers(): TransceptorRtp[];
	getStats(): Promise<{ values(): Iterable<unknown> }>;
	createAnswer(): Promise<RTCSessionDescriptionInit>;
	setLocalDescription(descricao?: RTCSessionDescriptionInit): Promise<void>;
	setRemoteDescription(descricao: RTCSessionDescriptionInit): Promise<void>;
	addIceCandidate(candidato: RTCIceCandidateInit): Promise<void>;
	close(): void;
	readonly localDescription: { type: RTCSdpType; sdp: string } | null;
	readonly connectionState: string;
	onicecandidate: ((e: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null;
	ontrack: ((e: { track: MediaStreamTrack; streams: readonly MediaStream[] }) => void) | null;
	onconnectionstatechange: (() => void) | null;
};

/**
 * Formato de `dados` do `sinal` (decidido só pelo cliente; o servidor nunca lê).
 * `papel` é o papel de QUEM ENVIA: permite duas conexões entre as mesmas duas pessoas
 * (A assiste B e B assiste A ao mesmo tempo) sem confundir as mensagens.
 */
export type DadosSinal = {
	papel: 'emissor' | 'espectador';
	sdp?: RTCSessionDescriptionInit;
	candidato?: RTCIceCandidateInit;
};

export function lerDadosSinal(d: unknown): DadosSinal | null {
	if (typeof d !== 'object' || d === null) return null;
	const x = d as Record<string, unknown>;
	if (x.papel !== 'emissor' && x.papel !== 'espectador') return null;
	const sdp = x.sdp as Record<string, unknown> | undefined;
	if (sdp !== undefined && (typeof sdp !== 'object' || sdp === null || typeof sdp.type !== 'string' || typeof sdp.sdp !== 'string')) return null;
	const cand = x.candidato as Record<string, unknown> | undefined;
	if (cand !== undefined && (typeof cand !== 'object' || cand === null)) return null;
	if (!sdp && !cand) return null;
	return { papel: x.papel, sdp: sdp as RTCSessionDescriptionInit | undefined, candidato: cand as RTCIceCandidateInit | undefined };
}

export type OpcoesP2P = {
	enviar(msg: MensagemCliente): void;
	criarConexao(config: RTCConfiguration): ConexaoPar;
	iceServers: RTCIceServer[];
	/** Sem oferta nesse tempo, o espectador mostra "Falhou". */
	prazoConexaoMs?: number;
	/** Codec com codificação em hardware e a lista de codecs do navegador; null = não mexer nos codecs. */
	codecEficiente?: () => { mime: string; codecs: readonly RTCRtpCodec[] } | null;
};

type Par = {
	pc: ConexaoPar | null;
	/** Candidatos que chegaram antes da descrição remota. */
	fila: RTCIceCandidateInit[];
	remotaPronta: boolean;
};

type Saida = Par & { amostra: Amostra | null; conectadaEm: number | null };

type Entrada = Par & {
	estado: EstadoAssistir;
	prazo: ReturnType<typeof setTimeout> | null;
	midia: MediaStream | null;
};

export class TransporteP2P implements Transporte {
	private stream: MediaStream | null = null;
	private qualidade: Qualidade = QUALIDADE_PADRAO;
	private readonly saidas = new Map<string, Saida>();
	private readonly entradas = new Map<string, Entrada>();
	private ouvirEstado: (alvo: string, estado: EstadoAssistir) => void = () => {};
	private ouvirMidia: (alvo: string, stream: MediaStream) => void = () => {};
	private readonly op: OpcoesP2P;
	private readonly orcamento = new OrcamentoEnvio();

	constructor(opcoes: OpcoesP2P) {
		this.op = opcoes;
	}

	aoEstado(fn: (alvo: string, estado: EstadoAssistir) => void): void {
		this.ouvirEstado = fn;
	}

	aoMidia(fn: (alvo: string, stream: MediaStream) => void): void {
		this.ouvirMidia = fn;
	}

	// ================= quem compartilha =================

	definirTransmissao(stream: MediaStream | null): void {
		this.stream = stream;
		this.orcamento.zerar();
		if (!stream) for (const id of [...this.saidas.keys()]) this.encerrarEspectador(id);
		else aplicarDica(this.faixaVideo(), PERFIS[this.qualidade]);
	}

	definirQualidade(q: Qualidade): void {
		const codecAntes = this.codecPreferido()?.mime;
		this.qualidade = q;
		this.orcamento.zerar();
		aplicarDica(this.faixaVideo(), PERFIS[q]);
		if (this.codecPreferido()?.mime !== codecAntes) {
			// setCodecPreferences só vale numa negociação nova: refaz cada conexão com outra oferta
			// (o espectador troca de conexão sozinho, com um corte breve).
			for (const id of [...this.saidas.keys()]) void this.atenderPedido(id);
			return;
		}
		this.reaplicarTodos();
	}

	qualidadeAtual(): Qualidade {
		return this.qualidade;
	}

	async estatisticas(): Promise<Map<string, EstatisticaEnvio>> {
		const resultado = new Map<string, EstatisticaEnvio>();
		await Promise.all(
			[...this.saidas].map(async ([id, par]) => {
				try {
					const r = par.pc && resumirEnvio((await par.pc.getStats()).values(), par.amostra);
					if (!r || this.saidas.get(id) !== par) return;
					par.amostra = r.amostra;
					resultado.set(id, r.estat);
				} catch {
					// conexão fechando
				}
			}),
		);
		// Orçamento de envio: só as conexões que já mandam vídeo opinam (as novas ainda não têm leitura).
		const agora = Date.now();
		const leituras = [...resultado].map(([id, e]) => {
			const desde = this.saidas.get(id)?.conectadaEm;
			return { bitrate: e.bitrate, banda: e.banda, msQuadro: e.msQuadro, limitacao: e.limitacao, idadeMs: desde ? agora - desde : 0 };
		});
		if (this.orcamento.avaliar(leituras, PERFIS[this.qualidade])) this.reaplicarTodos();
		return resultado;
	}

	protecao(): Limites | null {
		return this.saidas.size ? this.orcamento.limites(PERFIS[this.qualidade], this.saidas.size) : null;
	}

	/** O número de espectadores ou o orçamento mudou: novos limites em todas as conexões. */
	private reaplicarTodos(): void {
		for (const par of this.saidas.values()) if (par.pc) this.aplicarQualidade(par.pc);
	}

	private codecPreferido(): { mime: string; codecs: readonly RTCRtpCodec[] } | null {
		return PERFIS[this.qualidade].preferirHardware ? (this.op.codecEficiente?.() ?? null) : null;
	}

	private faixaVideo(): MediaStreamTrack | undefined {
		return this.stream?.getTracks().find((t) => t.kind === 'video');
	}

	/** Limites do perfil em cada emissor de vídeo da conexão (por espectador). */
	private aplicarQualidade(pc: ConexaoPar): void {
		const faixa = this.faixaVideo() as (MediaStreamTrack & { getSettings?: () => MediaTrackSettings }) | undefined;
		const altura = faixa?.getSettings?.().height;
		const qualidade = this.qualidade;
		const lim = this.orcamento.limites(PERFIS[qualidade], Math.max(1, this.saidas.size));
		const perfil = { ...PERFIS[qualidade], maxBitrate: lim.maxBitrate, maxFramerate: lim.maxFramerate };
		for (const emissor of pc.getSenders()) {
			void aplicarNoEmissor(emissor, perfil, altura).then((ok) => {
				// Diagnóstico (F12 → Console, nível Verbose): os parâmetros que o navegador aceitou de fato.
				if (!ok || typeof window === 'undefined') return;
				const p = emissor.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
				console.debug('[qualidade]', qualidade, { ...p.encodings[0], degradationPreference: p.degradationPreference, captura: altura });
			});
		}
	}

	espectadores(): string[] {
		return [...this.saidas.keys()];
	}

	encerrarEspectador(id: string): void {
		const par = this.saidas.get(id);
		if (!par) return;
		this.saidas.delete(id);
		fechar(par.pc);
		this.reaplicarTodos(); // sobrou upload para quem ficou
	}

	private async atenderPedido(espectador: string): Promise<void> {
		const stream = this.stream;
		if (!stream) return; // já parei de compartilhar: o servidor descarta o pedido
		this.encerrarEspectador(espectador); // pedido repetido = recomeçar do zero
		const pc = this.op.criarConexao({ iceServers: this.op.iceServers });
		const par: Saida = { pc, fila: [], remotaPronta: false, amostra: null, conectadaEm: null };
		this.saidas.set(espectador, par);
		this.reaplicarTodos(); // mais um espectador: divide o upload já, antes de a nova cópia começar

		pc.onicecandidate = (e) => {
			if (e.candidate) this.sinal(espectador, { papel: 'emissor', candidato: e.candidate.toJSON() });
		};
		pc.onconnectionstatechange = () => {
			if (this.saidas.get(espectador) !== par) return;
			if (pc.connectionState === 'failed') this.encerrarEspectador(espectador);
			// Reaplica ao conectar: antes disso alguns navegadores ainda não têm os parâmetros.
			else if (pc.connectionState === 'connected') {
				par.conectadaEm = Date.now();
				this.aplicarQualidade(pc);
			}
		};
		// Vídeo e áudio (se houver) na mesma conexão, no mesmo stream.
		for (const faixa of stream.getTracks()) pc.addTrack(faixa, stream);
		const codec = this.codecPreferido();
		if (codec) preferirCodec(pc.getTransceivers(), codec.codecs, codec.mime);

		try {
			await pc.setLocalDescription(); // sem argumento: o navegador cria a oferta
			if (this.saidas.get(espectador) !== par || !pc.localDescription) return;
			this.aplicarQualidade(pc);
			this.sinal(espectador, { papel: 'emissor', sdp: copiarDescricao(pc.localDescription) });
		} catch {
			if (this.saidas.get(espectador) === par) this.encerrarEspectador(espectador);
		}
	}

	/**
	 * Espectador: cria a resposta pedindo Opus em ESTÉREO (`stereo=1`, ver opusEstereo). Medido no Edge: só
	 * funciona na descrição LOCAL de quem recebe (o decodificador do Chrome nasce mono sem isso); na remota
	 * de quem envia não muda nada. A libwebrtc lista esta mudança como uso legítimo, ainda permitido
	 * (kAudioCodecsFmtpOpusStereo). Se um dia o navegador recusar a resposta alterada, usa a original: o som
	 * volta a ser mono, mas a conexão nunca falha por isso.
	 */
	private async respostaEstereo(pc: ConexaoPar): Promise<void> {
		const resposta = await pc.createAnswer();
		if (resposta.sdp) {
			try {
				await pc.setLocalDescription({ type: 'answer', sdp: opusEstereo(resposta.sdp) });
				return;
			} catch {
				// recusou o SDP alterado: segue com o original
			}
		}
		await pc.setLocalDescription(resposta);
	}

	private async respostaDoEspectador(espectador: string, d: DadosSinal): Promise<void> {
		const par = this.saidas.get(espectador);
		if (!par?.pc) return;
		if (d.sdp) {
			try {
				await par.pc.setRemoteDescription(d.sdp);
				if (this.saidas.get(espectador) !== par) return;
				await this.liberarFila(par);
			} catch {
				if (this.saidas.get(espectador) === par) this.encerrarEspectador(espectador);
				return;
			}
		}
		if (d.candidato) await this.candidato(par, d.candidato);
	}

	// ================= quem assiste =================

	assistindo(): string[] {
		return [...this.entradas.keys()];
	}

	assistir(alvo: string): void {
		this.fecharEntrada(alvo);
		const entrada: Entrada = { pc: null, fila: [], remotaPronta: false, estado: 'conectando', prazo: null, midia: null };
		this.entradas.set(alvo, entrada);
		entrada.prazo = setTimeout(() => {
			if (this.entradas.get(alvo) === entrada && entrada.estado === 'conectando') this.falhar(alvo, entrada);
		}, this.op.prazoConexaoMs ?? 20_000);
		this.ouvirEstado(alvo, 'conectando');
		this.op.enviar({ tipo: 'assistir', alvo });
	}

	pararDeAssistir(alvo: string, avisarServidor = true): void {
		const tinha = this.entradas.has(alvo);
		this.fecharEntrada(alvo);
		if (tinha && avisarServidor) this.op.enviar({ tipo: 'parar_assistir', alvo });
	}

	private async ofertaDoEmissor(alvo: string, d: DadosSinal): Promise<void> {
		const entrada = this.entradas.get(alvo);
		if (!entrada) return; // não pedi para assistir: ignora
		if (d.sdp) {
			// Oferta nova (pedido repetido): recomeça a conexão, guardando os candidatos já recebidos.
			fechar(entrada.pc);
			const pc = this.op.criarConexao({ iceServers: this.op.iceServers });
			entrada.pc = pc;
			entrada.remotaPronta = false;
			pc.onicecandidate = (e) => {
				if (e.candidate) this.sinal(alvo, { papel: 'espectador', candidato: e.candidate.toJSON() });
			};
			pc.ontrack = (e) => {
				if (this.entradas.get(alvo) !== entrada || entrada.pc !== pc) return;
				let midia = e.streams[0] ?? entrada.midia;
				if (!midia) midia = new MediaStream([e.track]);
				else if (!midia.getTracks().includes(e.track)) midia.addTrack(e.track);
				entrada.midia = midia;
				this.ouvirMidia(alvo, midia);
			};
			pc.onconnectionstatechange = () => {
				if (this.entradas.get(alvo) !== entrada || entrada.pc !== pc) return;
				const s = pc.connectionState;
				if (s === 'connected') this.mudarEstado(alvo, entrada, 'ao_vivo');
				else if (s === 'failed') this.falhar(alvo, entrada);
				else if (s === 'disconnected' && entrada.estado === 'ao_vivo') this.mudarEstado(alvo, entrada, 'conectando');
			};
			try {
				await pc.setRemoteDescription(d.sdp);
				if (entrada.pc !== pc || this.entradas.get(alvo) !== entrada) return;
				await this.liberarFila(entrada);
				await this.respostaEstereo(pc);
				if (entrada.pc !== pc || this.entradas.get(alvo) !== entrada || !pc.localDescription) return;
				this.sinal(alvo, { papel: 'espectador', sdp: copiarDescricao(pc.localDescription) });
			} catch {
				if (entrada.pc === pc && this.entradas.get(alvo) === entrada) this.falhar(alvo, entrada);
				return;
			}
		}
		if (d.candidato) await this.candidato(entrada, d.candidato);
	}

	private mudarEstado(alvo: string, entrada: Entrada, estado: EstadoAssistir): void {
		if (entrada.estado === estado) return;
		entrada.estado = estado;
		if (estado !== 'conectando' && entrada.prazo) {
			clearTimeout(entrada.prazo);
			entrada.prazo = null;
		}
		this.ouvirEstado(alvo, estado);
	}

	/** Falhou: fecha a conexão, mas mantém a entrada para a UI oferecer "Tentar de novo". */
	private falhar(alvo: string, entrada: Entrada): void {
		fechar(entrada.pc);
		entrada.pc = null;
		pararFaixas(entrada.midia);
		entrada.midia = null;
		this.mudarEstado(alvo, entrada, 'falhou');
	}

	private fecharEntrada(alvo: string): void {
		const e = this.entradas.get(alvo);
		if (!e) return;
		this.entradas.delete(alvo);
		if (e.prazo) clearTimeout(e.prazo);
		fechar(e.pc);
		pararFaixas(e.midia); // faixas recebidas (remotas), nunca a minha captura
	}

	// ================= comum =================

	receber(msg: MsgTransporte): void {
		switch (msg.tipo) {
			case 'pedido_assistir':
				void this.atenderPedido(msg.de);
				return;
			case 'fim_assistir':
				// O espectador parou, saiu da sala ou caiu.
				this.encerrarEspectador(msg.de);
				return;
			case 'sinal': {
				const d = lerDadosSinal(msg.dados);
				if (!d) return;
				// Quem ENVIOU era emissor → é a minha entrada; era espectador → é a minha saída.
				if (d.papel === 'emissor') void this.ofertaDoEmissor(msg.de, d);
				else void this.respostaDoEspectador(msg.de, d);
				return;
			}
		}
	}

	encerrarTudo(): void {
		for (const id of [...this.saidas.keys()]) this.encerrarEspectador(id);
		for (const id of [...this.entradas.keys()]) this.fecharEntrada(id);
	}

	private sinal(para: string, dados: DadosSinal): void {
		this.op.enviar({ tipo: 'sinal', para, dados });
	}

	private async candidato(par: Par, c: RTCIceCandidateInit): Promise<void> {
		if (!par.pc || !par.remotaPronta) {
			par.fila.push(c);
			return;
		}
		try {
			await par.pc.addIceCandidate(c);
		} catch {
			// Candidato inválido ou atrasado: os outros bastam.
		}
	}

	private async liberarFila(par: Par): Promise<void> {
		par.remotaPronta = true;
		const fila = par.fila.splice(0);
		for (const c of fila) {
			try {
				await par.pc?.addIceCandidate(c);
			} catch {
				// ignora
			}
		}
	}
}

function copiarDescricao(d: { type: RTCSdpType; sdp: string }): RTCSessionDescriptionInit {
	return { type: d.type, sdp: d.sdp };
}

function fechar(pc: ConexaoPar | null): void {
	if (!pc) return;
	pc.onicecandidate = null;
	pc.ontrack = null;
	pc.onconnectionstatechange = null;
	try {
		pc.close();
	} catch {
		// já fechada
	}
}

function pararFaixas(s: MediaStream | null): void {
	if (s) for (const t of s.getTracks()) t.stop();
}
