// Textos da interface (pt-BR).
import type { CodigoErro } from '../../compartilhado/protocolo';
import type { EstadoAuxiliar } from '../auxiliar/conexao';
import type { InfoAuxiliar } from '../auxiliar/protocolo';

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
	eco: 'Tela inteira inclui o áudio da call (eco). Para compartilhar com som, escolha uma janela ou uma aba.',
	sem_suporte: 'Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros.',
	cancelado: 'Compartilhamento cancelado.',
	clique_de_novo: 'Clique de novo em "Compartilhar tela".',
	ilegivel: 'Não foi possível capturar essa tela. Tente outra janela ou aba.',
	sem_tela: 'Nenhuma tela disponível para compartilhar.',
	desconhecido: 'Não foi possível compartilhar a tela. Tente de novo.',
	parou_navegador: 'Você parou de compartilhar.',
} as const;

// ---------- Auxiliar de áudio (fase 2, etapa 1) ----------
export const TEXTO_AUXILIAR = {
	sem_codigo: 'Abra o auxiliar no PC e digite o código que aparece na janela dele.',
	/** Já conectou antes neste navegador: o site abre o auxiliar sozinho. */
	desligado_instalado: 'O auxiliar abre sozinho quando você compartilhar (ou clique em "Abrir o auxiliar" para testar o som antes).',
	desligado_novo: 'Siga os passos abaixo para instalar o auxiliar e clique em "Abrir o auxiliar". Enquanto isso, vai o som do navegador.',
	abrindo: 'Abrindo o auxiliar… Se o navegador perguntar se pode abrir o programa, confirme. Se perguntar sobre a rede local, clique em Permitir.',
	conectando:'Procurando o auxiliar… Se o navegador perguntar sobre acessar a rede local, clique em Permitir.',
	reconectando: 'O auxiliar desconectou. Tentando de novo… (enquanto isso, sua transmissão vai sem som)',
	nao_encontrado: 'Auxiliar não encontrado. Abra o programa no PC; o site tenta de novo sozinho. Se o navegador perguntou sobre a rede local, clique em Permitir.',
	bloqueado: 'O navegador bloqueou o acesso ao auxiliar. Clique no ícone ao lado do endereço, permita "Rede local" (ou "Dispositivos locais") e recarregue a página.',
	codigo_incorreto: 'Código incorreto. Confira o código na janela do auxiliar: ele muda cada vez que o auxiliar abre.',
	em_outra_aba: 'O auxiliar está conectado em outra aba. Clique em Conectar para trazê-lo para esta.',
	versao_incompativel: 'Este auxiliar é de outra versão do site. Baixe a versão nova.',
	conectado_tom: 'Conectado (tom de teste).',
	conectado_sem_discord: 'Conectado. O Discord está fechado: vai o som do PC inteiro.',
	falha_captura: 'O auxiliar não conseguiu capturar o som e está tentando de novo.',
	auxiliar_nao_abriu: 'O auxiliar não abriu: sua tela vai sem som até ele conectar. Veja o painel do auxiliar.',
	excluir_navegador: 'Tirar o som deste navegador (para assistir às telas dos outros sem eco)',
	dica_aba: 'Para mandar o som de uma aba deste navegador, use "Do navegador".',
	abrir: 'Abrir o auxiliar',
	codigo_manual: 'Abriu o auxiliar à mão? Use o código da janela dele',
	instalar_titulo: 'Instalar o auxiliar (Windows 10 e 11)',
	instalar_passos: [
		'Baixe o arquivo e abra. Se o navegador avisar que o arquivo não é baixado com frequência, escolha "Manter".',
		'Se aparecer "O Windows protegeu o computador" (SmartScreen), clique em "Mais informações" e depois em "Executar assim mesmo". O aviso aparece porque o programa não tem assinatura digital paga.',
		'Aparece "Pronto!". Volte aqui e clique em "Abrir o auxiliar". Depois disso, ele abre e fecha sozinho com o seu compartilhamento.',
	],
	instalar_nota: 'Não precisa de administrador nem de .NET. Fica em %LOCALAPPDATA%\\Pragas-Telas e se atualiza sozinho.',
	sem_arquivo: 'O arquivo do auxiliar ainda não foi publicado neste site.',
} as const;

