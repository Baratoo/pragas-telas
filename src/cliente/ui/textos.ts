// Textos da interface (pt-BR).
import type { CodigoErro } from '../../compartilhado/protocolo';

export const TEXTO_ERRO: Record<CodigoErro, string> = {
	mensagem_invalida: 'Algo deu errado na comunicação. Tente de novo.',
	nao_identificado: 'Entre com seu nick primeiro.',
	nick_invalido: 'Nick inválido: use de 1 a 20 caracteres.',
	senha_incorreta: 'Código do servidor incorreto. Confira com quem te passou o link.',
	tentativas_excedidas: 'Muitas tentativas com o código errado: a conexão foi encerrada. Confira o código antes de tentar de novo.',
	sala_inexistente: 'Essa sala não existe.',
	sala_cheia: 'Essa sala está cheia (máximo de 6 pessoas). Escolha outra.',
	fora_da_sala: 'Entre numa sala primeiro.',
	alvo_invalido: 'Essa pessoa não está mais disponível.',
};

// ---------- Compartilhar tela (etapa 4) ----------
export const TEXTO_CAPTURA = {
	sem_audio: "Sem áudio. Marque 'Compartilhar áudio do sistema' ou escolha uma aba.",
	audio_sem_suporte: 'Compartilhar com áudio só funciona no Chrome/Edge do computador. Sua tela vai sem som.',
	eco: 'Tela inteira com áudio: vai junto todo o som do computador, inclusive a voz da call (quem estiver na call ouve a própria voz) e o som das transmissões que você assistir. Prefira compartilhar uma aba ou janela.',
	sem_suporte: 'Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros.',
	cancelado: 'Compartilhamento cancelado.',
	clique_de_novo: 'Clique de novo em "Compartilhar tela".',
	ilegivel: 'Não foi possível capturar essa tela. Tente outra janela ou aba.',
	sem_tela: 'Nenhuma tela disponível para compartilhar.',
	desconhecido: 'Não foi possível compartilhar a tela. Tente de novo.',
	parou_navegador: 'Você parou de compartilhar.',
} as const;

// ---------- Sala (etapa 7) ----------
export const TEXTO_SALA = {
	eco_assistir: 'Você está compartilhando a tela inteira com áudio. O som que você assistir volta para os outros.',
	vazio_titulo: 'Ninguém está compartilhando ainda.',
	vazio_compartilhar: 'Clique em "Compartilhar tela" para mostrar a sua. Quando alguém transmitir, aparece aqui.',
	vazio_assistir: 'Quando alguém compartilhar a tela, ela aparece aqui.',
} as const;

export const TEXTO_SEM_CONEXAO = 'Não foi possível conectar ao servidor. Tente de novo.';
export const TEXTO_CONEXAO_CAIU = 'A conexão caiu. Clique em Entrar para voltar.';
