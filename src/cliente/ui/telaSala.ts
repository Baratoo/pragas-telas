// Tela da sala: nome, quem está nela, "Sair", compartilhar a própria tela e a GRADE de transmissões.
// Nicks SEMPRE como texto (via el/append), nunca innerHTML.
import { LIMITE_POR_SALA, type Membro, type SalaLobby } from '../../compartilhado/protocolo';
import { fracaoDoMedidor, MAX_ATRASO_MS } from '../auxiliar/buffer';
import type { EstadoAuxiliar } from '../auxiliar/conexao';
import type { MsgDoProcessador } from '../auxiliar/processador';
import { URL_DOWNLOAD_AUXILIAR, type InfoAuxiliar, type VersaoPublicada } from '../auxiliar/protocolo';
import type { Capacidade, FonteAudio } from '../captura';
import { estimativaUpload, type Qualidade } from '../rtc/qualidade';
import type { EstadoAssistir } from '../rtc/transporte';
import { el, iconeSom } from './dom';
import { itemMembro } from './telaLobby';
import { textoBaixarAuxiliar, textoEstadoAuxiliar, TEXTO_AUDIO, TEXTO_AUXILIAR, TEXTO_SALA } from './textos';

export type AcoesSala = {
	aoSair(): void;
	/** Chamado DIRETO do clique (getDisplayMedia exige ativação do usuário). */
	aoCompartilhar(fonte: FonteAudio): void;
	/** Clique no seletor "Áudio" (também é um gesto do usuário: pode conectar ao auxiliar). */
	aoFonteAudio(fonte: FonteAudio): void;
	/** "Conectar" com o código do auxiliar. */
	aoConectarAuxiliar(codigo: string): void;
	/** "Abrir o auxiliar" (pragas://). Chamado direto do clique. */
	aoAbrirAuxiliar(): void;
	/** "Instalar o auxiliar" no Avançado: baixa o exe e mostra os 3 passos. Chamado direto do clique. */
	aoInstalarAuxiliar(): void;
	/** Caixa "Tirar o som deste navegador". */
	aoExcluirNavegador(sim: boolean): void;
	/** Slider de sincronia: atraso do áudio do auxiliar, em ms. */
	aoAtrasoAuxiliar(ms: number): void;
	aoParar(): void;
	/** Clique em "Assistir" (ou "Tentar de novo"). */
	aoAssistir(alvo: string): void;
	aoPararAssistir(alvo: string): void;
	aoQualidade(q: Qualidade): void;
};

export type TelaSala = {
	raiz: HTMLElement;
	atualizar(sala: SalaLobby, meuId: string): void;
	/** Liga/desliga o modo "compartilhando": miniatura local (sempre muda), faixa e avisos. */
	compartilhando(faixaVideo: MediaStreamTrack | null, avisos?: readonly string[]): void;
	/** Mensagem discreta junto do botão (cancelou, erro etc.). Vazio apaga. */
	status(texto: string): void;
	/** Seletor de tela aberto: evita clique duplo. */
	ocupado(sim: boolean): void;
	/** Estado de uma tela que assisto; `null` remove (parei de assistir). */
	estadoAssistir(alvo: string, estado: EstadoAssistir | null): void;
	/** Mídia recebida de `alvo`: vai para o <video> dele. */
	midiaAssistir(alvo: string, stream: MediaStream): void;
	/** Marca a qualidade escolhida no seletor. */
	qualidade(q: Qualidade): void;
	/** Números do envio, uma linha por espectador (id e texto). Lista vazia esconde. */
	detalhes(linhas: readonly { id: string; texto: string }[]): void;
	/** Aviso de PC ou internet sobrecarregados; null esconde. */
	sobrecarga(texto: string | null): void;
	/**
	 * Estou compartilhando a TELA INTEIRA com áudio: o que eu assistir vai junto na minha
	 * transmissão. As telas assistidas começam mudas, com aviso e botão para ativar o som.
	 * `texto` troca o aviso (o auxiliar também manda o som do navegador).
	 */
	modoEco(ativo: boolean, texto?: string): void;
	/** Marca a preferência de áudio no Avançado. */
	fonteAudio(f: FonteAudio): void;
	/** Mostra ou esconde o painel do auxiliar (o main decide: automático, Windows, auxiliar conhecido). */
	painelAuxiliar(visivel: boolean): void;
	/** Abre os 3 passos de instalação (logo depois do download). */
	mostrarInstalacao(): void;
	/** Estado da conexão com o auxiliar. `instalado`: já conectou antes neste navegador. */
	auxiliar(estado: EstadoAuxiliar, info: InfoAuxiliar | null, erroCaptura: string | null, instalado: boolean): void;
	/** Medidor de nível do áudio do auxiliar (chega a cada 100 ms). */
	nivelAuxiliar(m: MsgDoProcessador): void;
	/** Versão publicada do auxiliar (do /auxiliar/versao.json). `existe: false`: o site não tem o arquivo. */
	versaoAuxiliar(publicada: VersaoPublicada | null, existe: boolean): void;
	/** Valores lembrados: código, atraso e "tirar o som deste navegador". */
	valoresAuxiliar(codigo: string, atrasoMs: number, excluirNavegador: boolean): void;
};

