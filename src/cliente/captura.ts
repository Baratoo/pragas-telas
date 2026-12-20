// Captura local da tela com getDisplayMedia (etapa 4: ainda sem WebRTC).
// Regra do projeto: áudio APENAS da transmissão (aba/janela/sistema), NUNCA microfone.
// Este módulo nunca chama getUserMedia.
//
// Capacidade é detectada pelo RESULTADO e por recursos da API, nunca pelo nome do navegador
// (Opera GX e outros Chromium funcionam sem bloqueio).
// Não usa o DOM: recebe `mediaDevices` por parâmetro para poder ser testado com mocks.

/**
 * Opções de getDisplayMedia conferidas na doc (MDN + Chrome, 2026-12).
 * O lib.dom do TypeScript ainda não tipa as opções de captura de tela do Chrome.
 * Navegadores ignoram membros que não conhecem (Firefox/Safari ignoram os do Chrome).
 */
export type OpcoesCaptura = {
	video: true;
	audio: false | { suppressLocalAudioPlayback: false };
	/** Chrome 105+: oferece o áudio do sistema ao compartilhar a tela inteira. */
	systemAudio: 'include' | 'exclude';
	/** Chrome 112+: tira a própria aba do app da lista (evita o "espelho infinito"). */
	selfBrowserSurface: 'exclude';
	/** Chrome 107+: botão "Compartilhar esta aba" para trocar de aba sem parar. */
	surfaceSwitching: 'include';
	/** Chrome 119+: mantém "Tela inteira" no seletor. */
	monitorTypeSurfaces: 'include';
};

/** O que este módulo usa de `navigator.mediaDevices`. */
export type DispositivosMidia = {
	getDisplayMedia?: (opcoes: OpcoesCaptura) => Promise<MediaStream>;
	getSupportedConstraints?: () => Record<string, boolean | undefined>;
};

export type Capacidade = {
	/** getDisplayMedia existe (não existe no celular Android, por exemplo). */
	tela: boolean;
	/**
	 * O navegador sabe capturar áudio de aba/sistema. Detectado pela restrição
	 * `suppressLocalAudioPlayback`, que só existe onde a captura de áudio existe (Chromium).
	 */
	audio: boolean;
};

export type AvisoCaptura = 'sem_audio' | 'audio_sem_suporte' | 'eco';

export type ResultadoCaptura =
	| { tipo: 'ok'; stream: MediaStream; video: MediaStreamTrack; audio: boolean; superficie: string | undefined; avisos: AvisoCaptura[] }
	| { tipo: 'cancelado' }
	| { tipo: 'sem_suporte' }
	| { tipo: 'abandonado' }
	| { tipo: 'erro'; codigo: 'clique_de_novo' | 'ilegivel' | 'sem_tela' | 'desconhecido' };

export function capacidade(md: DispositivosMidia | undefined): Capacidade {
	const tela = typeof md?.getDisplayMedia === 'function';
	let audio = false;
	try {
		audio = tela && md?.getSupportedConstraints?.().suppressLocalAudioPlayback === true;
	} catch {
		audio = false;
	}
	return { tela, audio };
}

/** Opções da captura. Com áudio: só o da transmissão, tocando normalmente para quem compartilha. */
export function opcoesCaptura(incluirAudio: boolean): OpcoesCaptura {
	return {
		video: true,
		// suppressLocalAudioPlayback: false = quem compartilha continua ouvindo o som da aba.
		audio: incluirAudio ? { suppressLocalAudioPlayback: false } : false,
		systemAudio: incluirAudio ? 'include' : 'exclude',
		selfBrowserSurface: 'exclude',
		surfaceSwitching: 'include',
		monitorTypeSurfaces: 'include',
	};
}

