// Tela de entrada: logo, nick (salvo no navegador) e código opcional do servidor.
import { NICK_MAX, normalizarNick } from '../../compartilhado/protocolo';
import { el } from './dom';

const CHAVE_NICK = 'pragas-telas:nick';

export type TelaEntrada = {
	raiz: HTMLElement;
	/** Mostra uma mensagem de status (ou de erro). */
	status(texto: string, erro?: boolean): void;
	/** Troca o formulário pelo aviso de conectado. */
	conectado(nick: string, id: string): void;
	ocupado(sim: boolean): void;
};

export function lerNickSalvo(): string {
	try {
		return localStorage.getItem(CHAVE_NICK) ?? '';
	} catch {
		return '';
	}
}

function salvarNick(nick: string): void {
	try {
		localStorage.setItem(CHAVE_NICK, nick);
	} catch {
		// Navegação privada sem storage: segue sem salvar.
	}
}

export function criarTelaEntrada(aoEntrar: (nick: string, codigo: string) => void): TelaEntrada {
	const inputNick = el('input', {
		type: 'text',
		name: 'nick',
		maxlength: String(NICK_MAX),
		autocomplete: 'nickname',
		placeholder: 'Ex.: RatoDeÓculos',
		required: '',
	});
	inputNick.value = lerNickSalvo();

	const inputCodigo = el('input', {
		type: 'password',
		name: 'codigo',
		autocomplete: 'off',
		placeholder: 'Deixe vazio se não houver',
	});

	const botao = el('button', { type: 'submit', class: 'botao botao-primario' }, 'Entrar');
	const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });

	const formulario = el(
		'form',
		{ class: 'formulario', novalidate: '' },
		el('label', { class: 'campo' }, el('span', {}, 'Seu nick'), inputNick),
		el('label', { class: 'campo' }, el('span', {}, 'Código do servidor'), inputCodigo),
		botao,
	);

	formulario.addEventListener('submit', (e) => {
		e.preventDefault();
		const nick = normalizarNick(inputNick.value);
		if (!nick) {
			tela.status(`Digite um nick de 1 a ${NICK_MAX} caracteres.`, true);
			inputNick.focus();
			return;
		}
		salvarNick(nick);
		aoEntrar(nick, inputCodigo.value);
	});

	const cartao = el(
		'section',
		{ class: 'cartao entrada', 'aria-labelledby': 'titulo-app' },
		el('img', { class: 'logo logo-grande', src: '/pragas-logo.png', alt: 'Logo do Pragas Club: rato de óculos escuros e cachecol roxo' }),
		el('h1', { class: 'titulo', id: 'titulo-app' }, 'Pragas Telas'),
		el('p', { class: 'subtitulo' }, 'As telas do Pragas Club'),
		el('div', { class: 'detalhe-dourado', 'aria-hidden': 'true' }),
		formulario,
		status,
	);

	const raiz = el('div', { class: 'tela-entrada' }, cartao);

	const tela: TelaEntrada = {
		raiz,
		status(texto, erro = false) {
			status.textContent = texto;
			status.classList.toggle('status-erro', erro);
		},
		ocupado(sim) {
			botao.disabled = sim;
			botao.textContent = sim ? 'Conectando…' : 'Entrar';
		},
		conectado(nick, id) {
			const aviso = el(
				'div',
				{ class: 'conectado' },
				el('p', {}, 'Conectado como ', el('strong', {}, nick)),
				el('p', { class: 'discreto' }, `id ${id.slice(0, 8)} · o lobby chega na próxima etapa`),
			);
			formulario.replaceWith(aviso);
			tela.status('');
		},
	};

	setTimeout(() => inputNick.focus(), 0);
	return tela;
}
