// Tela da sala: nome, quem está nela, botão "Sair" e áreas reservadas para as telas (etapa 4).
// Nicks SEMPRE como texto (via el/append), nunca innerHTML.
import { LIMITE_POR_SALA, type Membro, type SalaLobby } from '../../compartilhado/protocolo';
import { el, iconeSom } from './dom';
import { itemMembro } from './telaLobby';

export type TelaSala = {
	raiz: HTMLElement;
	atualizar(sala: SalaLobby, meuId: string): void;
};

/** Área reservada para a tela de um membro. Na etapa 4 vira o vídeo. */
export function areaTela(m: Membro, meuId: string): HTMLElement {
	const eu = m.id === meuId;
	return el(
		'figure',
		{ class: `area-tela${m.ao_vivo ? ' area-tela-ao-vivo' : ''}`, 'data-membro': m.id },
		el(
			'div',
			{ class: 'area-tela-vazia' },
			el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
			el('span', {}, eu ? 'Sua tela aparece aqui quando você compartilhar' : 'Sem transmissão'),
		),
		el(
			'figcaption',
			{ class: 'area-tela-legenda' },
			el('span', { class: 'membro-nick' }, m.nick),
			eu && el('span', { class: 'voce' }, '(você)'),
			m.ao_vivo && el('span', { class: 'selo-ao-vivo' }, 'AO VIVO', m.audio && iconeSom()),
		),
	);
}

export function criarTelaSala(aoSair: () => void): TelaSala {
	const titulo = el('h1', { class: 'titulo' });
	const contagem = el('span', { class: 'sala-contagem' });
	const grade = el('section', { class: 'grade-telas', 'aria-label': 'Telas da sala' });
	const lista = el('ul', { class: 'lista-membros' });
	const botaoSair = el('button', { type: 'button', class: 'botao' }, 'Sair da sala');
	botaoSair.addEventListener('click', aoSair);

	const raiz = el(
		'div',
		{ class: 'tela-sala' },
		el(
			'header',
			{ class: 'topo' },
			el('img', { class: 'logo logo-topo', src: '/logo-256.png', alt: 'Pragas Club', width: '56', height: '56' }),
			el('div', { class: 'topo-titulo' }, titulo, el('p', { class: 'subtitulo-topo' }, 'Compartilhar tela chega na próxima etapa')),
			botaoSair,
		),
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

	return {
		raiz,
		atualizar(sala, meuId) {
			titulo.textContent = sala.nome;
			document.title = `${sala.nome} · Pragas Telas`;
			const qtd = sala.membros.length;
			contagem.textContent = `${qtd}/${LIMITE_POR_SALA}`;
			contagem.setAttribute('aria-label', `${qtd} de ${LIMITE_POR_SALA} pessoas`);
			// Eu primeiro, depois os outros na ordem do servidor.
			const ordenados = [...sala.membros].sort((a, b) => Number(b.id === meuId) - Number(a.id === meuId));
			grade.replaceChildren(...ordenados.map((m) => areaTela(m, meuId)));
			lista.replaceChildren(...sala.membros.map((m) => itemMembro(m, meuId)));
		},
	};
}
