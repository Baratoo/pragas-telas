// Tela da sala: nome, quem está nela, "Sair", compartilhar a própria tela e as áreas das telas.
// Nicks SEMPRE como texto (via el/append), nunca innerHTML.
import { LIMITE_POR_SALA, type Membro, type SalaLobby } from '../../compartilhado/protocolo';
import type { Capacidade } from '../captura';
import type { EstadoAssistir } from '../rtc/transporte';
import { el, iconeSom } from './dom';
import { itemMembro } from './telaLobby';

export type AcoesSala = {
	aoSair(): void;
	/** Chamado DIRETO do clique (getDisplayMedia exige ativação do usuário). */
	aoCompartilhar(incluirAudio: boolean): void;
	aoParar(): void;
	/** Clique em "Assistir" (ou "Tentar de novo"). */
	aoAssistir(alvo: string): void;
	aoPararAssistir(alvo: string): void;
};

export type TelaSala = {
	raiz: HTMLElement;
	atualizar(sala: SalaLobby, meuId: string): void;
	/** Liga/desliga o modo "compartilhando": miniatura local (sempre muda), faixa e avisos. */
	compartilhando(faixaVideo: MediaStreamTrack | null, avisos?: readonly string[]): void;
	/** Mensagem discreta junto do botão (cancelou, erro etc.). Vazio apaga. */
	status(texto: string): void;
	/** Seletor de tela aberto: evita clique duplo. */
	ocupado(sim: boolean): void;
	/** Estado de uma tela que assisto; `null` remove (parei de assistir). */
	estadoAssistir(alvo: string, estado: EstadoAssistir | null): void;
	/** Mídia recebida de `alvo`: vai para o <video> dele. */
	midiaAssistir(alvo: string, stream: MediaStream): void;
};

/**
 * Miniatura da própria tela. SEMPRE MUDA: recebe só a faixa de VÍDEO (o elemento nem tem
 * áudio para tocar) e ainda fica com muted = true. Assim ninguém ouve a si mesmo.
 */
export function miniaturaLocal(faixaVideo: MediaStreamTrack): HTMLVideoElement {
	const video = el('video', { class: 'area-tela-video', autoplay: '', playsinline: '', muted: '', 'aria-label': 'Sua tela' });
	video.muted = true;
	video.volume = 0;
	video.srcObject = new MediaStream([faixaVideo]);
	return video;
}

/**
 * Área da tela de um membro.
 * - Para mim, com `miniatura`, mostra o vídeo local (mudo).
 * - Para os outros, `extra.conteudo` substitui o placeholder (vídeo que estou assistindo,
 *   ou o botão "Assistir") e `extra.acao` vai na legenda ("Parar de assistir").
 */
export function areaTela(
	m: Membro,
	meuId: string,
	miniatura: HTMLVideoElement | null = null,
	extra: { conteudo?: Node; acao?: Node } = {},
): HTMLElement {
	const eu = m.id === meuId;
	const conteudo =
		eu && miniatura
			? miniatura
			: !eu && extra.conteudo
				? extra.conteudo
				: el(
						'div',
						{ class: 'area-tela-vazia' },
						el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
						el('span', {}, eu ? 'Sua tela aparece aqui quando você compartilhar' : 'Sem transmissão'),
					);
	return el(
		'figure',
		{ class: `area-tela${m.ao_vivo ? ' area-tela-ao-vivo' : ''}`, 'data-membro': m.id },
		conteudo,
		el(
			'figcaption',
			{ class: 'area-tela-legenda' },
			el('span', { class: 'membro-nick' }, m.nick),
			eu && el('span', { class: 'voce' }, '(você)'),
			m.ao_vivo && el('span', { class: 'selo-ao-vivo' }, 'AO VIVO', m.audio && iconeSom()),
			!eu && extra.acao,
		),
	);
}

const TEXTO_ESTADO: Record<EstadoAssistir, string> = {
	conectando: 'Conectando…',
	ao_vivo: 'Ao vivo',
	falhou: 'Falhou',
};

/** Uma tela que estou assistindo: o <video> sobrevive aos redesenhos da grade. */
type Visao = {
	palco: HTMLElement;
	video: HTMLVideoElement;
	rotulo: HTMLElement;
	botaoSom: HTMLButtonElement;
	botaoTentar: HTMLButtonElement;
	botaoParar: HTMLButtonElement;
};

/**
 * Toca o vídeo recebido COM som. Se o navegador bloquear o autoplay com som
 * (NotAllowedError), toca mudo e mostra "Clique para ativar o som".
 */