/** Áudio no "Avançado". O padrão é o automático. */
export const TEXTO_AUDIO = {
	auto: 'Automático',
	auto_dica: 'Auxiliar (som do PC sem o Discord) se estiver instalado; senão, o som que o navegador captura',
	navegador: 'Do navegador',
	navegador_dica: 'Sempre o som que o navegador captura junto com a tela (aba, janela ou tela inteira)',
	nenhum: 'Nenhum',
	nenhum_dica: 'Só a imagem',
	instalar: 'Instalar o auxiliar',
	instalar_dica: 'Windows: manda o som do PC sem a voz do Discord.',
} as const;

/** "Baixar o auxiliar (11,1 MB, versão 1.0.0)"; sem versao.json, só o texto do botão. */
export function textoBaixarAuxiliar(publicada: { versao: string; tamanho: number } | null): string {
	if (!publicada) return 'Baixar o auxiliar';
	const mb = (publicada.tamanho / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
	return `Baixar o auxiliar (${mb} MB, versão ${publicada.versao})`;
}

/** "chrome.exe" → "chrome". */
function semExe(nome: string): string {
	return nome.replace(/\.exe$/i, '');
}

/**
 * Texto do estado do auxiliar, com o que ele está excluindo quando conectado.
 * `instalado`: já conectou antes neste navegador (o site sabe abrir o programa sozinho).
 */
export function textoEstadoAuxiliar(estado: EstadoAuxiliar, info: InfoAuxiliar | null, erroCaptura: string | null, instalado = false): string {
	// O painel só aparece com "Auxiliar" escolhido: desligado = ainda não tentou.
	if (estado === 'desligado') return instalado ? TEXTO_AUXILIAR.desligado_instalado : TEXTO_AUXILIAR.desligado_novo;
	if (estado !== 'conectado') return TEXTO_AUXILIAR[estado];
	if (erroCaptura) return TEXTO_AUXILIAR.falha_captura;
	if (info?.fonte === 'tom') return TEXTO_AUXILIAR.conectado_tom;
	if (!info) return 'Conectado.';
	const fora = [info.excluindo && semExe(info.excluindo), info.navegador && semExe(info.navegador)].filter((x): x is string => !!x);
	if (fora.length === 0) return TEXTO_AUXILIAR.conectado_sem_discord;
	const lista = fora.map((n) => `sem o ${n}`).join(' e ');
	// Com o navegador de fora, a captura é por app e todos os Discords ficam de fora; sem ele, só um.
	if (!info.navegador && info.discords > 1) return `Conectado: som do PC ${lista} (há ${info.discords} Discords abertos; só este fica de fora).`;
	return `Conectado: som do PC ${lista}.`;
}

// ---------- Sala (etapa 7) ----------
export const TEXTO_SALA = {
	eco_assistir: 'Você está compartilhando a tela inteira com áudio. O som que você assistir volta para os outros.',
	eco_auxiliar: 'O auxiliar manda o som deste navegador também: o que você assistir volta para os outros.',
	vazio_titulo: 'Ninguém está compartilhando ainda.',
	vazio_compartilhar: 'Clique em "Compartilhar tela" para mostrar a sua. Quando alguém transmitir, aparece aqui.',
	vazio_assistir: 'Quando alguém compartilhar a tela, ela aparece aqui.',
} as const;

export const TEXTO_SEM_CONEXAO = 'Não foi possível conectar ao servidor. Tente de novo.';
export const TEXTO_CONEXAO_CAIU = 'A conexão caiu. Clique em Entrar para voltar.';
