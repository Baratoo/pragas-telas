// Ponto de entrada do front: tela de entrada → lobby ⇄ sala.
// A tela exibida segue o estado do SERVIDOR (em que sala o lobby diz que estou).
// O hash (#/sala/2) acompanha a sala atual e também serve de link direto.
import './ui/tema.css';
import './ui/estilo.css';
import type { IdSala, MsgLobby, SalaLobby } from '../compartilhado/protocolo';
import { ControleAuxiliar } from './auxiliar/controle';
import { lerVersaoPublicada, URL_DOWNLOAD_AUXILIAR, URL_VERSAO_AUXILIAR } from './auxiliar/protocolo';
import { Captura, capacidade, detectarSuporteAudio, deveBaixarAuxiliar, ehWindows, fonteInicial, planoDeAudio, type DispositivosMidia, type FonteAudio, type PlanoAudio, type ResultadoCaptura } from './captura';
import { Conexao } from './conexao';
import { detectarCodecEficiente } from './rtc/codecs';
import { textoEstatistica, textoSobrecarga, VigiaSobrecarga } from './rtc/estatisticas';
import { PISO_POR_ESPECTADOR, textoProtecao } from './rtc/orcamento';
import { TransporteP2P, type ConexaoPar } from './rtc/p2p';
import type { Transporte } from './rtc/transporte';
import { ehQualidade, QUALIDADE_PADRAO, type Qualidade } from './rtc/qualidade';
import { nomeDaSala, rotaDaSala, salaDaRota, urlHttps } from './rotas';
import { avisar } from './ui/aviso';
import { criarTelaEntrada, salvarCodigo } from './ui/telaEntrada';
import { criarTelaLobby } from './ui/telaLobby';
import { criarTelaSala } from './ui/telaSala';
import { TEXTO_AUXILIAR, TEXTO_CAPTURA, TEXTO_CONEXAO_CAIU, TEXTO_ERRO, TEXTO_SALA, TEXTO_SEM_CONEXAO } from './ui/textos';

// http:// num domínio de verdade → mesma página em https:// (sem HTTPS não dá para compartilhar tela).
const paraHttps = urlHttps(location);
if (paraHttps) location.replace(paraHttps);

const app = document.getElementById('app')!;
const conexao = new Conexao();

let meuId: string | null = null;
let ultimoLobby: MsgLobby | null = null;
/** Sala que pedi para entrar e o servidor ainda não confirmou. */
let pendente: IdSala | null = null;

// ---------- telas ----------

/** Código mandado no último hello; vira o "lembrado" só se o servidor aceitar. */
let codigoTentado = '';

const entrada = criarTelaEntrada(async (nick, codigo) => {
	entrada.ocupado(true);
	entrada.status('');
	// Código errado não fecha a conexão (até 5 tentativas): manda outro hello pela mesma.
	if (!conexao.aberta) {
		try {
			await conexao.conectar();
		} catch {
			entrada.ocupado(false);
			entrada.status(TEXTO_SEM_CONEXAO, true);
			return;
		}
	}
	codigoTentado = codigo;
	conexao.enviar(codigo ? { tipo: 'hello', nick, codigo } : { tipo: 'hello', nick });
});

const lobby = criarTelaLobby((sala) => pedirSala(sala));

// ---------- compartilhar tela (captura local) ----------

// mediaDevices não existe fora de contexto seguro (HTTP sem localhost); o lib.dom não tipa isso.
const dispositivos = navigator.mediaDevices as unknown as DispositivosMidia | undefined;
const captura = new Captura(dispositivos, detectarSuporteAudio(dispositivos));
const cap = capacidade(dispositivos);
// Celular só assiste (docs/DECISOES.md): tela de toque sem mouse esconde o botão,
// mesmo onde getDisplayMedia existe (iOS 27+, a testar depois).
if (matchMedia('(hover: none) and (pointer: coarse)').matches) cap.tela = false;
/** Sala em que a captura atual começou: trocar ou sair dela encerra a captura. */
let salaDaCaptura: IdSala | null = null;