/** Avisos a mostrar depois de uma captura bem-sucedida. */
export function avisosDaCaptura(pediuAudio: boolean, veioAudio: boolean, superficie: string | undefined, cap: Capacidade): AvisoCaptura[] {
	const avisos: AvisoCaptura[] = [];
	if (pediuAudio && !veioAudio) avisos.push(cap.audio ? 'sem_audio' : 'audio_sem_suporte');
	// Tela inteira com áudio: no Windows é o som de todo o sistema, inclusive a call.
	if (veioAudio && superficie === 'monitor') avisos.push('eco');
	return avisos;
}

function nomeDoErro(e: unknown): string {
	return typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
}

/**
 * Controla UMA captura local: iniciar, parar e o "ended" (botão do navegador).
 * `iniciar` deve ser chamado direto no clique (getDisplayMedia exige ativação do usuário):
 * nenhum await acontece antes da chamada.
 */
export class Captura {
	private stream: MediaStream | null = null;
	/** Incrementa a cada iniciar/parar: invalida um seletor que ainda estava aberto. */
	private geracao = 0;
	private aoTerminar: (() => void) | null = null;
	private readonly md: DispositivosMidia | undefined;

	constructor(md: DispositivosMidia | undefined) {
		this.md = md;
	}

	get ativa(): boolean {
		return this.stream !== null;
	}

	/** Chamado quando a captura termina sozinha (botão "Parar compartilhamento" do navegador). */
	quandoTerminar(fn: () => void): void {
		this.aoTerminar = fn;
	}

	async iniciar(incluirAudio: boolean): Promise<ResultadoCaptura> {
		const cap = capacidade(this.md);
		if (!cap.tela || !this.md?.getDisplayMedia) return { tipo: 'sem_suporte' };
		this.parar();
		const minha = ++this.geracao;
		const pedirAudio = incluirAudio && cap.audio;

		let stream: MediaStream;
		try {
			stream = await this.md.getDisplayMedia(opcoesCaptura(pedirAudio));
		} catch (e) {
			return this.traduzirErro(e);
		}

		// Saiu da sala, trocou de sala ou caiu a conexão com o seletor aberto: descarta.
		if (minha !== this.geracao) {
			for (const t of stream.getTracks()) t.stop();
			return { tipo: 'abandonado' };
		}

		const video = stream.getVideoTracks()[0];
		if (!video) {
			for (const t of stream.getTracks()) t.stop();
			return { tipo: 'erro', codigo: 'sem_tela' };
		}
		// Nunca assumir que veio áudio: conferir a faixa de verdade.
		const veioAudio = stream.getAudioTracks().length > 0;
		const superficie = video.getSettings().displaySurface;

		this.stream = stream;
		video.addEventListener('ended', () => {
			if (this.stream !== stream) return;
			this.parar();
			this.aoTerminar?.();
		});

		return { tipo: 'ok', stream, video, audio: veioAudio, superficie, avisos: avisosDaCaptura(incluirAudio, veioAudio, superficie, cap) };
	}

	/** Para todas as faixas (stop() não dispara "ended"). Idempotente; também cancela um seletor aberto. */
	parar(): void {
		this.geracao++;
		const s = this.stream;
		this.stream = null;
		if (s) for (const t of s.getTracks()) t.stop();
	}

	private traduzirErro(e: unknown): ResultadoCaptura {
		switch (nomeDoErro(e)) {
			case 'NotAllowedError':
				// Cancelou o seletor (ou negou a permissão): não é erro para assustar ninguém.
				return { tipo: 'cancelado' };
			case 'InvalidStateError':
				return { tipo: 'erro', codigo: 'clique_de_novo' };
			case 'NotReadableError':
				return { tipo: 'erro', codigo: 'ilegivel' };
			case 'NotFoundError':
				return { tipo: 'erro', codigo: 'sem_tela' };
			case 'NotSupportedError':
				return { tipo: 'sem_suporte' };
			default:
				return { tipo: 'erro', codigo: 'desconhecido' };
		}
	}
}