/** Estados em que o campo do código aparece (falta código, ou ele foi recusado). */
export function pedeCodigo(estado: EstadoAuxiliar): boolean {
	return estado === 'desligado' || estado === 'sem_codigo' || estado === 'codigo_incorreto' || estado === 'em_outra_aba' || estado === 'nao_encontrado';
}

/**
 * Miniatura da própria tela. SEMPRE MUDA: recebe só a faixa de VÍDEO (o elemento nem tem
 * áudio para tocar) e ainda fica com muted = true. Assim ninguém ouve a si mesmo.
 */
export function miniaturaLocal(faixaVideo: MediaStreamTrack): HTMLVideoElement {
	const video = el('video', { class: 'area-tela-video', autoplay: '', playsinline: '', muted: '', 'aria-label': 'Sua tela' });
	video.muted = true;
	video.volume = 0;
	video.srcObject = new MediaStream([faixaVideo]);
	return video;
}

/**
 * Quem aparece na grade: eu (só enquanto compartilho), quem está AO VIVO e quem estou
 * assistindo (mesmo que acabe de parar, até o lobby fechar a conexão). Eu primeiro.
 */
export function membrosNaGrade(sala: SalaLobby, meuId: string, euCompartilhando: boolean, assistindo: ReadonlySet<string>): Membro[] {
	return sala.membros
		.filter((m) => (m.id === meuId ? euCompartilhando : m.ao_vivo || assistindo.has(m.id)))
		.sort((a, b) => Number(b.id === meuId) - Number(a.id === meuId));
}

/**
 * Área da tela de um membro.
 * - Para mim, com `miniatura`, mostra o vídeo local (mudo).
 * - Para os outros, `extra.conteudo` substitui o placeholder (vídeo que estou assistindo,
 *   ou o botão "Assistir") e `extra.acao` vai na legenda ("Parar de assistir").
 */
export function areaTela(
	m: Membro,
	meuId: string,
	miniatura: HTMLVideoElement | null = null,
	extra: { conteudo?: Node; acao?: Node } = {},
): HTMLElement {
	const eu = m.id === meuId;
	const conteudo =
		eu && miniatura
			? miniatura
			: !eu && extra.conteudo
				? extra.conteudo
				: el(
						'div',
						{ class: 'area-tela-vazia' },
						el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
						el('span', {}, eu ? 'Sua tela aparece aqui quando você compartilhar' : 'Sem transmissão'),
					);
	return el(
		'figure',
		{ class: `area-tela${m.ao_vivo ? ' area-tela-ao-vivo' : ''}`, 'data-membro': m.id },
		conteudo,
		el(
			'figcaption',
			{ class: 'area-tela-legenda' },
			el('span', { class: 'membro-nick' }, m.nick),
			eu && el('span', { class: 'voce' }, '(você)'),
			m.ao_vivo && el('span', { class: 'selo-ao-vivo' }, 'AO VIVO', m.audio && iconeSom()),
			!eu && extra.acao,
		),
	);
}

const TEXTO_ESTADO: Record<EstadoAssistir, string> = {
	conectando: 'Conectando…',
	ao_vivo: 'Ao vivo',
	falhou: 'Falhou',
};

/** Uma tela que estou assistindo: o palco (com o <video>) sobrevive aos redesenhos da grade. */
type Visao = {
	palco: HTMLElement;
	video: HTMLVideoElement;
	rotulo: HTMLElement;
	/** "Clique para ativar o som": o navegador bloqueou o som ou o modo eco silenciou. */
	botaoSom: HTMLButtonElement;
	avisoEco: HTMLElement;
	botaoTentar: HTMLButtonElement;
	botaoParar: HTMLButtonElement;
	barra: HTMLElement;
	botaoMudo: HTMLButtonElement;
	volume: HTMLInputElement;
};

