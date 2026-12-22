// Lado do site da integração com o auxiliar nativo: protocolo, buffer anti-engasgo,
// conexão (estados e permissão de rede local), escolha da fonte de áudio e fallback.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BASE_MS, BufferPcm, fracaoDoMedidor } from '../src/cliente/auxiliar/buffer';
import { ConexaoAuxiliar, ESPERA_ABRINDO_MS, ESPERA_ABRIR_MS, ESPERA_PROCURAR_MS, ESPERA_RECONECTAR_MS, ESPERA_RECUSA_MS, permissaoRedeLocal, RECUSAS_ABRINDO, TENTATIVAS_ABRINDO, type EstadoPermissao, type SocketAuxiliar } from '../src/cliente/auxiliar/conexao';
import { ALFABETO_CODIGO, ESQUEMA_AUXILIAR, FECHAMENTO_AUXILIAR, lerMsgAuxiliar, lerVersaoPublicada, URL_DOWNLOAD_AUXILIAR, URL_VERSAO_AUXILIAR, normalizarCodigo, novoCodigoSessao, PORTA_AUXILIAR, TAMANHO_CODIGO_SESSAO, URL_AUXILIAR, urlIniciar, VERSAO_AUXILIAR } from '../src/cliente/auxiliar/protocolo';
import { deveBaixarAuxiliar, ehWindows, fonteInicial, planoDeAudio } from '../src/cliente/captura';
import { pedeCodigo } from '../src/cliente/ui/telaSala';
import { textoBaixarAuxiliar, TEXTO_AUXILIAR, textoEstadoAuxiliar } from '../src/cliente/ui/textos';

const RAIZ = join(import.meta.dirname, '..');
const lerArquivo = (p: string) => readFileSync(join(RAIZ, p), 'utf8');

describe('protocolo do auxiliar', () => {
	it('só fala com 127.0.0.1, na porta fixa documentada', () => {
		expect(URL_AUXILIAR).toBe('ws://127.0.0.1:47913/audio');
		expect(lerArquivo('docs/AUXILIAR.md')).toContain(String(PORTA_AUXILIAR));
	});

	it('porta, versão, caminho e códigos de fechamento batem com o auxiliar em C#', () => {
		const servidor = lerArquivo('auxiliar/Servidor.cs');
		expect(servidor).toMatch(new RegExp(`PORTA_PADRAO = ${PORTA_AUXILIAR};`));
		expect(servidor).toMatch(new RegExp(`VERSAO = ${VERSAO_AUXILIAR};`));
		expect(lerArquivo('auxiliar/Handshake.cs')).toContain('CAMINHO = "/audio"');
		const c = FECHAMENTO_AUXILIAR;
		expect(servidor).toContain(
			`MENSAGEM_INVALIDA = ${c.mensagem_invalida}, TOKEN_INCORRETO = ${c.token_incorreto}, SUBSTITUIDA = ${c.substituida}, VERSAO = ${c.versao_incompativel}, TEMPO_ESGOTADO = ${c.tempo_esgotado}, OCUPADO = ${c.ocupado}`,
		);
	});

	it('a origem de produção do auxiliar é a do site publicado (docs/DEPLOY.md)', () => {
		const origem = /ORIGENS_PRODUCAO = \["([^"]+)"\]/.exec(lerArquivo('auxiliar/Handshake.cs'))?.[1];
		expect(origem).toBeTruthy();
		expect(lerArquivo('docs/DEPLOY.md')).toContain(origem!);
	});

	it('normaliza o código digitado ("k7p 29q", "K7P-29Q")', () => {
		expect(normalizarCodigo(' k7p 29q ')).toBe('K7P29Q');
		expect(normalizarCodigo('K7P-29Q')).toBe('K7P29Q');
	});

	it('lê as mensagens conhecidas e recusa o resto', () => {
		expect(lerMsgAuxiliar('{"tipo":"pronto","versao":1,"taxa":48000,"canais":2,"formato":"s16le"}')?.tipo).toBe('pronto');
		expect(lerMsgAuxiliar('{"tipo":"pronto","versao":1,"taxa":44100,"canais":2,"formato":"s16le"}')).toBeNull();
		expect(lerMsgAuxiliar('{"tipo":"estado","fonte":"wasapi","excluindo":"Discord.exe","discords":1}')).toEqual({ tipo: 'estado', fonte: 'wasapi', excluindo: 'Discord.exe', discords: 1, navegador: null });
		expect(lerMsgAuxiliar('{"tipo":"estado","fonte":"wasapi","excluindo":null}')).toEqual({ tipo: 'estado', fonte: 'wasapi', excluindo: null, discords: 0, navegador: null });
		expect(lerMsgAuxiliar('{"tipo":"erro","codigo":"token_incorreto"}')).toEqual({ tipo: 'erro', codigo: 'token_incorreto' });
		for (const t of ['nada', '[]', 'null', '{"tipo":"outro"}', '{"tipo":"estado","fonte":"x","excluindo":null}']) expect(lerMsgAuxiliar(t), t).toBeNull();
	});
});