// ---------- áudio da transmissão: automático (auxiliar ou navegador); "Avançado": navegador ou nenhum ----------
const CHAVE_FONTE_AUDIO = 'pragas-telas:audio';
/** Já baixou o auxiliar uma vez neste navegador: não baixa sozinho de novo. */
const CHAVE_BAIXADO = 'pragas-telas:auxiliar-baixado';
const windows = ehWindows(navigator as Navigator & { userAgentData?: { platform?: string } });
let fonteAtual: FonteAudio = 'auto';
/** O /auxiliar/versao.json existe (o exe foi publicado neste site). */
let auxiliarPublicado = false;
/** Pediu para ver a instalação (baixou agora, ou clicou em "Instalar" no Avançado). */
let mostrarInstalacao = false;
function lerChave(k: string): string | null {
	try {
		return localStorage.getItem(k);
	} catch {
		return null;
	}
}
function gravarChave(k: string, v: string | null): void {
	try {
		if (v === null) localStorage.removeItem(k);
		else localStorage.setItem(k, v);
	} catch {
		// sem storage
	}
}

/** O painel do auxiliar aparece no automático, no Windows, quando ele já é conhecido ou está sendo instalado. */
function atualizarPainelAuxiliar(): void {
	const conhecido = auxiliar.instalado || auxiliar.estado !== 'desligado' || mostrarInstalacao || lerChave(CHAVE_BAIXADO) !== null;
	sala.painelAuxiliar(fonteAtual === 'auto' && windows && cap.tela && conhecido);
}

/** Baixa o exe (precisa do clique: chame direto dele) e mostra os 3 passos no painel. */
function baixarAuxiliar(): void {
	const a = document.createElement('a');
	a.href = URL_DOWNLOAD_AUXILIAR;
	a.download = 'pragas-auxiliar.exe';
	a.click();
	gravarChave(CHAVE_BAIXADO, new Date().toISOString());
	mostrarInstalacao = true;
	sala.mostrarInstalacao();
	atualizarPainelAuxiliar();
}
const auxiliar = new ControleAuxiliar(
	{
		estado: (e, info, erro) => {
			sala.auxiliar(e, info, erro, auxiliar.instalado);
			atualizarPainelAuxiliar();
		},
		nivel: (m) => sala.nivelAuxiliar(m),
	},
	// Programa externo: o Chrome/Edge pergunta antes de abrir (com "sempre permitir") e não sai da página.
	(url) => {
		location.href = url;
	},
);
/** A cópia da faixa do auxiliar usada pela transmissão atual (parada ao parar de compartilhar). */
let audioAuxiliar: MediaStreamTrack | null = null;

