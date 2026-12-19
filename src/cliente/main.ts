// Ponto de entrada do front: tela de entrada → lobby.
import './ui/tema.css';
import './ui/estilo.css';
import { Conexao } from './conexao';
import { criarTelaEntrada } from './ui/telaEntrada';
import { criarTelaLobby } from './ui/telaLobby';
import { TEXTO_CONEXAO_CAIU, TEXTO_ERRO, TEXTO_SEM_CONEXAO } from './ui/textos';

const app = document.getElementById('app')!;
const conexao = new Conexao();
let meuId: string | null = null;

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

const lobby = criarTelaLobby();

conexao.aoReceber((msg) => {
	switch (msg.tipo) {
		case 'bem_vindo':
			meuId = msg.id;
			break;
		case 'lobby':
			if (!meuId) break;
			lobby.atualizar(msg, meuId);
			if (lobby.raiz.parentNode !== app) app.replaceChildren(lobby.raiz);
			break;
		case 'erro':
			if (!meuId) {
				entrada.status(TEXTO_ERRO[msg.codigo] ?? TEXTO_ERRO.mensagem_invalida, true);
				entrada.ocupado(false);
				conexao.fechar();
			}
			break;
	}
});

conexao.aoFechar(() => {
	if (!meuId) return;
	// Reconexão automática: etapa 8. Por enquanto volta à entrada com aviso.
	meuId = null;
	entrada.ocupado(false);
	entrada.status(TEXTO_CONEXAO_CAIU, true);
	app.replaceChildren(entrada.raiz);
});

// Fechar a aba encerra o WebSocket na hora, para sumir do lobby dos outros imediatamente.
addEventListener('pagehide', () => conexao.fechar());

app.replaceChildren(entrada.raiz);