// ---------------- buffer anti-engasgo ----------------

const TAXA = 48000;
const BLOCO = 128;

/** PCM estéreo s16 com `quadros` quadros, todos com o valor dado. */
function pcm(quadros: number, valor = 1000): Int16Array {
	return new Int16Array(quadros * 2).fill(valor);
}

/**
 * Simula `segundos` de áudio: o auxiliar manda pacotes de 10 ms num relógio `deriva` mais
 * rápido (+) ou mais lento (-), e o worklet lê blocos de 128. Devolve os níveis medidos (ms).
 */
function simular(b: BufferPcm, segundos: number, deriva = 0, taxaSaida = TAXA): number[] {
	const saidaE = new Float32Array(BLOCO);
	const saidaD = new Float32Array(BLOCO);
	const niveis: number[] = [];
	let enviados = 0;
	const blocos = Math.round((segundos * taxaSaida) / BLOCO);
	for (let i = 1; i <= blocos; i++) {
		const t = (i * BLOCO) / taxaSaida;
		while (enviados + 480 <= t * TAXA * (1 + deriva)) {
			b.escrever(pcm(480));
			enviados += 480;
		}
		b.ler(saidaE, saidaD);
		if (i % 100 === 0) niveis.push(b.nivelMs);
	}
	return niveis;
}

