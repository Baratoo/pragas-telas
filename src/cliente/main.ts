// Ponto de entrada do front.
import './ui/tema.css';
import './ui/estilo.css';
import { Conexao } from './conexao';
import { criarTelaEntrada } from './ui/telaEntrada';
import { TEXTO_CONEXAO_CAIU, TEXTO_ERRO, TEXTO_SEM_CONEXAO } from './ui/textos';

const app = document.getElementById('app')!;
const conexao = new Conexao();
let identificado = false;
let nickAtual = '';

const tela = criarTelaEntrada(async (nick, codigo) => {
	nickAtual = nick;
	tela.ocupado(true);
	tela.status('');
	try {
		await conexao.conectar();
	} catch {
		tela.ocupado(false);
		tela.status(TEXTO_SEM_CONEXAO, true);
		return;
	}
	conexao.enviar(codigo ? { tipo: 'hello', nick, codigo } : { tipo: 'hello', nick });
});

conexao.aoReceber((msg) => {
	switch (msg.tipo) {
		case 'bem_vindo':
			identificado = true;
			tela.conectado(nickAtual, msg.id);
			break;
		case 'erro':
			tela.status(TEXTO_ERRO[msg.codigo] ?? TEXTO_ERRO.mensagem_invalida, true);
			if (!identificado) {
				tela.ocupado(false);
				conexao.fechar();
			}
			break;
		case 'lobby':
			// Etapa 2: renderizar o lobby.
			break;
	}
});

conexao.aoFechar(() => {
	if (identificado) tela.status(TEXTO_CONEXAO_CAIU, true);
});

app.replaceChildren(tela.raiz);
