// Textos da interface (pt-BR).
import type { CodigoErro } from '../../compartilhado/protocolo';

export const TEXTO_ERRO: Record<CodigoErro, string> = {
	mensagem_invalida: 'Algo deu errado na comunicação. Tente de novo.',
	nao_identificado: 'Entre com seu nick primeiro.',
	nick_invalido: 'Nick inválido: use de 1 a 24 caracteres.',
	codigo_invalido: 'Código do servidor incorreto.',
	sala_inexistente: 'Essa sala não existe.',
	sala_cheia: 'Sala cheia (máximo de 6 pessoas).',
	fora_da_sala: 'Entre numa sala primeiro.',
	alvo_invalido: 'Essa pessoa não está mais disponível.',
};

export const TEXTO_SEM_CONEXAO = 'Não foi possível conectar ao servidor. Tente de novo.';
export const TEXTO_CONEXAO_CAIU = 'A conexão caiu. Recarregue a página para entrar de novo.';