describe('buffer anti-engasgo (BufferPcm)', () => {
	it('toca silêncio até juntar o alvo (base de 50 ms) e depois toca o PCM', () => {
		const b = new BufferPcm(TAXA);
		const e = new Float32Array(BLOCO);
		const d = new Float32Array(BLOCO);
		b.escrever(pcm(TAXA * 0.03));
		expect(b.ler(e, d)).toBe(false);
		expect(e.every((x) => x === 0)).toBe(true);
		b.escrever(pcm(TAXA * 0.03));
		expect(b.ler(e, d)).toBe(true);
		expect(e[0]).toBeCloseTo(1000 / 32768, 6);
		expect(d[BLOCO - 1]).toBeCloseTo(1000 / 32768, 6);
		expect(b.alvoMs).toBe(BASE_MS);
	});

	it('mantém os canais separados (estéreo intercalado E, D)', () => {
		const b = new BufferPcm(TAXA);
		const dados = new Int16Array(TAXA * 0.1 * 2);
		for (let i = 0; i < dados.length; i += 2) {
			dados[i] = 3000;
			dados[i + 1] = -3000;
		}
		b.escrever(dados);
		const e = new Float32Array(BLOCO);
		const d = new Float32Array(BLOCO);
		b.ler(e, d);
		expect(e.every((x) => x > 0) && d.every((x) => x < 0)).toBe(true);
	});

	it('relógios iguais: nível estável perto do alvo, sem engasgo nem descarte', () => {
		const b = new BufferPcm(TAXA);
		const niveis = simular(b, 30);
		expect(b.engasgos).toBe(0);
		expect(b.descartes).toBe(0);
		for (const n of niveis.slice(10)) expect(Math.abs(n - BASE_MS)).toBeLessThan(15);
	});

	it.each([0.003, -0.003])('deriva de relógio de %s: corrige sem engasgo nem descarte', (deriva) => {
		const b = new BufferPcm(TAXA);
		const niveis = simular(b, 120, deriva);
		expect(b.engasgos).toBe(0);
		expect(b.descartes).toBe(0);
		for (const n of niveis.slice(-50)) expect(Math.abs(n - BASE_MS)).toBeLessThan(25);
	});

	it('AudioContext em 44,1 kHz: reamostra 48 kHz sem acumular nem faltar', () => {
		const b = new BufferPcm(TAXA, 44100);
		simular(b, 60, 0, 44100);
		expect(b.engasgos).toBe(0);
		expect(b.descartes).toBe(0);
		expect(Math.abs(b.nivelMs - BASE_MS)).toBeLessThan(20);
	});

	it('faltou áudio: conta um engasgo, toca silêncio e volta a juntar o alvo', () => {
		const b = new BufferPcm(TAXA);
		const e = new Float32Array(BLOCO);
		const d = new Float32Array(BLOCO);
		b.escrever(pcm(TAXA * 0.06));
		while (b.ler(e, d));
		expect(b.engasgos).toBe(1);
		expect(e.every((x) => x === 0)).toBe(true);
		b.escrever(pcm(TAXA * 0.02));
		expect(b.ler(e, d)).toBe(false); // ainda juntando
		b.escrever(pcm(TAXA * 0.04));
		expect(b.ler(e, d)).toBe(true);
	});

	it('chegou tudo de uma vez (aba travou): descarta o excesso e volta ao alvo', () => {
		const b = new BufferPcm(TAXA);
		b.escrever(pcm(TAXA * 0.5));
		expect(b.descartes).toBe(1);
		expect(b.nivelMs).toBeCloseTo(BASE_MS, 0);
	});

	it('atraso (sincronia): aumentar espera juntar; diminuir descarta na hora', () => {
		const b = new BufferPcm(TAXA, TAXA, 200);
		expect(b.alvoMs).toBe(BASE_MS + 200);
		simular(b, 5);
		expect(Math.abs(b.nivelMs - 250)).toBeLessThan(15);
		b.definirAtraso(0);
		expect(b.nivelMs).toBeCloseTo(BASE_MS, 0);
		b.definirAtraso(9999);
		expect(b.alvoMs).toBe(BASE_MS + 500); // teto
		b.definirAtraso(Number.NaN);
		expect(b.alvoMs).toBe(BASE_MS);
	});

	it('limpar: descarta o que sobrou (áudio velho depois de reconectar)', () => {
		const b = new BufferPcm(TAXA);
		b.escrever(pcm(TAXA * 0.1));
		b.limpar();
		expect(b.nivel).toBe(0);
	});

	it('medidor: -60 dB a 0 dB viram 0 a 1', () => {
		expect(fracaoDoMedidor(0)).toBe(0);
		expect(fracaoDoMedidor(1)).toBe(1);
		expect(fracaoDoMedidor(0.001)).toBeCloseTo(0, 5);
		expect(fracaoDoMedidor(Math.pow(10, -30 / 20))).toBeCloseTo(0.5, 5);
	});
});

// ---------------- conexão com o auxiliar ----------------

class SocketFalso implements SocketAuxiliar {
	binaryType = 'blob';
	onopen: (() => void) | null = null;
	onmessage: ((e: { data: unknown }) => void) | null = null;
	onclose: ((e: { code: number }) => void) | null = null;
	enviados: string[] = [];
	fechado: number | null = null;
	constructor(readonly url: string) {}
	send(d: string) {
		this.enviados.push(d);
	}
	close(c?: number) {
		this.fechado = c ?? 1005;
	}
	abrir() {
		this.onopen?.();
	}
	texto(o: object) {
		this.onmessage?.({ data: JSON.stringify(o) });
	}
	cair(code: number) {
		this.onclose?.({ code });
	}
}

const PRONTO = { tipo: 'pronto', versao: 1, taxa: 48000, canais: 2, formato: 's16le' };

