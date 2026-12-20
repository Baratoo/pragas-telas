// Ponto de entrada do front: tela de entrada → lobby ⇄ sala.
// A tela exibida segue o estado do SERVIDOR (em que sala o lobby diz que estou).
// O hash (#/sala/2) acompanha a sala atual e também serve de link direto.
import './ui/tema.css';
import './ui/estilo.css';
import type { IdSala, MsgLobby } from '../compartilhado/protocolo';
import { Captura, capacidade, type DispositivosMidia, type ResultadoCaptura } from './captura';
import { Conexao } from './conexao';
import { nomeDaSala, rotaDaSala, salaDaRota } from './rotas';
import { avisar } from './ui/aviso';
import { criarTelaEntrada } from './ui/telaEntrada';
import { criarTelaLobby } from './ui/telaLobby';
import { criarTelaSala } from './ui/telaSala';
import { TEXTO_CAPTURA, TEXTO_CONEXAO_CAIU, TEXTO_ERRO, TEXTO_SEM_CONEXAO } from './ui/textos';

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

// ---------- compartilhar tela (captura local; WebRTC na etapa 5) ----------

// mediaDevices não existe fora de contexto seguro (HTTP sem localhost); o lib.dom não tipa isso.
const dispositivos = navigator.mediaDevices as unknown as DispositivosMidia | undefined;
const captura = new Captura(dispositivos);
const cap = capacidade(dispositivos);
// Celular só assiste (docs/DECISOES.md): tela de toque sem mouse esconde o botão,
// mesmo onde getDisplayMedia existe (iOS 27+, a testar depois).
if (matchMedia('(hover: none) and (pointer: coarse)').matches) cap.tela = false;
/** Sala em que a captura atual começou: trocar ou sair dela encerra a captura. */
let salaDaCaptura: IdSala | null = null;

const sala = criarTelaSala(
	{
		aoSair() {
			pararCaptura(false); // o próprio `sair` já zera o AO VIVO no servidor
			pendente = null;
			conexao.enviar({ tipo: 'sair' });
		},
		aoCompartilhar(incluirAudio) {
			// Chamado direto do clique: getDisplayMedia roda sem nenhum await antes.
			const promessa = captura.iniciar(incluirAudio);
			sala.ocupado(true);
			sala.status('');
			const onde = ultimoLobby ? minhaSala(ultimoLobby) : null;
			void promessa.then((r) => {
				sala.ocupado(false);
				tratarCaptura(r, onde);
			});
		},
		aoParar() {
			pararCaptura(true);
		},
	},
	cap,
);

function tratarCaptura(r: ResultadoCaptura, onde: IdSala | null): void {
	switch (r.tipo) {
		case 'ok': {
			const atual = ultimoLobby ? minhaSala(ultimoLobby) : null;
			if (!atual || atual !== onde) {
				// Saiu ou trocou de sala enquanto escolhia a tela.
				captura.parar();
				return;
			}
			salaDaCaptura = atual;
			sala.compartilhando(r.video, r.avisos.map((a) => TEXTO_CAPTURA[a]));
			conexao.enviar({ tipo: 'compartilhando', ativo: true, audio: r.audio });
			return;
		}
		case 'abandonado':
			return;
		case 'cancelado':
			sala.status(TEXTO_CAPTURA.cancelado);
			return;
		case 'sem_suporte':
			sala.status(TEXTO_CAPTURA.sem_suporte);
			return;
		case 'erro':
			sala.status(TEXTO_CAPTURA[r.codigo]);
			return;
	}
}

/** Para a captura local. `avisarServidor`: manda `compartilhando {ativo: false}` (se ainda estou na sala). */
function pararCaptura(avisarServidor: boolean): void {
	// Pelo nosso estado, não por captura.ativa: no "ended" a Captura já se desligou sozinha.
	const estava = salaDaCaptura !== null;
	captura.parar(); // também invalida um seletor ainda aberto
	salaDaCaptura = null;
	sala.compartilhando(null);
	if (estava && avisarServidor) conexao.enviar({ tipo: 'compartilhando', ativo: false, audio: false });
}

// Botão "Parar compartilhamento" do navegador (evento "ended" da faixa de vídeo).
captura.quandoTerminar(() => {
	pararCaptura(true);
	sala.status(TEXTO_CAPTURA.parou_navegador);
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
	// Trocou de sala ou voltou ao lobby: a captura não vai junto (o servidor já zerou o AO VIVO).
	if (salaDaCaptura && atual !== salaDaCaptura) pararCaptura(false);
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
	// Conexão caiu: para a captura (o servidor já removeu a sessão, inclusive o AO VIVO).
	pararCaptura(false);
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