export function tocarComSom(video: HTMLVideoElement, botaoSom: Pick<HTMLElement, 'hidden'>): Promise<void> {
	video.muted = false;
	return video.play().then(
		() => {
			botaoSom.hidden = true;
		},
		(erro: unknown) => {
			if ((erro as { name?: string })?.name !== 'NotAllowedError') return;
			video.muted = true;
			botaoSom.hidden = false;
			return video.play().catch(() => {});
		},
	);
}

export function criarTelaSala(acoes: AcoesSala, cap: Capacidade): TelaSala {
	const titulo = el('h1', { class: 'titulo' });
	const contagem = el('span', { class: 'sala-contagem' });
	const grade = el('section', { class: 'grade-telas', 'aria-label': 'Telas da sala' });
	const lista = el('ul', { class: 'lista-membros' });
	const botaoSair = el('button', { type: 'button', class: 'botao' }, 'Sair da sala');
	botaoSair.addEventListener('click', () => acoes.aoSair());

	// ---------- controles de compartilhar ----------
	const botaoCompartilhar = el('button', { type: 'button', class: 'botao botao-primario' }, 'Compartilhar tela');
	const caixaAudio = el('input', { type: 'checkbox', id: 'incluir-audio' });
	caixaAudio.checked = cap.audio;
	caixaAudio.disabled = !cap.audio;
	const statusCaptura = el('p', { class: 'status status-captura', role: 'status' });
	botaoCompartilhar.addEventListener('click', () => acoes.aoCompartilhar(caixaAudio.checked));
	const linhaCompartilhar = el(
		'div',
		{ class: 'compartilhar-linha' },
		botaoCompartilhar,
		el('label', { class: 'caixa', for: 'incluir-audio' }, caixaAudio, 'Incluir áudio'),
	);

	const controles = cap.tela
		? el(
				'div',
				{ class: 'compartilhar' },
				linhaCompartilhar,
				!cap.audio && el('p', { class: 'discreto' }, 'Compartilhar com áudio só funciona no Chrome/Edge do computador.'),
				statusCaptura,
			)
		: el('div', { class: 'compartilhar' }, el('p', { class: 'discreto' }, 'Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros.'));

	// ---------- faixa fixa "Você está compartilhando" ----------
	const seloFaixa = el('span', { class: 'selo-ao-vivo' }, 'AO VIVO');
	const listaAvisos = el('ul', { class: 'faixa-avisos' });
	const botaoParar = el('button', { type: 'button', class: 'botao botao-parar botao-grande' }, 'Parar');
	botaoParar.addEventListener('click', () => acoes.aoParar());
	const faixa = el(
		'div',
		{ class: 'faixa-compartilhando', role: 'region', 'aria-label': 'Você está compartilhando' },
		el('div', { class: 'faixa-texto' }, el('strong', {}, 'Você está compartilhando'), seloFaixa, listaAvisos),
		botaoParar,
	);
	faixa.hidden = true;

	const raiz = el(
		'div',
		{ class: 'tela-sala' },
		faixa,
		el(
			'header',
			{ class: 'topo' },
			el('img', { class: 'logo logo-topo', src: '/logo-256.png', alt: 'Pragas Club', width: '56', height: '56' }),
			el('div', { class: 'topo-titulo' }, titulo),
			botaoSair,
		),
		controles,
		el(
			'div',
			{ class: 'sala-corpo' },
			grade,
			el(
				'aside',
				{ class: 'cartao no-lobby', 'aria-labelledby': 'titulo-na-sala' },
				el('header', { class: 'sala-topo' }, el('h2', { class: 'sala-nome', id: 'titulo-na-sala' }, 'Na sala'), contagem),
				lista,
			),
		),
	);

	let miniatura: HTMLVideoElement | null = null;
	let ultimo: { sala: SalaLobby; meuId: string } | null = null;
	const visoes = new Map<string, Visao>();

	function criarVisao(alvo: string): Visao {
		const video = el('video', { class: 'area-tela-video', autoplay: '', playsinline: '' });
		video.playsInline = true; // no iPhone, toca dentro da página (sem abrir em tela cheia)
		const rotulo = el('span', { class: 'estado-assistir', role: 'status' });
		const botaoSom = el('button', { type: 'button', class: 'botao botao-primario botao-som' }, 'Clique para ativar o som');
		botaoSom.hidden = true;
		botaoSom.addEventListener('click', () => {
			video.muted = false;
			video.play().then(
				() => (botaoSom.hidden = true),
				() => {},
			);
		});
		const botaoTentar = el('button', { type: 'button', class: 'botao' }, 'Tentar de novo');
		botaoTentar.addEventListener('click', () => acoes.aoAssistir(alvo));
		const botaoParar = el('button', { type: 'button', class: 'botao botao-pequeno' }, 'Parar de assistir');
		botaoParar.addEventListener('click', () => acoes.aoPararAssistir(alvo));
		const palco = el('div', { class: 'palco' }, video, rotulo, el('div', { class: 'palco-acoes' }, botaoSom, botaoTentar));
		return { palco, video, rotulo, botaoSom, botaoTentar, botaoParar };
	}

	function botaoAssistir(alvo: string): HTMLElement {
		const b = el('button', { type: 'button', class: 'botao botao-primario' }, 'Assistir');
		b.addEventListener('click', () => acoes.aoAssistir(alvo));
		return el(
			'div',
			{ class: 'area-tela-vazia' },
			el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
			b,
		);
	}

	function desenharGrade(): void {
		if (!ultimo) return;
		const { sala, meuId } = ultimo;
		// Eu primeiro, depois os outros na ordem do servidor.
		const ordenados = [...sala.membros].sort((a, b) => Number(b.id === meuId) - Number(a.id === meuId));
		grade.replaceChildren(
			...ordenados.map((m) => {
				const v = visoes.get(m.id);
				if (v) return areaTela(m, meuId, miniatura, { conteudo: v.palco, acao: v.botaoParar });
				if (m.ao_vivo && m.id !== meuId) return areaTela(m, meuId, miniatura, { conteudo: botaoAssistir(m.id) });
				return areaTela(m, meuId, miniatura);
			}),
		);
		// Mover um <video> no DOM pode pausá-lo: garante que continuam rodando.
		if (miniatura?.paused) miniatura.play().catch(() => {});
		for (const v of visoes.values()) if (v.video.srcObject && v.video.paused) v.video.play().catch(() => {});
	}

	return {
		raiz,
		atualizar(sala, meuId) {
			ultimo = { sala, meuId };
			titulo.textContent = sala.nome;
			document.title = `${sala.nome} · Pragas Telas`;
			const qtd = sala.membros.length;
			contagem.textContent = `${qtd}/${LIMITE_POR_SALA}`;
			contagem.setAttribute('aria-label', `${qtd} de ${LIMITE_POR_SALA} pessoas`);
			lista.replaceChildren(...sala.membros.map((m) => itemMembro(m, meuId)));
			// O selo da faixa segue o que o SERVIDOR diz (ícone de som quando há áudio).
			const eu = sala.membros.find((m) => m.id === meuId);
			seloFaixa.replaceChildren('AO VIVO', ...(eu?.audio ? [iconeSom()] : []));
			desenharGrade();
		},
		compartilhando(faixaVideo, avisos = []) {
			if (miniatura) miniatura.srcObject = null;
			miniatura = faixaVideo ? miniaturaLocal(faixaVideo) : null;
			faixa.hidden = !faixaVideo;
			linhaCompartilhar.hidden = !!faixaVideo;
			listaAvisos.replaceChildren(...avisos.map((a) => el('li', {}, a)));
			if (faixaVideo) statusCaptura.textContent = '';
			desenharGrade();
		},
		status(texto) {
			statusCaptura.textContent = texto;
		},
		ocupado(sim) {
			botaoCompartilhar.disabled = sim;
			botaoCompartilhar.textContent = sim ? 'Escolha a tela…' : 'Compartilhar tela';
		},
		estadoAssistir(alvo, estado) {
			let v = visoes.get(alvo);
			if (estado === null) {
				if (v) v.video.srcObject = null;
				visoes.delete(alvo);
				desenharGrade();
				return;
			}
			if (!v) {
				v = criarVisao(alvo);
				visoes.set(alvo, v);
			}
			v.rotulo.textContent = TEXTO_ESTADO[estado];
			v.rotulo.className = `estado-assistir estado-${estado}`;
			v.botaoTentar.hidden = estado !== 'falhou';
			if (estado !== 'ao_vivo') {
				v.botaoSom.hidden = true;
				if (estado === 'falhou') v.video.srcObject = null;
			}
			desenharGrade();
		},
		midiaAssistir(alvo, stream) {
			const v = visoes.get(alvo);
			if (!v || v.video.srcObject === stream) return;
			v.video.srcObject = stream;
			void tocarComSom(v.video, v.botaoSom);
		},
	};
}