function montar(permissao: EstadoPermissao = 'prompt') {
	const sockets: SocketFalso[] = [];
	const agendados: { fn: () => void; ms: number; cancelado: boolean }[] = [];
	const c = new ConexaoAuxiliar({
		criarSocket: (url) => {
			const s = new SocketFalso(url);
			sockets.push(s);
			return s;
		},
		permissao: () => Promise.resolve(permissao),
		agendar: (fn, ms) => {
			const a = { fn, ms, cancelado: false };
			agendados.push(a);
			return () => (a.cancelado = true);
		},
	});
	const estados: string[] = [];
	c.aoEstado((e) => estados.push(e));
	return { c, sockets, agendados, estados };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('conexão com o auxiliar (ConexaoAuxiliar)', () => {
	it('conecta em 127.0.0.1 e manda o "ola" com o código normalizado', () => {
		const { c, sockets } = montar();
		c.ligar('k7p 29q');
		expect(c.estado).toBe('conectando');
		expect(sockets[0]!.url).toBe(URL_AUXILIAR);
		expect(sockets[0]!.binaryType).toBe('arraybuffer');
		sockets[0]!.abrir();
		expect(JSON.parse(sockets[0]!.enviados[0]!)).toEqual({ tipo: 'ola', versao: 1, token: 'K7P29Q', substituir: true, excluir_navegador: true });
	});

	it('conexão automática (sem clique) e novas tentativas não tomam o auxiliar de outra aba', async () => {
		const { c, sockets, agendados } = montar();
		c.ligar('ABC234', false);
		sockets[0]!.abrir();
		expect(JSON.parse(sockets[0]!.enviados[0]!).substituir).toBe(false);
		sockets[0]!.texto({ tipo: 'erro', codigo: 'ocupado' });
		sockets[0]!.cair(4005);
		await tick();
		expect(c.estado).toBe('em_outra_aba');
		expect(agendados).toHaveLength(0);
		// Clique: toma o lugar; mas a nova tentativa depois de cair, não.
		c.ligar('ABC234');
		sockets[1]!.abrir();
		expect(JSON.parse(sockets[1]!.enviados[0]!).substituir).toBe(true);
		sockets[1]!.texto(PRONTO);
		sockets[1]!.cair(1006);
		agendados[0]!.fn();
		sockets[2]!.abrir();
		expect(JSON.parse(sockets[2]!.enviados[0]!).substituir).toBe(false);
	});

	it('sem código: pede o código e não abre conexão', () => {
		const { c, sockets } = montar();
		c.ligar('  ');
		expect(c.estado).toBe('sem_codigo');
		expect(sockets).toHaveLength(0);
	});

	it('"pronto": conectado, lembra o código e só então entrega o PCM', () => {
		const { c, sockets } = montar();
		const aceito = vi.fn();
		const pcmRecebido = vi.fn();
		c.aoAceito(aceito);
		c.aoPcm(pcmRecebido);
		c.ligar('ABC234');
		const s = sockets[0]!;
		s.abrir();
		s.onmessage?.({ data: new ArrayBuffer(8) }); // antes do pronto: ignorado
		expect(pcmRecebido).not.toHaveBeenCalled();
		s.texto(PRONTO);
		expect(c.estado).toBe('conectado');
		expect(aceito).toHaveBeenCalledWith('ABC234', null);
		s.onmessage?.({ data: new ArrayBuffer(8) });
		expect(pcmRecebido).toHaveBeenCalledTimes(1);
		s.texto({ tipo: 'estado', fonte: 'wasapi', excluindo: 'Discord.exe', discords: 1 });
		expect(c.info).toEqual({ fonte: 'wasapi', excluindo: 'Discord.exe', discords: 1, navegador: null });
		s.texto({ tipo: 'erro', codigo: 'captura_falhou', detalhe: 'IAudioClient.Start: 0x88890004' });
		expect(c.erroCaptura).toContain('0x88890004');
	});

	it('código incorreto (4001): para e NÃO tenta de novo (cada erro conta no auxiliar)', async () => {
		const { c, sockets, agendados } = montar();
		c.ligar('ERRADO');
		sockets[0]!.abrir();
		sockets[0]!.texto({ tipo: 'erro', codigo: 'token_incorreto' });
		sockets[0]!.cair(4001);
		await tick();
		expect(c.estado).toBe('codigo_incorreto');
		expect(agendados).toHaveLength(0);
	});

	it('outra aba tomou o lugar (4002) e versão incompatível (4003): param sem tentar de novo', async () => {
		for (const [codigo, estado] of [
			[4002, 'em_outra_aba'],
			[4003, 'versao_incompativel'],
		] as const) {
			const { c, sockets, agendados } = montar();
			c.ligar('ABC234');
			sockets[0]!.abrir();
			sockets[0]!.texto(PRONTO);
			sockets[0]!.cair(codigo);
			await tick();
			expect(c.estado).toBe(estado);
			expect(agendados).toHaveLength(0);
		}
	});

	it('caiu depois de conectado: "reconectando" e tenta de novo em 1 s', async () => {
		const { c, sockets, agendados } = montar();
		c.ligar('ABC234');
		sockets[0]!.abrir();
		sockets[0]!.texto(PRONTO);
		sockets[0]!.cair(1006);
		expect(c.estado).toBe('reconectando');
		expect(agendados[0]!.ms).toBe(ESPERA_RECONECTAR_MS);
		agendados[0]!.fn();
		expect(sockets).toHaveLength(2);
		// Ainda fechado: continua "reconectando" (não vira "não encontrado")
		sockets[1]!.cair(1006);
		await tick();
		expect(c.estado).toBe('reconectando');
		agendados.at(-1)!.fn();
		sockets[2]!.abrir();
		sockets[2]!.texto(PRONTO);
		expect(c.estado).toBe('conectado');
	});

	it('não abriu (auxiliar fechado): "não encontrado" e procura de novo a cada 4 s', async () => {
		const { c, sockets, agendados } = montar('prompt');
		c.ligar('ABC234');
		sockets[0]!.cair(1006);
		await tick();
		expect(c.estado).toBe('nao_encontrado');
		expect(agendados[0]!.ms).toBe(ESPERA_PROCURAR_MS);
	});

	it('permissão de rede local recusada: "bloqueado", com mensagem que explica como liberar', async () => {
		const { c, sockets } = montar('denied');
		c.ligar('ABC234');
		sockets[0]!.cair(1006);
		await tick();
		expect(c.estado).toBe('bloqueado');
		expect(textoEstadoAuxiliar('bloqueado', null, null)).toMatch(/Rede local/);
	});

	it('o navegador recusa até criar o WebSocket: "bloqueado"', () => {
		const c = new ConexaoAuxiliar({
			criarSocket: () => {
				throw new DOMException('inseguro', 'SecurityError');
			},
			permissao: () => Promise.resolve('desconhecido'),
			agendar: () => () => {},
		});
		c.ligar('ABC234');
		expect(c.estado).toBe('bloqueado');
	});

	it('desligar fecha a conexão, cancela a próxima tentativa e ignora eventos atrasados', async () => {
		const { c, sockets, agendados } = montar();
		c.ligar('ABC234');
		sockets[0]!.abrir();
		sockets[0]!.texto(PRONTO);
		sockets[0]!.cair(1006);
		c.desligar();
		expect(agendados[0]!.cancelado).toBe(true);
		expect(c.estado).toBe('desligado');
		c.ligar('ABC234');
		const s = sockets[1]!;
		c.desligar();
		expect(s.fechado).toBe(1000);
		s.cair(1000);
		await tick();
		expect(c.estado).toBe('desligado');
	});
});

describe('aberto pelo site (pragas://), encerrar e tirar o navegador da captura', () => {
	it('código de sessão: 16 caracteres do alfabeto do auxiliar, sem viés (descarta bytes >= 248)', () => {
		let n = 0;
		const bytes = (a: Uint8Array<ArrayBuffer>) => {
			for (let i = 0; i < a.length; i++) a[i] = (n++ * 37) % 256;
			return a;
		};
		const codigo = novoCodigoSessao(bytes);
		expect(codigo).toHaveLength(TAMANHO_CODIGO_SESSAO);
		expect([...codigo].every((ch) => ALFABETO_CODIGO.includes(ch))).toBe(true);
		// Só bytes altos (>= 248, que enviesariam): nunca usados; o gerador pede mais.
		let chamadas = 0;
		const ruins = (a: Uint8Array<ArrayBuffer>) => a.fill(chamadas++ < 2 ? 250 : 5);
		expect(novoCodigoSessao(ruins)).toBe(ALFABETO_CODIGO[5]!.repeat(16));
		expect(chamadas).toBe(3);
	});

	it('endereço exatamente no formato que o auxiliar aceita, e o alfabeto é o mesmo do C#', () => {
		expect(urlIniciar('ABCDEFGH23456789')).toBe('pragas://iniciar?token=ABCDEFGH23456789');
		expect(lerArquivo('auxiliar/Handshake.cs')).toContain(`ALFABETO = "${ALFABETO_CODIGO}"`);
		expect(lerArquivo('auxiliar/Instalacao.cs')).toContain(`ESQUEMA = "${ESQUEMA_AUXILIAR}"`);
	});

	it('abrir: espera o programa subir e tenta de meio em meio segundo até conectar', async () => {
		const { c, sockets, agendados } = montar();
		c.abrir('CODIGOSESSAO2345');
		expect(c.estado).toBe('abrindo');
		expect(sockets).toHaveLength(0);
		expect(agendados[0]!.ms).toBe(ESPERA_ABRIR_MS);
		agendados[0]!.fn();
		sockets[0]!.cair(1006); // ainda subindo
		await tick();
		expect(c.estado).toBe('abrindo');
		expect(agendados[1]!.ms).toBe(ESPERA_ABRINDO_MS);
		agendados[1]!.fn();
		sockets[1]!.abrir();
		expect(JSON.parse(sockets[1]!.enviados[0]!)).toMatchObject({ token: 'CODIGOSESSAO2345', substituir: true });
		sockets[1]!.texto(PRONTO);
		expect(c.estado).toBe('conectado');
	});

	it('abrir: desiste depois de ~20 s e cai no "não encontrado" de sempre', async () => {
		const { c, sockets, agendados } = montar();
		c.abrir('CODIGOSESSAO2345');
		for (let i = 0; i < TENTATIVAS_ABRINDO; i++) {
			agendados.at(-1)!.fn();
			sockets.at(-1)!.cair(1006);
			await tick();
		}
		expect(c.estado).toBe('nao_encontrado');
		expect(agendados.at(-1)!.ms).toBe(ESPERA_PROCURAR_MS);
	});

	it('abrir: código recusado poucas vezes (ainda a caminho do auxiliar já aberto), depois para', async () => {
		const { c, sockets, agendados } = montar();
		c.abrir('CODIGOSESSAO2345');
		for (let i = 0; i < RECUSAS_ABRINDO; i++) {
			agendados.at(-1)!.fn();
			sockets.at(-1)!.abrir();
			sockets.at(-1)!.cair(4001);
			await tick();
			expect(c.estado).toBe('abrindo');
			expect(agendados.at(-1)!.ms).toBe(ESPERA_RECUSA_MS);
		}
		const antes = agendados.length;
		agendados.at(-1)!.fn();
		sockets.at(-1)!.abrir();
		sockets.at(-1)!.cair(4001);
		await tick();
		expect(c.estado).toBe('codigo_incorreto');
		expect(agendados).toHaveLength(antes);
	});

	it('encerrar: manda {"tipo":"encerrar"} antes de fechar; sem conexão, não manda nada', () => {
		const { c, sockets } = montar();
		c.ligar('ABC234');
		sockets[0]!.abrir();
		sockets[0]!.texto(PRONTO);
		c.encerrar();
		expect(sockets[0]!.enviados.map((m) => JSON.parse(m))).toContainEqual({ tipo: 'encerrar' });
		expect(sockets[0]!.fechado).toBe(1000);
		expect(c.estado).toBe('desligado');
		c.encerrar(); // já desligado: sem erro
	});

	it('tirar o navegador da captura: vai no "ola" e, conectado, num "configurar"', () => {
		const { c, sockets } = montar();
		c.configurar(false); // antes de conectar: só guarda
		c.ligar('ABC234');
		sockets[0]!.abrir();
		expect(JSON.parse(sockets[0]!.enviados[0]!).excluir_navegador).toBe(false);
		sockets[0]!.texto(PRONTO);
		c.configurar(true);
		expect(JSON.parse(sockets[0]!.enviados.at(-1)!)).toEqual({ tipo: 'configurar', excluir_navegador: true });
		sockets[0]!.texto({ tipo: 'estado', fonte: 'wasapi', excluindo: 'Discord.exe', discords: 1, navegador: 'chrome.exe' });
		expect(c.info?.navegador).toBe('chrome.exe');
	});

	it('o "pronto" traz a versão do programa (para saber que o pragas:// está instalado)', () => {
		expect(lerMsgAuxiliar(JSON.stringify({ ...PRONTO, app: '1.2.3' }))).toMatchObject({ app: '1.2.3' });
		expect(lerMsgAuxiliar(JSON.stringify(PRONTO))).toMatchObject({ app: null });
	});
});

describe('baixar e instalar o auxiliar (etapa 3)', () => {
	it('o link de download e o versao.json estão onde o publicar-auxiliar grava', () => {
		const script = lerArquivo('scripts/publicar-auxiliar.mjs');
		expect(URL_DOWNLOAD_AUXILIAR).toBe('/auxiliar/pragas-auxiliar.exe');
		expect(URL_VERSAO_AUXILIAR).toBe('/auxiliar/versao.json');
		expect(script).toContain("join(RAIZ, 'public', 'auxiliar')");
		expect(script).toContain("const ARQUIVO = 'pragas-auxiliar.exe'");
		expect(script).toContain("'versao.json'");
		// O auxiliar procura a versão nova no mesmo endereço.
		expect(lerArquivo('auxiliar/Atualizacao.cs')).toContain('"/auxiliar/versao.json"');
		expect(lerArquivo('package.json')).toMatch(/"deploy": "node scripts\/publicar-auxiliar\.mjs && /);
	});

	it('lê o versao.json; o index.html que o Worker devolve para o que não existe vira "não publicado"', () => {
		expect(lerVersaoPublicada('{"versao":"1.0.0","arquivo":"pragas-auxiliar.exe","sha256":"ab","tamanho":11686090}')).toEqual({ versao: '1.0.0', tamanho: 11686090 });
		for (const t of ['<!doctype html><html>', '{}', '{"versao":"1.0","tamanho":10}', '{"versao":"1.0.0","tamanho":0}']) expect(lerVersaoPublicada(t), t).toBeNull();
	});

	it('botão com tamanho e versão, e os 3 passos com o aviso do SmartScreen', () => {
		expect(textoBaixarAuxiliar({ versao: '1.0.0', tamanho: 11686090 })).toBe('Baixar o auxiliar (11,1 MB, versão 1.0.0)');
		expect(textoBaixarAuxiliar(null)).toBe('Baixar o auxiliar');
		expect(TEXTO_AUXILIAR.instalar_passos).toHaveLength(3);
		expect(TEXTO_AUXILIAR.instalar_passos[1]).toMatch(/Mais informações.*Executar assim mesmo/);
	});
});

describe('permissão de rede local (nome muda entre versões do Chrome)', () => {
	it('tenta os nomes conhecidos em ordem e usa o primeiro que o navegador aceitar', async () => {
		const query = vi.fn(async ({ name }: { name: string }) => {
			if (name !== 'local-network') throw new TypeError('nome desconhecido');
			return { state: 'granted' } as PermissionStatus;
		});
		expect(await permissaoRedeLocal({ query })).toBe('granted');
		expect(query.mock.calls.map((c) => c[0].name)).toEqual(['loopback-network', 'local-network']);
	});

	it('sem nenhum nome conhecido (Firefox, Safari): "desconhecido"', async () => {
		expect(await permissaoRedeLocal({ query: () => Promise.reject(new TypeError()) })).toBe('desconhecido');
		expect(await permissaoRedeLocal(undefined)).toBe('desconhecido');
	});
});

// ---------------- fonte de áudio e fallback ----------------

const CHROME = { tela: true, audio: true };
const FIREFOX = { tela: true, audio: false };

describe('áudio automático (auxiliar se disponível, senão o navegador) e o "Avançado"', () => {
	it('padrão: automático; só "navegador" e "nenhum" escolhidos à mão ficam lembrados', () => {
		expect(fonteInicial(null)).toBe('auto');
		expect(fonteInicial('auxiliar')).toBe('auto'); // valor antigo
		expect(fonteInicial('lixo')).toBe('auto');
		expect(fonteInicial('navegador')).toBe('navegador');
		expect(fonteInicial('nenhum')).toBe('nenhum');
	});

	it('automático com auxiliar disponível: getDisplayMedia com audio:false e a trilha do auxiliar', () => {
		expect(planoDeAudio('auto', true, CHROME)).toEqual({ pedirAudioNavegador: false, usarAuxiliar: true });
		expect(planoDeAudio('auto', true, FIREFOX).usarAuxiliar).toBe(true);
	});

	it('FALLBACK: automático sem auxiliar → áudio do navegador, como antes (sem aviso)', () => {
		expect(planoDeAudio('auto', false, CHROME)).toEqual({ pedirAudioNavegador: true, usarAuxiliar: false });
		expect(planoDeAudio('auto', false, FIREFOX)).toEqual({ pedirAudioNavegador: false, usarAuxiliar: false });
	});

	it('"Do navegador" e "Nenhum" (Avançado) nunca usam o auxiliar', () => {
		for (const disponivel of [true, false]) {
			expect(planoDeAudio('navegador', disponivel, CHROME)).toEqual({ pedirAudioNavegador: true, usarAuxiliar: false });
			expect(planoDeAudio('nenhum', disponivel, CHROME)).toEqual({ pedirAudioNavegador: false, usarAuxiliar: false });
		}
	});

	it('Windows pelo sistema (userAgentData ou "Windows NT"), não pelo navegador', () => {
		expect(ehWindows({ userAgent: 'x', userAgentData: { platform: 'Windows' } })).toBe(true);
		expect(ehWindows({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/140.0' })).toBe(true);
		expect(ehWindows({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', userAgentData: { platform: 'macOS' } })).toBe(false);
		expect(ehWindows({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(false);
	});

	it('baixa o auxiliar sozinho só no automático, no Windows, publicado, sem auxiliar e uma vez', () => {
		const base = { fonte: 'auto' as const, disponivel: false, windows: true, publicado: true, jaBaixou: false };
		expect(deveBaixarAuxiliar(base)).toBe(true);
		expect(deveBaixarAuxiliar({ ...base, disponivel: true })).toBe(false);
		expect(deveBaixarAuxiliar({ ...base, windows: false })).toBe(false);
		expect(deveBaixarAuxiliar({ ...base, publicado: false })).toBe(false);
		expect(deveBaixarAuxiliar({ ...base, jaBaixou: true })).toBe(false);
		expect(deveBaixarAuxiliar({ ...base, fonte: 'navegador' })).toBe(false);
	});

	it('a tela principal não tem mais o seletor de áudio: ele fica no "Avançado"', () => {
		const tela = lerArquivo('src/cliente/ui/telaSala.ts');
		expect(tela).toMatch(/const linhaCompartilhar = el\('div', \{ class: 'compartilhar-linha' \}, botaoCompartilhar\);/);
		expect(tela).toMatch(/el\('summary', \{ class: 'discreto' \}, 'Avançado'\)/);
	});
	it('textos do estado: o que está sendo excluído, Discord fechado e tom de teste', () => {
		expect(textoEstadoAuxiliar('conectado', { fonte: 'wasapi', excluindo: 'Discord.exe', discords: 1, navegador: null }, null)).toBe('Conectado: som do PC sem o Discord.');
		expect(textoEstadoAuxiliar('conectado', { fonte: 'wasapi', excluindo: 'DiscordPTB.exe', discords: 2, navegador: null }, null)).toMatch(/sem o DiscordPTB.*2 Discords/);
		expect(textoEstadoAuxiliar('conectado', { fonte: 'wasapi', excluindo: null, discords: 0, navegador: null }, null)).toBe(TEXTO_AUXILIAR.conectado_sem_discord);
		expect(textoEstadoAuxiliar('conectado', { fonte: 'tom', excluindo: null, discords: 0, navegador: null }, null)).toBe(TEXTO_AUXILIAR.conectado_tom);
		expect(textoEstadoAuxiliar('conectado', null, 'x')).toBe(TEXTO_AUXILIAR.falha_captura);
		expect(textoEstadoAuxiliar('desligado', null, null)).toBe(TEXTO_AUXILIAR.desligado_novo);
		expect(textoEstadoAuxiliar('desligado', null, null, true)).toBe(TEXTO_AUXILIAR.desligado_instalado);
		// Navegador de fora: captura por app, todos os Discords ficam de fora.
		expect(textoEstadoAuxiliar('conectado', { fonte: 'wasapi', excluindo: 'Discord.exe', discords: 2, navegador: 'chrome.exe' }, null)).toBe('Conectado: som do PC sem o Discord e sem o chrome.');
		expect(textoEstadoAuxiliar('conectado', { fonte: 'wasapi', excluindo: null, discords: 0, navegador: 'msedge.exe' }, null)).toBe('Conectado: som do PC sem o msedge.');
	});

	it('o campo do código aparece quando falta código ou ele foi recusado, e some conectado', () => {
		expect(pedeCodigo('sem_codigo') && pedeCodigo('codigo_incorreto') && pedeCodigo('nao_encontrado')).toBe(true);
		expect(pedeCodigo('conectado') || pedeCodigo('conectando') || pedeCodigo('reconectando')).toBe(false);
	});

	it('a trilha do auxiliar nunca vai para o alto-falante e nunca usa microfone', () => {
		const trilha = lerArquivo('src/cliente/auxiliar/trilha.ts').replace(/\/\/.*$/gm, '');
		expect(trilha).not.toMatch(/ctx\.destination|\.destination\b(?!\.)/);
		expect(trilha).toMatch(/MediaStreamAudioDestinationNode/);
		for (const f of ['trilha.ts', 'controle.ts', 'conexao.ts', 'processador.ts']) expect(lerArquivo(`src/cliente/auxiliar/${f}`)).not.toMatch(/getUserMedia/);
	});
});
