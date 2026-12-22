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
	/** Só o fps. NUNCA pedir largura ou altura aqui, porque restringir a captura borra a imagem (regressão da etapa 7). */
	video: { frameRate: { ideal: 60 } };
	audio: false | { suppressLocalAudioPlayback: false; restrictOwnAudio?: true };
	/** Só o áudio da janela escolhida (sem a call). Ausente quando o navegador não conhece a opção. */
	windowAudio?: 'window' | 'exclude';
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

/** Recursos de áudio que nem todo navegador tem (ver detectarSuporteAudio). */
export type SuporteAudio = { windowAudio: boolean; restrictOwnAudio: boolean };
export const SEM_SUPORTE_AUDIO: SuporteAudio = { windowAudio: false, restrictOwnAudio: false };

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

/**
 * Descobre os recursos de áudio, sem abrir o seletor. Chame ao carregar a página, fora de clique.
 * - restrictOwnAudio é uma restrição: aparece em getSupportedConstraints().
 * - windowAudio é uma OPÇÃO do getDisplayMedia: não aparece lá. O navegador lê só as opções que
 *   conhece, então um getter mostra se ela existe. `video: false` faz a chamada ser sempre recusada.
 */
export function detectarSuporteAudio(md: DispositivosMidia | undefined): SuporteAudio {
	const suporte = { ...SEM_SUPORTE_AUDIO };
	try {
		suporte.restrictOwnAudio = md?.getSupportedConstraints?.().restrictOwnAudio === true;
		const sonda = {
			video: false,
			get windowAudio() {
				suporte.windowAudio = true;
				return undefined;
			},
		};
		md?.getDisplayMedia?.(sonda as unknown as OpcoesCaptura).then(
			(s) => s.getTracks().forEach((t) => t.stop()),
			() => {}, // recusa esperada
		);
	} catch {
		// sem suporte: segue o comportamento antigo
	}
	return suporte;
}

/**
 * Opções da captura. Com áudio: só o da transmissão, tocando normalmente para quem compartilha.
 * windowAudio e systemAudio andam juntos: nunca "exclude" com "include".
 * O fps pedido é sempre 60 (o limite de cada preset é do emissor), para trocar de preset sem recapturar.
 */
export function opcoesCaptura(incluirAudio: boolean, suporte: SuporteAudio = SEM_SUPORTE_AUDIO): OpcoesCaptura {
	return {
		video: { frameRate: { ideal: 60 } },
		// suppressLocalAudioPlayback: false = quem compartilha continua ouvindo o som da aba.
		// restrictOwnAudio: tira da captura o som tocado por esta própria página.
		audio: incluirAudio ? { suppressLocalAudioPlayback: false, ...(suporte.restrictOwnAudio && { restrictOwnAudio: true as const }) } : false,
		...(suporte.windowAudio && { windowAudio: incluirAudio ? ('window' as const) : ('exclude' as const) }),
		systemAudio: incluirAudio ? 'include' : 'exclude',
		selfBrowserSurface: 'exclude',
		surfaceSwitching: 'include',
		monitorTypeSurfaces: 'include',
	};
}

/**
 * De onde vem o som da transmissão (seletor "Áudio"):
 * - nenhum: só vídeo;
 * - navegador: o áudio do getDisplayMedia (o comportamento de antes do auxiliar);
 * - auxiliar: o som do PC menos o Discord, vindo do auxiliar nativo; o getDisplayMedia vai com audio:false.
 */
export type FonteAudio = 'auto' | 'navegador' | 'nenhum';

/**
 * A preferência ao abrir a sala. Padrão: "auto" (auxiliar se disponível, senão o áudio do navegador).
 * "navegador" e "nenhum" só existem se a pessoa escolheu em "Avançado". Chave nova de propósito: a antiga
 * (`pragas-telas:fonte-audio`) era gravada sozinha em toda visita e prenderia todo mundo em "navegador".
 */
export function fonteInicial(salva: string | null): FonteAudio {
	return salva === 'navegador' || salva === 'nenhum' ? salva : 'auto';
}

export type PlanoAudio = {
	/** Pede áudio ao getDisplayMedia. */
	pedirAudioNavegador: boolean;
	/** Junta a trilha do auxiliar ao vídeo. */
	usarAuxiliar: boolean;
};

/**
 * Decide, no clique, o que pedir. Automático: o auxiliar quando ele está conectado ou instalado (o site abre
 * pelo pragas://); senão, o áudio do navegador, como antes (FALLBACK OBRIGATÓRIO).
 */
export function planoDeAudio(fonte: FonteAudio, auxiliarDisponivel: boolean, cap: Capacidade): PlanoAudio {
	if (fonte === 'auto' && auxiliarDisponivel) return { pedirAudioNavegador: false, usarAuxiliar: true };
	if (fonte === 'nenhum') return { pedirAudioNavegador: false, usarAuxiliar: false };
	return { pedirAudioNavegador: cap.audio, usarAuxiliar: false };
}

/** O auxiliar só existe para Windows (pelo sistema, não pelo navegador: Chrome, Edge, Opera... servem). */
export function ehWindows(nav: { userAgent: string; userAgentData?: { platform?: string } }): boolean {
	return nav.userAgentData?.platform === 'Windows' || /Windows NT/.test(nav.userAgent);
}

/**
 * No clique de Compartilhar: baixa o auxiliar sozinho? Só no automático, no Windows, com o arquivo publicado,
 * sem auxiliar disponível e só UMA vez por navegador (depois, os 3 passos ficam no painel com o botão).
 */
export function deveBaixarAuxiliar(c: { fonte: FonteAudio; disponivel: boolean; windows: boolean; publicado: boolean; jaBaixou: boolean }): boolean {
	return c.fonte === 'auto' && c.windows && c.publicado && !c.disponivel && !c.jaBaixou;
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
	private readonly suporte: SuporteAudio;

	constructor(md: DispositivosMidia | undefined, suporte: SuporteAudio = SEM_SUPORTE_AUDIO) {
		this.md = md;
		this.suporte = suporte;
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
			stream = await this.pedirTela(this.md.getDisplayMedia.bind(this.md), pedirAudio);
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
		const cfgVideo = video.getSettings();
		const superficie = cfgVideo.displaySurface;
		// Diagnóstico do eco (F12 → Console).
		console.info('[audio]', { superficie, temAudio: veioAudio, video: cfgVideo, audio: stream.getAudioTracks()[0]?.getSettings() ?? null, suporte: this.suporte });

		this.stream = stream;
		video.addEventListener('ended', () => {
			if (this.stream !== stream) return;
			this.parar();
			this.aoTerminar?.();
		});

		return { tipo: 'ok', stream, video, audio: veioAudio, superficie, avisos: avisosDaCaptura(incluirAudio, veioAudio, superficie, cap) };
	}

	/**
	 * Um navegador pode conhecer windowAudio e recusar o valor "window". O TypeError vem antes de o
	 * seletor abrir, ainda dentro do clique: tenta uma vez com as opções antigas.
	 */
	private async pedirTela(abrir: (o: OpcoesCaptura) => Promise<MediaStream>, audio: boolean): Promise<MediaStream> {
		try {
			return await abrir(opcoesCaptura(audio, this.suporte));
		} catch (e) {
			const usouNovas = this.suporte.windowAudio || this.suporte.restrictOwnAudio;
			if (!usouNovas || nomeDoErro(e) !== 'TypeError') throw e;
			console.info('[audio] opções novas recusadas; usando as antigas');
			return await abrir(opcoesCaptura(audio));
		}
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
