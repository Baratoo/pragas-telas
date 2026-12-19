// Ponto de entrada do front: tela de entrada → lobby ⇄ sala.
// A tela exibida segue o estado do SERVIDOR (em que sala o lobby diz que estou).
// O hash (#/sala/2) acompanha a sala atual e também serve de link direto.
import './ui/tema.css';
import './ui/estilo.css';
import type { IdSala, MsgLobby } from '../compartilhado/protocolo';
import { Conexao } from './conexao';
import { nomeDaSala, rotaDaSala, salaDaRota } from './rotas';
import { avisar } from './ui/aviso';
import { criarTelaEntrada } from './ui/telaEntrada';
import { criarTelaLobby } from './ui/telaLobby';
import { criarTelaSala } from './ui/telaSala';
import { TEXTO_CONEXAO_CAIU, TEXTO_ERRO, TEXTO_SEM_CONEXAO } from './ui/textos';

const app = document.getElementById('app')!;
const conexao = new Conexao();

let meuId: string | null = null;
let ultimoLobby: MsgLobby | null = null;
/** Sala que pedi para entrar e o servidor ainda não confirmou. */
let pendente: IdSala | null = null;

// ---------- telas ----------

const entrada = criarTelaEntrada(async (nick, codigo) => {
	entrada.ocupado(true);
	entrada.status('');
	try {
		await conexao.conectar();
	} catch {
		entrada.ocupado(false);
		entrada.status(TEXTO_SEM_CONEXAO, true);
		return;
	}
	conexao.enviar(codigo ? { tipo: 'hello', nick, codigo } : { tipo: 'hello', nick });
});

const lobby = criarTelaLobby((sala) => pedirSala(sala));
const sala = criarTelaSala(() => {
	pendente = null;
	conexao.enviar({ tipo: 'sair' });
});

function mostrar(raiz: HTMLElement): void {
	if (raiz.parentNode !== app) app.replaceChildren(raiz);
}

function minhaSala(l: MsgLobby): IdSala | null {
	return l.salas.find((s) => s.membros.some((m) => m.id === meuId))?.id ?? null;
}

/** Atualiza o hash sem disparar o tratamento de hashchange (o valor já reflete o estado). */
function ajustarHash(hash: string, substituir = false): void {
	if (location.hash === hash || (hash === '#/' && location.hash === '')) return;
	if (substituir) history.replaceState(null, '', hash);
	else location.hash = hash;
}

function pedirSala(id: IdSala): void {
	pendente = id;
	conexao.enviar({ tipo: 'entrar', sala: id });
}

function renderizar(): void {
	if (!meuId || !ultimoLobby) return;
	const atual = minhaSala(ultimoLobby);
	if (atual && atual === pendente) pendente = null;
	if (atual) {
		sala.atualizar(ultimoLobby.salas.find((s) => s.id === atual)!, meuId);
		mostrar(sala.raiz);
		ajustarHash(rotaDaSala(atual));
	} else {
		lobby.atualizar(ultimoLobby, meuId);
		mostrar(lobby.raiz);
		if (!pendente) ajustarHash('#/');
	}
}

// ---------- mensagens do servidor ----------

conexao.aoReceber((msg) => {
	switch (msg.tipo) {
		case 'bem_vindo': {
			meuId = msg.id;
			// Link direto: entra na sala do hash assim que for aceito.
			const doLink = salaDaRota(location.hash);
			if (doLink) pedirSala(doLink);
			break;
		}
		case 'lobby':
			ultimoLobby = msg;
			renderizar();
			break;
		case 'erro': {
			const texto = TEXTO_ERRO[msg.codigo] ?? TEXTO_ERRO.mensagem_invalida;
			if (!meuId) {
				entrada.status(texto, true);
				entrada.ocupado(false);
				conexao.fechar();
				break;
			}
			if (msg.codigo === 'sala_cheia' || msg.codigo === 'sala_inexistente') {
				const nome = pendente ? nomeDaSala(pendente) : null;
				pendente = null;
				avisar(msg.codigo === 'sala_cheia' && nome ? `A ${nome} está cheia (máximo de 6 pessoas). Escolha outra.` : texto);
				// Volta o hash para o estado real, sem gerar nova navegação.
				ajustarHash(rotaDaSala(ultimoLobby ? minhaSala(ultimoLobby) : null), true);
				renderizar();
			} else {
				avisar(texto);
			}
			break;
		}
	}
});

conexao.aoFechar(() => {
	if (!meuId) return;
	// Reconexão automática: etapa 8. Por enquanto volta à entrada com aviso (o hash da sala é mantido).
	meuId = null;
	ultimoLobby = null;
	pendente = null;
	entrada.ocupado(false);
	entrada.status(TEXTO_CONEXAO_CAIU, true);
	atualizarDestino();
	document.title = 'Pragas Telas';
	mostrar(entrada.raiz);
});

// ---------- navegação pelo hash (link direto, voltar/avançar do navegador) ----------

function atualizarDestino(): void {
	const doLink = salaDaRota(location.hash);
	entrada.destino(doLink ? nomeDaSala(doLink) : null);
}

addEventListener('hashchange', () => {
	if (!meuId || !ultimoLobby) return atualizarDestino();
	const desejada = salaDaRota(location.hash);
	const atual = minhaSala(ultimoLobby);
	if (desejada === atual || desejada === pendente) return;
	if (desejada) pedirSala(desejada);
	else {
		pendente = null;
		conexao.enviar({ tipo: 'sair' });
	}
});

// Fechar a aba encerra o WebSocket na hora, para sumir do lobby dos outros imediatamente.
addEventListener('pagehide', () => conexao.fechar());

atualizarDestino();
mostrar(entrada.raiz);
