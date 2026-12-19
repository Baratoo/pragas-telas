// Tela do lobby: logo no topo, as 4 salas em cartões e a lista "No lobby".
// Nicks SEMPRE como texto (via el/append ou textContent), nunca innerHTML.
import { LIMITE_POR_SALA, type Membro, type MsgLobby, type PessoaNoLobby, type SalaLobby } from '../../compartilhado/protocolo';
import { el, iconeSom } from './dom';

export type TelaLobby = {
	raiz: HTMLElement;
	atualizar(lobby: MsgLobby, meuId: string): void;
};

/** Procura o próprio nick (já com sufixo, se houver) no lobby. */
export function meuNick(lobby: MsgLobby, meuId: string): string | null {
	for (const p of lobby.no_lobby) if (p.id === meuId) return p.nick;
	for (const s of lobby.salas) for (const m of s.membros) if (m.id === meuId) return m.nick;
	return null;
}

export function itemMembro(m: Membro, meuId: string): HTMLLIElement {
	return el(
		'li',
		{ class: 'membro' },
		el('span', { class: 'membro-nick' }, m.nick),
		m.id === meuId && el('span', { class: 'voce' }, '(você)'),
		m.ao_vivo && el('span', { class: 'selo-ao-vivo' }, 'AO VIVO', m.audio && iconeSom()),
	);
}

export function itemNoLobby(p: PessoaNoLobby, meuId: string): HTMLLIElement {
	return el('li', { class: 'membro' }, el('span', { class: 'membro-nick' }, p.nick), p.id === meuId && el('span', { class: 'voce' }, '(você)'));
}

/** A UI só reflete o limite (o servidor é quem valida). */
export function salaCheia(sala: SalaLobby): boolean {
	return sala.membros.length >= LIMITE_POR_SALA;
}

export function cartaoSala(sala: SalaLobby, meuId: string, aoEntrar: (sala: SalaLobby['id']) => void = () => {}): HTMLElement {
	const qtd = sala.membros.length;
	const aoVivo = sala.membros.filter((m) => m.ao_vivo).length;
	const cheia = salaCheia(sala);
	const botao = el(
		'button',
		{
			type: 'button',
			class: 'botao botao-primario sala-entrar',
			'aria-label': cheia ? `${sala.nome} está cheia` : `Entrar na ${sala.nome}`,
			...(cheia ? { disabled: '' } : {}),
		},
		cheia ? 'Sala cheia' : 'Entrar',
	);
	botao.addEventListener('click', () => aoEntrar(sala.id));
	return el(
		'article',
		{ class: `cartao sala${aoVivo > 0 ? ' sala-ao-vivo' : ''}`, 'aria-labelledby': `titulo-${sala.id}` },
		el(
			'header',
			{ class: 'sala-topo' },
			el('h2', { class: 'sala-nome', id: `titulo-${sala.id}` }, sala.nome),
			el('span', { class: 'sala-contagem', 'aria-label': `${qtd} de ${LIMITE_POR_SALA} pessoas` }, `${qtd}/${LIMITE_POR_SALA}`),
		),
		qtd === 0
			? el('p', { class: 'sala-vazia' }, 'Ninguém aqui ainda')
			: el('ul', { class: 'lista-membros' }, ...sala.membros.map((m) => itemMembro(m, meuId))),
		botao,
	);
}

export function criarTelaLobby(aoEntrar: (sala: SalaLobby['id']) => void): TelaLobby {
	const voce = el('span', { class: 'topo-voce' });
	const grade = el('section', { class: 'grade-salas', 'aria-label': 'Salas' });
	const contagemLobby = el('span', { class: 'sala-contagem' });
	const listaLobby = el('ul', { class: 'lista-membros' });

	const raiz = el(
		'div',
		{ class: 'tela-lobby' },
		el(
			'header',
			{ class: 'topo' },
			el('img', { class: 'logo logo-topo', src: '/logo-256.png', alt: 'Pragas Club', width: '56', height: '56' }),
			el('div', { class: 'topo-titulo' }, el('h1', { class: 'titulo' }, 'Pragas Telas'), el('p', { class: 'subtitulo-topo' }, 'Escolha uma sala')),
			voce,
		),
		el(
			'div',
			{ class: 'lobby-corpo' },
			grade,
			el(
				'aside',
				{ class: 'cartao no-lobby', 'aria-labelledby': 'titulo-no-lobby' },
				el('header', { class: 'sala-topo' }, el('h2', { class: 'sala-nome', id: 'titulo-no-lobby' }, 'No lobby'), contagemLobby),
				listaLobby,
			),
		),
	);

	return {
		raiz,
		atualizar(lobby, meuId) {
			const nick = meuNick(lobby, meuId);
			voce.replaceChildren(...(nick ? ['Você: ', el('strong', {}, nick)] : []));
			document.title = 'Pragas Telas';
			grade.replaceChildren(...lobby.salas.map((s) => cartaoSala(s, meuId, aoEntrar)));
			contagemLobby.textContent = String(lobby.no_lobby.length);
			listaLobby.replaceChildren(
				...(lobby.no_lobby.length === 0
					? [el('li', { class: 'sala-vazia' }, 'Todo mundo está em alguma sala')]
					: lobby.no_lobby.map((p) => itemNoLobby(p, meuId))),
			);
		},
	};
}
