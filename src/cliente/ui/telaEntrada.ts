// Tela de entrada: logo, nick (salvo no navegador) e código opcional do servidor.
import { NICK_MAX, normalizarNick } from '../../compartilhado/protocolo';
import { el } from './dom';

const CHAVE_NICK = 'pragas-telas:nick';
const CHAVE_CODIGO = 'pragas-telas:codigo';

export type TelaEntrada = {
	raiz: HTMLElement;
	/** Mostra uma mensagem de status (ou de erro). */
	status(texto: string, erro?: boolean): void;
	ocupado(sim: boolean): void;
	/** Mostra para qual sala o link direto vai levar (ou esconde, com null). */
	destino(nomeSala: string | null): void;
	/** O servidor recusou o código: esquece o salvo, limpa o campo e põe o foco nele. */
	codigoRecusado(): void;
};

function ler(chave: string): string {
	try {
		return localStorage.getItem(chave) ?? '';
	} catch {
		return '';
	}
}

function gravar(chave: string, valor: string): void {
	try {
		if (valor) localStorage.setItem(chave, valor);
		else localStorage.removeItem(chave);
	} catch {
		// Navegação privada sem storage: segue sem salvar.
	}
}

export const lerNickSalvo = (): string => ler(CHAVE_NICK);

/** Lembra o código no navegador. Chamado só depois que o servidor aceitou (bem_vindo). */
export const salvarCodigo = (codigo: string): void => gravar(CHAVE_CODIGO, codigo);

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
	inputCodigo.value = ler(CHAVE_CODIGO);

	const botao = el('button', { type: 'submit', class: 'botao botao-primario' }, 'Entrar');
	const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
	const destino = el('p', { class: 'destino', hidden: '' });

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
		gravar(CHAVE_NICK, nick);
		aoEntrar(nick, inputCodigo.value);
	});

	const cartao = el(
		'section',
		{ class: 'cartao entrada', 'aria-labelledby': 'titulo-app' },
		el('img', { class: 'logo logo-grande', src: '/logo-256.png', width: '128', height: '128', alt: 'Logo do Pragas Club: rato de óculos escuros e cachecol roxo' }),
		el('h1', { class: 'titulo', id: 'titulo-app' }, 'Pragas Telas'),
		el('p', { class: 'subtitulo' }, 'As telas do Pragas Club'),
		el('div', { class: 'detalhe-dourado', 'aria-hidden': 'true' }),
		destino,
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
		destino(nomeSala) {
			destino.hidden = nomeSala === null;
			destino.replaceChildren(...(nomeSala ? ['Você vai entrar direto na ', el('strong', {}, nomeSala)] : []));
		},
		ocupado(sim) {
			botao.disabled = sim;
			botao.textContent = sim ? 'Conectando…' : 'Entrar';
		},
		codigoRecusado() {
			gravar(CHAVE_CODIGO, '');
			inputCodigo.value = '';
			inputCodigo.focus();
		},
	};

	setTimeout(() => inputNick.focus(), 0);
	return tela;
}
