// Tela da sala: nome, quem está nela, "Sair", compartilhar a própria tela e as áreas das telas.
// Nicks SEMPRE como texto (via el/append), nunca innerHTML.
import { LIMITE_POR_SALA, type Membro, type SalaLobby } from '../../compartilhado/protocolo';
import type { Capacidade } from '../captura';
import { el, iconeSom } from './dom';
import { itemMembro } from './telaLobby';

export type AcoesSala = {
	aoSair(): void;
	/** Chamado DIRETO do clique (getDisplayMedia exige ativação do usuário). */
	aoCompartilhar(incluirAudio: boolean): void;
	aoParar(): void;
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

/** Área da tela de um membro. Para mim, com `miniatura`, mostra o vídeo local. */
export function areaTela(m: Membro, meuId: string, miniatura: HTMLVideoElement | null = null): HTMLElement {
	const eu = m.id === meuId;
	const conteudo =
		eu && miniatura
			? miniatura
			: el(
					'div',
					{ class: 'area-tela-vazia' },
					el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
					el('span', {}, eu ? 'Sua tela aparece aqui quando você compartilhar' : m.ao_vivo ? 'Ao vivo · assistir chega na próxima etapa' : 'Sem transmissão'),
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
		),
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

	function desenharGrade(): void {
		if (!ultimo) return;
		const { sala, meuId } = ultimo;
		// Eu primeiro, depois os outros na ordem do servidor.
		const ordenados = [...sala.membros].sort((a, b) => Number(b.id === meuId) - Number(a.id === meuId));
		grade.replaceChildren(...ordenados.map((m) => areaTela(m, meuId, miniatura)));
		// Mover o <video> no DOM pode pausá-lo: garante que continua rodando.
		if (miniatura?.paused) miniatura.play().catch(() => {});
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
	};
}