/** `clique`: veio do "Avançado" (gesto do usuário), então pode conectar e pedir permissão. */
function definirFonte(f: FonteAudio, clique: boolean): void {
	fonteAtual = f;
	sala.fonteAudio(f);
	// Só grava a escolha feita à mão: o automático é o padrão e não prende ninguém.
	if (clique) gravarChave(CHAVE_FONTE_AUDIO, f === 'auto' ? null : f);
	atualizarPainelAuxiliar();
	if (f !== 'auto' || !windows) {
		// Sem auxiliar: o aberto pelo site fecha (salvo durante uma transmissão com ele).
		if (!audioAuxiliar) auxiliar.encerrar();
		return auxiliar.desligar();
	}
	// Já instalado: o site abre o auxiliar sozinho ao compartilhar (ou no botão "Abrir o auxiliar").
	if (auxiliar.instalado) return;
	// Ainda não: tenta um auxiliar aberto à mão, com o código lembrado.
	const parado = ['desligado', 'sem_codigo', 'nao_encontrado', 'em_outra_aba'].includes(auxiliar.estado);
	if (clique && parado && auxiliar.codigoLembrado) auxiliar.conectar(auxiliar.codigoLembrado);
	else if (!clique) void auxiliar.conectarSePermitido(auxiliar.codigoLembrado, ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
}

// ---------- rede da transmissão (WebRTC atrás da interface Transporte) ----------

/** Etapa 5: só STUN. Na etapa 8 os iceServers passam a vir de GET /api/ice (com TURN). */
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
/** Codec com codificação em hardware (só o preset Máximo usa). null: fica o padrão do navegador. */
let codecEficiente: string | null = null;
void detectarCodecEficiente(navigator.mediaCapabilities).then((mime) => {
	codecEficiente = mime;
	console.info('[codec] codificação em hardware:', mime ?? 'não detectada (codecs no padrão do navegador)');
});
const transporte: Transporte = new TransporteP2P({
	enviar: (m) => conexao.enviar(m),
	criarConexao: (config) => new RTCPeerConnection(config) as unknown as ConexaoPar,
	iceServers: ICE_SERVERS,
	codecEficiente: () => {
		const codecs = codecEficiente ? RTCRtpReceiver.getCapabilities('video')?.codecs : undefined;
		return codecEficiente && codecs ? { mime: codecEficiente, codecs } : null;
	},
});
/** Sala cujas conexões estão abertas: mudou de sala → fecha tudo. */
let salaDaRede: IdSala | null = null;

/** Fecha todas as conexões (assistindo e sendo assistido) e limpa as telas. Não avisa o servidor. */
function encerrarRede(): void {
	for (const alvo of transporte.assistindo()) sala.estadoAssistir(alvo, null);
	transporte.encerrarTudo();
	salaDaRede = null;
}

/** Fecha o que não faz mais sentido: alvo saiu/parou de transmitir, espectador saiu da sala. */
function sincronizarRede(salaAtual: SalaLobby): void {
	for (const alvo of transporte.assistindo()) {
		const m = salaAtual.membros.find((x) => x.id === alvo);
		if (!m || !m.ao_vivo) {
			transporte.pararDeAssistir(alvo, false); // o servidor já sabe
			sala.estadoAssistir(alvo, null);
		}
	}
	for (const id of transporte.espectadores()) {
		if (!salaAtual.membros.some((x) => x.id === id)) transporte.encerrarEspectador(id);
	}
}

const sala = criarTelaSala(
	{
		aoSair() {
			pararCaptura(false); // o próprio `sair` já zera o AO VIVO no servidor
			encerrarRede();
			pendente = null;
			conexao.enviar({ tipo: 'sair' });
		},
		aoAssistir(alvo) {
			transporte.assistir(alvo);
		},
		aoPararAssistir(alvo) {
			transporte.pararDeAssistir(alvo);
			sala.estadoAssistir(alvo, null);
		},
		aoCompartilhar(fonte) {
			// Chamado direto do clique: getDisplayMedia roda sem nenhum await antes.
			// Automático: o auxiliar se estiver conectado ou instalado; senão o áudio do navegador (fallback).
			const disponivel = windows && (auxiliar.ativo || auxiliar.instalado);
			const abrirAgora = fonte === 'auto' && disponivel && !auxiliar.ativo;
			const plano = planoDeAudio(fonte, disponivel, cap);
			const promessa = captura.iniciar(plano.pedirAudioNavegador);
			// Depois do getDisplayMedia, ainda no mesmo clique: abre o auxiliar pelo pragas://, ou baixa o
			// instalador (só na 1ª vez) e mostra os 3 passos. A transmissão segue com o áudio do navegador.
			if (abrirAgora) auxiliar.abrir();
			else if (deveBaixarAuxiliar({ fonte, disponivel, windows, publicado: auxiliarPublicado, jaBaixou: lerChave(CHAVE_BAIXADO) !== null })) baixarAuxiliar();
			auxiliar.retomar();
			sala.ocupado(true);
			sala.status('');
			const onde = ultimoLobby ? minhaSala(ultimoLobby) : null;
			void promessa.then((r) => {
				sala.ocupado(false);
				tratarCaptura(r, onde, plano);
			});
		},
		aoFonteAudio(f) {
			definirFonte(f, true);
		},
		aoConectarAuxiliar(codigo) {
			auxiliar.conectar(codigo);
		},
		aoAbrirAuxiliar() {
			auxiliar.abrir();
		},
		aoInstalarAuxiliar() {
			baixarAuxiliar();
		},
		aoExcluirNavegador(sim) {
			auxiliar.definirExcluirNavegador(sim);
			if (audioAuxiliar) ajustarEcoAuxiliar();
		},
		aoAtrasoAuxiliar(ms) {
			auxiliar.definirAtraso(ms);
		},
		aoParar() {
			pararCaptura(true);
		},
		aoQualidade(q) {
			definirQualidade(q);
			try {
				localStorage.setItem(CHAVE_QUALIDADE, q);
			} catch {
				// sem storage: vale só nesta visita
			}
		},
	},
	cap,
);

// ---------- números reais do envio, por espectador, e aviso de sobrecarga ----------
const vigia = new VigiaSobrecarga();
function limparMedicao(): void {
	vigia.zerar();
	sala.sobrecarga(null);
}
async function medirEnvio(): Promise<void> {
	const leituras = salaDaCaptura === null ? new Map<string, never>() : await transporte.estatisticas();
	sala.detalhes([...leituras].map(([id, e]) => ({ id, texto: textoEstatistica(e) })));
	for (const [id, e] of leituras) console.debug('[envio]', id, e);
	const causa = vigia.avaliar(leituras, performance.now());
	// Com a proteção agindo, o "limitado pela internet" costuma ser o nosso próprio teto: mostra o que ela fez.
	// O aviso de trocar de preset só aparece quando nem a proteção resolve (já no piso, ou o PC no limite).
	const lim = salaDaCaptura === null ? null : transporte.protecao();
	const protecao = lim && textoProtecao(lim);
	const semSaida = !protecao || lim.maxBitrate <= PISO_POR_ESPECTADOR || lim.motivo === 'pc';
	sala.sobrecarga(causa && semSaida ? textoSobrecarga(causa, transporte.qualidadeAtual()) : protecao);
}
setInterval(() => void medirEnvio(), 2000);

// ---------- qualidade (preset), lembrada no navegador ----------
const CHAVE_QUALIDADE = 'pragas-telas:qualidade';
function definirQualidade(q: Qualidade): void {
	transporte.definirQualidade(q); // vale na hora para quem já assiste
	sala.qualidade(q);
	limparMedicao();
}
{
	let salva: string | null = null;
	try {
		salva = localStorage.getItem(CHAVE_QUALIDADE);
	} catch {
		// ignora
	}
	definirQualidade(ehQualidade(salva) ? salva : QUALIDADE_PADRAO);
}

transporte.aoEstado((alvo, estado) => sala.estadoAssistir(alvo, estado));
transporte.aoMidia((alvo, stream) => sala.midiaAssistir(alvo, stream));

function tratarCaptura(r: ResultadoCaptura, onde: IdSala | null, plano: PlanoAudio): void {
	switch (r.tipo) {
		case 'ok': {
			const atual = ultimoLobby ? minhaSala(ultimoLobby) : null;
			if (!atual || atual !== onde) {
				// Saiu ou trocou de sala enquanto escolhia a tela.
				captura.parar();
				return;
			}
			salaDaCaptura = atual;
			const avisos: string[] = r.avisos.map((a) => TEXTO_CAPTURA[a]);
			// Auxiliar: vídeo do getDisplayMedia (pedido com audio:false) + a trilha do auxiliar.
			const faixaAuxiliar = plano.usarAuxiliar ? auxiliar.faixaParaTransmitir() : null;
			if (plano.usarAuxiliar && !faixaAuxiliar) avisos.push(TEXTO_AUXILIAR.auxiliar_nao_abriu); // caiu com o seletor aberto
			audioAuxiliar = faixaAuxiliar;
			transporte.definirTransmissao(faixaAuxiliar ? new MediaStream([r.video, faixaAuxiliar]) : r.stream); // pronto para atender pedidos de assistir
			sala.compartilhando(r.video, avisos);
			if (faixaAuxiliar) {
				ajustarEcoAuxiliar();
			} else {
				// Tela inteira com áudio: o que eu assistir volta para os outros → assistidas começam mudas.
				sala.modoEco(r.avisos.includes('eco'));
			}
			conexao.enviar({ tipo: 'compartilhando', ativo: true, audio: faixaAuxiliar !== null || r.audio });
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

/**
 * Transmitindo com o auxiliar: sem o navegador de fora da captura, o que eu assistir voltaria para os
 * outros → assistidas começam mudas. Com ele de fora (padrão), dá para assistir com som.
 */
function ajustarEcoAuxiliar(): void {
	sala.modoEco(!auxiliar.excluirNavegador, TEXTO_SALA.eco_auxiliar);
}

/** Para a captura local. `avisarServidor`: manda `compartilhando {ativo: false}` (se ainda estou na sala). */
function pararCaptura(avisarServidor: boolean): void {
	// Pelo nosso estado, não por captura.ativa: no "ended" a Captura já se desligou sozinha.
	const estava = salaDaCaptura !== null;
	captura.parar(); // também invalida um seletor ainda aberto
	if (audioAuxiliar) {
		audioAuxiliar.stop(); // só a cópia: a trilha continua para a próxima vez
		auxiliar.encerrar(); // o auxiliar aberto pelo site fecha; abre de novo no próximo "Compartilhar"
	}
	audioAuxiliar = null;
	transporte.definirTransmissao(null); // fecha as conexões com quem me assistia
	salaDaCaptura = null;
	sala.compartilhando(null);
	sala.modoEco(false);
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
	// As conexões também não: fecha tudo ao mudar de sala.
	if (salaDaRede !== atual) {
		encerrarRede();
		salaDaRede = atual;
	}
	if (atual) {
		const salaAtual = ultimoLobby.salas.find((s) => s.id === atual)!;
		sincronizarRede(salaAtual);
		sala.atualizar(salaAtual, meuId);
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
			salvarCodigo(codigoTentado);
			// Link direto: entra na sala do hash assim que for aceito.
			const doLink = salaDaRota(location.hash);
			if (doLink) pedirSala(doLink);
			break;
		}
		case 'lobby':
			ultimoLobby = msg;
			renderizar();
			break;
		case 'pedido_assistir':
		case 'fim_assistir':
		case 'sinal':
			transporte.receber(msg);
			break;
		case 'erro': {
			const texto = TEXTO_ERRO[msg.codigo] ?? TEXTO_ERRO.mensagem_invalida;
			if (!meuId) {
				entrada.status(texto, true);
				entrada.ocupado(false);
				if (msg.codigo === 'senha_incorreta') {
					entrada.codigoRecusado(); // conexão segue aberta para a próxima tentativa
				} else {
					if (msg.codigo === 'tentativas_excedidas') entrada.codigoRecusado();
					conexao.fechar();
				}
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
	encerrarRede();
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

// Fechar a aba encerra tudo na hora: conexões P2P, captura e WebSocket
// (para sumir do lobby dos outros imediatamente).
addEventListener('pagehide', () => {
	encerrarRede();
	captura.parar();
	auxiliar.desligar();
	conexao.fechar();
});

{
	let salva: string | null = null;
	try {
		salva = localStorage.getItem(CHAVE_FONTE_AUDIO);
	} catch {
		// ignora
	}
	sala.valoresAuxiliar(auxiliar.codigoLembrado, auxiliar.atraso, auxiliar.excluirNavegador);
	// Tamanho e versão no botão "Baixar o auxiliar" (o mesmo versao.json que o auxiliar usa para se atualizar).
	void fetch(URL_VERSAO_AUXILIAR, { cache: 'no-cache' })
		.then(async (r) => {
			// O Worker responde index.html (SPA) para o que não existe: JSON inválido = não publicado.
			const v = r.ok ? lerVersaoPublicada(await r.text()) : null;
			auxiliarPublicado = v !== null;
			sala.versaoAuxiliar(v, v !== null);
		})
		.catch(() => sala.versaoAuxiliar(null, true)); // sem rede agora: deixa o link, que pode funcionar depois
	sala.auxiliar(auxiliar.estado, null, null, auxiliar.instalado);
	gravarChave('pragas-telas:fonte-audio', null); // a chave antiga, gravada sozinha antes do automático
	definirFonte(fonteInicial(salva), false);
}

atualizarDestino();
mostrar(entrada.raiz);