/**
 * Toca o vídeo recebido COM som. Se o navegador bloquear o autoplay com som
 * (NotAllowedError), toca mudo e mostra "Clique para ativar o som".
 */
export function tocarComSom(video: HTMLVideoElement, botaoSom: Pick<HTMLElement, 'hidden'>): Promise<void> {
	video.muted = false;
	return video.play().then(
		() => {
			botaoSom.hidden = true;
		},
		(erro: unknown) => {
			if ((erro as { name?: string })?.name !== 'NotAllowedError') return;
			video.muted = true;
			botaoSom.hidden = false;
			return video.play().catch(() => {});
		},
	);
}

/**
 * Como uma tela assistida começa a tocar: no modo eco, sempre muda (com aviso);
 * senão tenta com som (o navegador ainda pode bloquear: ver tocarComSom).
 */
export function inicioDoSom(modoEco: boolean): 'mudo_eco' | 'com_som' {
	return modoEco ? 'mudo_eco' : 'com_som';
}

export function criarTelaSala(acoes: AcoesSala, cap: Capacidade): TelaSala {
	const titulo = el('h1', { class: 'titulo' });
	const contagem = el('span', { class: 'sala-contagem' });
	const grade = el('section', { class: 'grade-telas', 'aria-label': 'Telas da sala' });
	const vazio = el(
		'div',
		{ class: 'grade-vazia' },
		el('img', { class: 'grade-vazia-rato', src: '/logo-256.png', alt: '', width: '112', height: '112' }),
		el('p', { class: 'grade-vazia-titulo' }, TEXTO_SALA.vazio_titulo),
		el('p', { class: 'discreto' }, cap.tela ? TEXTO_SALA.vazio_compartilhar : TEXTO_SALA.vazio_assistir),
	);
	const lista = el('ul', { class: 'lista-membros' });
	const botaoSair = el('button', { type: 'button', class: 'botao' }, 'Sair da sala');
	botaoSair.addEventListener('click', () => acoes.aoSair());

	// ---------- controles de compartilhar ----------
	const botaoCompartilhar = el('button', { type: 'button', class: 'botao botao-primario' }, 'Compartilhar tela');
	const statusCaptura = el('p', { class: 'status status-captura', role: 'status' });
	let fonte: FonteAudio = 'auto';
	botaoCompartilhar.addEventListener('click', () => acoes.aoCompartilhar(fonte));
	const linhaCompartilhar = el('div', { class: 'compartilhar-linha' }, botaoCompartilhar);

	// "Avançado" (fechado): o áudio é automático (auxiliar se disponível, senão o do navegador).
	const opcoesAudio: Record<FonteAudio, HTMLButtonElement> = {
		auto: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: TEXTO_AUDIO.auto_dica }, TEXTO_AUDIO.auto),
		navegador: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: TEXTO_AUDIO.navegador_dica }, TEXTO_AUDIO.navegador),
		nenhum: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: TEXTO_AUDIO.nenhum_dica }, TEXTO_AUDIO.nenhum),
	};
	opcoesAudio.navegador.disabled = !cap.audio;
	for (const f of ['auto', 'navegador', 'nenhum'] as const) opcoesAudio[f].addEventListener('click', () => acoes.aoFonteAudio(f));
	const botaoInstalar = el('button', { type: 'button', class: 'botao botao-pequeno' }, TEXTO_AUDIO.instalar);
	botaoInstalar.addEventListener('click', () => acoes.aoInstalarAuxiliar());
	const avancado = el(
		'details',
		{ class: 'auxiliar-manual avancado' },
		el('summary', { class: 'discreto' }, 'Avançado'),
		el('div', { class: 'qualidade', role: 'group', 'aria-label': 'Áudio da sua transmissão' }, el('span', { class: 'discreto' }, 'Áudio:'), opcoesAudio.auto, opcoesAudio.navegador, opcoesAudio.nenhum),
		el('div', { class: 'auxiliar-linha' }, botaoInstalar, el('span', { class: 'discreto' }, TEXTO_AUDIO.instalar_dica)),
	);
	// Painel do auxiliar: estado, código, medidor e sincronia. Fica visível durante a transmissão.
	const pontoAuxiliar = el('span', { class: 'auxiliar-ponto', 'aria-hidden': 'true' });
	const textoAuxiliar = el('span', {});
	const estadoAuxiliar = el('p', { class: 'auxiliar-estado', role: 'status' }, pontoAuxiliar, textoAuxiliar);
	const campoCodigo = el('input', { type: 'text', class: 'auxiliar-campo', maxlength: '9', autocomplete: 'off', spellcheck: 'false', placeholder: 'ABC 234', 'aria-label': 'Código do auxiliar' });
	const formCodigo = el(
		'form',
		{ class: 'auxiliar-codigo' },
		el('span', { class: 'discreto' }, 'Código do auxiliar:'),
		campoCodigo,
		el('button', { type: 'submit', class: 'botao botao-pequeno' }, 'Conectar'),
	);
	formCodigo.addEventListener('submit', (e) => {
		e.preventDefault();
		acoes.aoConectarAuxiliar(campoCodigo.value);
	});
	const barraNivel = el('span', { class: 'medidor-barra' });
	const medidor = el('span', { class: 'medidor', role: 'meter', 'aria-label': 'Nível do áudio do auxiliar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, barraNivel);
	const detalheNivel = el('span', { class: 'discreto' });
	const atraso = el('input', { type: 'range', class: 'volume', min: '0', max: String(MAX_ATRASO_MS), step: '10', value: '0', 'aria-label': 'Atraso do áudio em milissegundos' });
	const valorAtraso = el('output', { class: 'discreto' }, '0 ms');
	atraso.addEventListener('input', () => {
		valorAtraso.textContent = `${atraso.value} ms`;
		acoes.aoAtrasoAuxiliar(Number(atraso.value));
	});
	const linhaAudio = el(
		'div',
		{ class: 'auxiliar-linha' },
		el('span', { class: 'discreto' }, 'Nível:'),
		medidor,
		detalheNivel,
		el('span', { class: 'discreto', title: 'Se o som chega antes da imagem, aumente o atraso.' }, 'Atraso do áudio:'),
		atraso,
		valorAtraso,
	);
	const botaoAbrir = el('button', { type: 'button', class: 'botao botao-pequeno' }, TEXTO_AUXILIAR.abrir);
	botaoAbrir.addEventListener('click', () => acoes.aoAbrirAuxiliar());
	const caixaExcluir = el('input', { type: 'checkbox' });
	caixaExcluir.checked = true;
	caixaExcluir.addEventListener('change', () => acoes.aoExcluirNavegador(caixaExcluir.checked));
	const linhaOpcoes = el(
		'div',
		{ class: 'auxiliar-linha' },
		botaoAbrir,
		el('label', { class: 'auxiliar-opcao' }, caixaExcluir, el('span', {}, TEXTO_AUXILIAR.excluir_navegador)),
	);
	const dicaAba = el('p', { class: 'discreto' }, TEXTO_AUXILIAR.dica_aba);
	// O código à mão fica escondido: com o pragas:// o site gera e entrega o código sozinho.
	const manual = el('details', { class: 'auxiliar-manual' }, el('summary', { class: 'discreto' }, TEXTO_AUXILIAR.codigo_manual), formCodigo);
	// Instalar: 3 passos, com o aviso do SmartScreen. Aberto enquanto o auxiliar nunca conectou neste navegador.
	const linkBaixar = el('a', { class: 'botao botao-pequeno', href: URL_DOWNLOAD_AUXILIAR, download: 'pragas-auxiliar.exe' }, textoBaixarAuxiliar(null));
	const semArquivo = el('p', { class: 'discreto' }, TEXTO_AUXILIAR.sem_arquivo);
	semArquivo.hidden = true;
	const instalar = el(
		'details',
		{ class: 'auxiliar-manual' },
		el('summary', { class: 'discreto' }, TEXTO_AUXILIAR.instalar_titulo),
		el('ol', { class: 'auxiliar-passos' }, ...TEXTO_AUXILIAR.instalar_passos.map((p) => el('li', {}, p))),
		linkBaixar,
		semArquivo,
		el('p', { class: 'discreto' }, TEXTO_AUXILIAR.instalar_nota),
	);
	let instaladoAntes: boolean | null = null;
	const painelAuxiliar = el('div', { class: 'auxiliar' }, estadoAuxiliar, linhaOpcoes, dicaAba, instalar, manual, linhaAudio);
	painelAuxiliar.hidden = true;

	// Qualidade: vale antes e durante a transmissão (muda na hora para quem já assiste).
	const opcoesQualidade: Record<Qualidade, HTMLButtonElement> = {
		texto: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: 'Texto, código, planilha: mais nitidez' }, 'Texto'),
		jogo: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: 'Jogo, vídeo: mais fluidez' }, 'Jogo'),
		maximo: el('button', { type: 'button', class: 'segmento', 'aria-pressed': 'false', title: '60 fps: precisa de placa de vídeo e bastante upload' }, 'Máximo'),
	};
	const upload = el('span', { class: 'discreto', title: 'Upload estimado para cada pessoa que te assiste' });
	for (const q of ['texto', 'jogo', 'maximo'] as const) opcoesQualidade[q].addEventListener('click', () => acoes.aoQualidade(q));
	const seletorQualidade = el(
		'div',
		{ class: 'qualidade', role: 'group', 'aria-label': 'Qualidade da sua transmissão' },
		el('span', { class: 'discreto' }, 'Qualidade:'),
		opcoesQualidade.texto,
		opcoesQualidade.jogo,
		opcoesQualidade.maximo,
		upload,
	);

	const controles = cap.tela
		? el(
				'div',
				{ class: 'compartilhar' },
				linhaCompartilhar,
				painelAuxiliar,
				seletorQualidade,
				avancado,
				!cap.audio && el('p', { class: 'discreto' }, 'Compartilhar com áudio só funciona no Chrome/Edge do computador.'),
				statusCaptura,
			)
		: el('div', { class: 'compartilhar' }, el('p', { class: 'discreto' }, 'Compartilhar tela exige Chrome ou Edge no computador. Você ainda pode assistir às telas dos outros.'));

	// ---------- faixa fixa "Você está compartilhando" ----------
	const seloFaixa = el('span', { class: 'selo-ao-vivo' }, 'AO VIVO');
	const listaAvisos = el('ul', { class: 'faixa-avisos' });
	const avisoSobrecarga = el('p', { class: 'aviso-sobrecarga', role: 'status' });
	avisoSobrecarga.hidden = true;
	const listaDetalhes = el('ul', {});
	const detalhes = el('details', { class: 'detalhes-envio' }, el('summary', {}, 'Detalhes da transmissão'), listaDetalhes);
	detalhes.hidden = true;
	const botaoParar = el('button', { type: 'button', class: 'botao botao-parar botao-grande' }, 'Parar');
	botaoParar.addEventListener('click', () => acoes.aoParar());
	const faixa = el(
		'div',
		{ class: 'faixa-compartilhando', role: 'region', 'aria-label': 'Você está compartilhando' },
		el('div', { class: 'faixa-texto' }, el('strong', {}, 'Você está compartilhando'), seloFaixa, listaAvisos, avisoSobrecarga, detalhes),
		botaoParar,
	);
	faixa.hidden = true;

	const raiz = el(
		'div',
		{ class: 'tela-sala' },
		faixa,
		el(
			'header',
			{ class: 'topo' },
			el('img', { class: 'logo logo-topo', src: '/logo-256.png', alt: 'Pragas Club', width: '56', height: '56' }),
			el('div', { class: 'topo-titulo' }, titulo),
			botaoSair,
		),
		controles,
		el(
			'div',
			{ class: 'sala-corpo' },
			el('div', { class: 'sala-telas' }, vazio, grade),
			el(
				'aside',
				{ class: 'cartao no-lobby', 'aria-labelledby': 'titulo-na-sala' },
				el('header', { class: 'sala-topo' }, el('h2', { class: 'sala-nome', id: 'titulo-na-sala' }, 'Na sala'), contagem),
				lista,
			),
		),
	);

	let miniatura: HTMLVideoElement | null = null;
	let ultimo: { sala: SalaLobby; meuId: string } | null = null;
	let eco = false;
	let textoEco: string = TEXTO_SALA.eco_assistir;
	const visoes = new Map<string, Visao>();
	/** Cartões já montados, reaproveitados enquanto nada visível mudar (a tela cheia não cai). */
	const cartoes = new Map<string, { assinatura: string; figura: HTMLElement }>();
	/** Quem está ampliado (ocupa a largura toda da grade). */
	let ampliado: string | null = null;

	function alternarAmpliar(id: string): void {
		ampliado = ampliado === id ? null : id;
		desenharGrade();
	}

	// Esc sai do ampliado (a tela cheia o navegador já fecha sozinho com Esc).
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && ampliado && !document.fullscreenElement) {
			ampliado = null;
			desenharGrade();
		}
	});

	function atualizarSom(v: Visao): void {
		const mudo = v.video.muted;
		v.botaoMudo.textContent = mudo ? 'Ativar som' : 'Silenciar';
		v.botaoMudo.setAttribute('aria-pressed', String(mudo));
		v.volume.value = String(v.video.volume);
	}

	function criarVisao(alvo: string): Visao {
		const video = el('video', { class: 'area-tela-video', autoplay: '', playsinline: '' });
		video.playsInline = true; // no iPhone, toca dentro da página (sem abrir em tela cheia)
		video.title = 'Clique para ampliar';
		video.addEventListener('click', () => alternarAmpliar(alvo));
		const rotulo = el('span', { class: 'estado-assistir', role: 'status' });
		const botaoSom = el('button', { type: 'button', class: 'botao botao-primario botao-som' }, 'Clique para ativar o som');
		botaoSom.hidden = true;
		const avisoEco = el('p', { class: 'aviso-eco' }, textoEco);
		avisoEco.hidden = true;
		const botaoTentar = el('button', { type: 'button', class: 'botao' }, 'Tentar de novo');
		botaoTentar.addEventListener('click', () => acoes.aoAssistir(alvo));
		const botaoParar = el('button', { type: 'button', class: 'botao botao-pequeno' }, 'Parar de assistir');
		botaoParar.addEventListener('click', () => acoes.aoPararAssistir(alvo));

		// Barra de som e tamanho (some quando não há vídeo).
		const botaoMudo = el('button', { type: 'button', class: 'botao botao-pequeno', 'aria-pressed': 'false' }, 'Silenciar');
		const volume = el('input', { type: 'range', class: 'volume', min: '0', max: '1', step: '0.05', value: '1', 'aria-label': 'Volume' });
		const botaoAmpliar = el('button', { type: 'button', class: 'botao botao-pequeno' }, 'Ampliar');
		const botaoCheia = el('button', { type: 'button', class: 'botao botao-pequeno' }, 'Tela cheia');
		botaoCheia.hidden = !document.fullscreenEnabled;
		const barra = el('div', { class: 'palco-barra' }, botaoMudo, volume, el('span', { class: 'espaco' }), botaoAmpliar, botaoCheia);
		barra.hidden = true;

		const palco = el(
			'div',
			{ class: 'palco' },
			video,
			rotulo,
			el('div', { class: 'palco-acoes' }, botaoSom, avisoEco, botaoTentar),
			barra,
		);
		const v: Visao = { palco, video, rotulo, botaoSom, avisoEco, botaoTentar, botaoParar, barra, botaoMudo, volume };

		const ativarSom = () => {
			video.muted = false;
			if (video.volume === 0) video.volume = 1;
			video.play().catch(() => {});
			botaoSom.hidden = true;
			avisoEco.hidden = true;
			atualizarSom(v);
		};
		botaoSom.addEventListener('click', ativarSom);
		botaoMudo.addEventListener('click', () => {
			if (video.muted) ativarSom();
			else {
				video.muted = true;
				atualizarSom(v);
			}
		});
		volume.addEventListener('input', () => {
			video.volume = Number(volume.value);
			// Mexer no volume para cima tira do mudo (como em qualquer player).
			if (video.volume > 0 && video.muted) ativarSom();
			else atualizarSom(v);
		});
		botaoAmpliar.addEventListener('click', () => alternarAmpliar(alvo));
		botaoCheia.addEventListener('click', () => {
			if (document.fullscreenElement === palco) void document.exitFullscreen();
			else palco.requestFullscreen().catch(() => {});
		});
		palco.addEventListener('fullscreenchange', () => {
			botaoCheia.textContent = document.fullscreenElement === palco ? 'Sair da tela cheia' : 'Tela cheia';
		});
		video.addEventListener('volumechange', () => atualizarSom(v));
		return v;
	}

	function botaoAssistir(alvo: string): HTMLElement {
		const b = el('button', { type: 'button', class: 'botao botao-primario' }, 'Assistir');
		b.addEventListener('click', () => acoes.aoAssistir(alvo));
		return el(
			'div',
			{ class: 'area-tela-vazia' },
			el('img', { class: 'area-tela-rato', src: '/favicon-192.png', alt: '', width: '48', height: '48' }),
			b,
		);
	}

	function montarCartao(m: Membro, meuId: string): HTMLElement {
		const v = visoes.get(m.id);
		if (m.id === meuId) return areaTela(m, meuId, miniatura);
		if (v) return areaTela(m, meuId, null, { conteudo: v.palco, acao: v.botaoParar });
		return areaTela(m, meuId, null, { conteudo: botaoAssistir(m.id) });
	}

	function desenharGrade(): void {
		if (!ultimo) return;
		const { sala, meuId } = ultimo;
		const membros = membrosNaGrade(sala, meuId, miniatura !== null, new Set(visoes.keys()));
		vazio.hidden = membros.length > 0;
		grade.hidden = membros.length === 0;
		if (ampliado && !membros.some((m) => m.id === ampliado)) ampliado = null;

		const desejados = membros.map((m) => {
			const tipo = m.id === meuId ? 'eu' : visoes.has(m.id) ? 'visao' : 'assistir';
			const assinatura = `${tipo}|${m.nick}|${m.ao_vivo}|${m.audio}`;
			let c = cartoes.get(m.id);
			if (!c || c.assinatura !== assinatura) {
				c = { assinatura, figura: montarCartao(m, meuId) };
				cartoes.set(m.id, c);
			}
			c.figura.classList.toggle('area-tela-ampliada', ampliado === m.id);
			return c.figura;
		});
		for (const id of [...cartoes.keys()]) if (!membros.some((m) => m.id === id)) cartoes.delete(id);

		// Move só o que está fora do lugar: um nó removido do documento sai da tela cheia.
		desejados.forEach((no, i) => {
			if (grade.children[i] !== no) grade.insertBefore(no, grade.children[i] ?? null);
		});
		while (grade.children.length > desejados.length) grade.lastElementChild!.remove();

		// Mover um <video> no DOM pode pausá-lo: garante que continuam rodando.
		if (miniatura?.paused) miniatura.play().catch(() => {});
		for (const v of visoes.values()) if (v.video.srcObject && v.video.paused) v.video.play().catch(() => {});
	}

	return {
		raiz,
		atualizar(sala, meuId) {
			ultimo = { sala, meuId };
			titulo.textContent = sala.nome;
			document.title = `${sala.nome} · Pragas Telas`;
			const qtd = sala.membros.length;
			contagem.textContent = `${qtd}/${LIMITE_POR_SALA}`;
			contagem.setAttribute('aria-label', `${qtd} de ${LIMITE_POR_SALA} pessoas`);
			lista.replaceChildren(...sala.membros.map((m) => itemMembro(m, meuId)));
			// O selo da faixa segue o que o SERVIDOR diz (ícone de som quando há áudio).
			const eu = sala.membros.find((m) => m.id === meuId);
			seloFaixa.replaceChildren('AO VIVO', ...(eu?.audio ? [iconeSom()] : []));
			desenharGrade();
		},
		compartilhando(faixaVideo, avisos = []) {
			if (miniatura) miniatura.srcObject = null;
			miniatura = faixaVideo ? miniaturaLocal(faixaVideo) : null;
			if (miniatura && ultimo) {
				const meuId = ultimo.meuId;
				miniatura.title = 'Clique para ampliar';
				miniatura.addEventListener('click', () => alternarAmpliar(meuId));
			}
			if (ultimo) cartoes.delete(ultimo.meuId); // a miniatura mudou: remonta o meu cartão
			faixa.hidden = !faixaVideo;
			linhaCompartilhar.hidden = !!faixaVideo;
			listaAvisos.replaceChildren(...avisos.map((a) => el('li', {}, a)));
			if (faixaVideo) statusCaptura.textContent = '';
			desenharGrade();
		},
		status(texto) {
			statusCaptura.textContent = texto;
		},
		ocupado(sim) {
			botaoCompartilhar.disabled = sim;
			botaoCompartilhar.textContent = sim ? 'Escolha a tela…' : 'Compartilhar tela';
		},
		estadoAssistir(alvo, estado) {
			let v = visoes.get(alvo);
			if (estado === null) {
				if (v) {
					if (document.fullscreenElement === v.palco) void document.exitFullscreen();
					v.video.srcObject = null;
				}
				visoes.delete(alvo);
				desenharGrade();
				return;
			}
			if (!v) {
				v = criarVisao(alvo);
				visoes.set(alvo, v);
			}
			v.rotulo.textContent = TEXTO_ESTADO[estado];
			v.rotulo.className = `estado-assistir estado-${estado}`;
			v.botaoTentar.hidden = estado !== 'falhou';
			v.barra.hidden = estado === 'falhou';
			if (estado !== 'ao_vivo') {
				v.botaoSom.hidden = true;
				v.avisoEco.hidden = true;
				if (estado === 'falhou') v.video.srcObject = null;
			}
			desenharGrade();
		},
		midiaAssistir(alvo, stream) {
			const v = visoes.get(alvo);
			if (!v || v.video.srcObject === stream) return;
			// Conexão refeita por quem transmite (troca de preset): mantém o mudo que já estava.
			const continuaMudo = v.video.srcObject !== null && v.video.muted;
			v.video.srcObject = stream;
			if (continuaMudo) {
				v.video.play().catch(() => {});
			} else if (inicioDoSom(eco) === 'mudo_eco') {
				v.video.muted = true;
				v.botaoSom.hidden = false;
				v.avisoEco.hidden = false;
				v.video.play().catch(() => {});
			} else {
				void tocarComSom(v.video, v.botaoSom);
			}
			atualizarSom(v);
		},
		qualidade(q) {
			for (const k of ['texto', 'jogo', 'maximo'] as const) opcoesQualidade[k].setAttribute('aria-pressed', String(k === q));
			upload.textContent = estimativaUpload(q);
		},
		detalhes(linhas) {
			detalhes.hidden = linhas.length === 0;
			listaDetalhes.replaceChildren(
				...linhas.map((l) => {
					const nick = ultimo?.sala.membros.find((m) => m.id === l.id)?.nick ?? '?';
					return el('li', {}, el('strong', {}, nick), `: ${l.texto}`);
				}),
			);
		},
		sobrecarga(texto) {
			avisoSobrecarga.hidden = texto === null;
			avisoSobrecarga.textContent = texto ?? '';
		},
		fonteAudio(f) {
			fonte = f;
			for (const k of ['auto', 'navegador', 'nenhum'] as const) opcoesAudio[k].setAttribute('aria-pressed', String(k === f));
		},
		painelAuxiliar(visivel) {
			painelAuxiliar.hidden = !visivel;
		},
		mostrarInstalacao() {
			instalar.hidden = false;
			instalar.open = true;
			instalar.scrollIntoView({ block: 'nearest' });
		},
		auxiliar(estado, info, erroCaptura, instalado) {
			textoAuxiliar.textContent = textoEstadoAuxiliar(estado, info, erroCaptura, instalado);
			const ok = estado === 'conectado' && !erroCaptura;
			const procurando = estado === 'conectando' || estado === 'abrindo' || estado === 'reconectando' || estado === 'nao_encontrado';
			pontoAuxiliar.className = `auxiliar-ponto${ok ? ' auxiliar-ponto-ok' : procurando ? ' auxiliar-ponto-procurando' : ''}`;
			botaoAbrir.hidden = estado === 'conectado' || estado === 'abrindo';
			instalar.hidden = estado === 'conectado';
			if (instalado !== instaladoAntes) {
				instalar.open = !instalado; // só quando muda: não briga com quem abriu ou fechou à mão
				instaladoAntes = instalado;
			}
			manual.hidden = !pedeCodigo(estado);
			if (estado === 'codigo_incorreto' || estado === 'sem_codigo') manual.open = true;
			linhaAudio.hidden = estado !== 'conectado';
			if (estado !== 'conectado') {
				barraNivel.style.width = '0%';
				detalheNivel.textContent = '';
			}
		},
		nivelAuxiliar(m) {
			const pct = Math.round(fracaoDoMedidor(m.pico) * 100);
			barraNivel.style.width = `${pct}%`;
			medidor.setAttribute('aria-valuenow', String(pct));
			detalheNivel.textContent = `buffer ${m.bufferMs} ms${m.engasgos ? ` · ${m.engasgos} engasgo(s)` : ''}`;
		},
		versaoAuxiliar(publicada, existe) {
			linkBaixar.textContent = textoBaixarAuxiliar(publicada);
			linkBaixar.hidden = !existe;
			semArquivo.hidden = existe;
		},
		valoresAuxiliar(codigo, atrasoMs, excluirNavegador) {
			campoCodigo.value = codigo;
			caixaExcluir.checked = excluirNavegador;
			atraso.value = String(atrasoMs);
			valorAtraso.textContent = `${atraso.value} ms`;
		},
		modoEco(ativo, texto = TEXTO_SALA.eco_assistir) {
			eco = ativo;
			textoEco = texto;
			for (const v of visoes.values()) {
				v.avisoEco.textContent = texto;
				if (ativo && v.video.srcObject && !v.video.muted) {
					// Já estava tocando com som: silencia agora, senão volta para a minha transmissão.
					v.video.muted = true;
					v.botaoSom.hidden = false;
					v.avisoEco.hidden = false;
				} else if (!ativo) {
					v.avisoEco.hidden = true;
				}
			}
		},
	};
}
