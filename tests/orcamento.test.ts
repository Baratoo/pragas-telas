import { describe, expect, it } from 'vitest';
import { OrcamentoEnvio, PISO_POR_ESPECTADOR, textoProtecao, type LeituraEnvio } from '../src/cliente/rtc/orcamento';
import { PERFIS } from '../src/cliente/rtc/qualidade';
import { TransporteP2P, type ConexaoPar } from '../src/cliente/rtc/p2p';

const esperar = () => new Promise<void>((r) => setTimeout(r, 0));

const MAX = PERFIS.maximo;
const leitura = (l: Partial<LeituraEnvio> = {}): LeituraEnvio => ({ bitrate: 5_000_000, banda: 50_000_000, msQuadro: 5, limitacao: 'none', idadeMs: 60_000, ...l });
const varias = (n: number, l: Partial<LeituraEnvio> = {}) => Array.from({ length: n }, () => leitura(l));

describe('orçamento de envio: o upload dividido entre os espectadores', () => {
	it('Máximo: 1 e 2 pessoas a 10 Mbps/60; 3 a 6,7; 4 a 5; 5 ou mais caem para 30 fps', () => {
		const o = new OrcamentoEnvio();
		const tab = [1, 2, 3, 4, 5, 6].map((n) => {
			const l = o.limites(MAX, n);
			return [n, Math.round(l.maxBitrate / 1e5) / 10, l.maxFramerate, l.motivo];
		});
		expect(tab).toEqual([
			[1, 10, 60, 'nenhum'],
			[2, 10, 60, 'nenhum'],
			[3, 6.7, 60, 'espectadores'],
			[4, 5, 60, 'espectadores'],
			[5, 4, 30, 'espectadores'],
			[6, 3.3, 30, 'espectadores'],
		]);
	});

	it('o preset é o teto: Jogo só é dividido a partir de 5 pessoas; Texto nunca', () => {
		const o = new OrcamentoEnvio();
		expect(o.limites(PERFIS.jogo, 4)).toMatchObject({ maxBitrate: 5_000_000, maxFramerate: 30, motivo: 'nenhum' });
		expect(o.limites(PERFIS.jogo, 5)).toMatchObject({ maxBitrate: 4_000_000, maxFramerate: 30, motivo: 'espectadores' });
		expect(o.limites(PERFIS.texto, 6)).toMatchObject({ maxBitrate: 3_000_000, maxFramerate: 15, motivo: 'nenhum' });
	});

	it('internet apertada (banda estimada abaixo do teto por 3 leituras): reduz o total para 85% do que coube', () => {
		const o = new OrcamentoEnvio();
		const apertada = varias(2, { banda: 6_000_000 });
		expect(o.avaliar(apertada, MAX)).toBe(false);
		expect(o.avaliar(apertada, MAX)).toBe(false);
		expect(o.avaliar(apertada, MAX)).toBe(true);
		expect(o.limites(MAX, 2)).toMatchObject({ maxBitrate: 5_100_000, maxFramerate: 60, motivo: 'internet', total: 10_200_000 });
	});

	it('conexão nova (estimativa ainda subindo) não conta como internet apertada', () => {
		const o = new OrcamentoEnvio();
		for (let i = 0; i < 10; i++) expect(o.avaliar(varias(2, { banda: 1_000_000, idadeMs: 5_000 }), MAX)).toBe(false);
		expect(o.limites(MAX, 2).motivo).toBe('nenhum');
	});

	it('nunca abaixo do piso por pessoa', () => {
		const o = new OrcamentoEnvio();
		for (let i = 0; i < 3; i++) o.avaliar(varias(3, { banda: 500_000 }), MAX);
		expect(o.limites(MAX, 3)).toMatchObject({ maxBitrate: PISO_POR_ESPECTADOR, maxFramerate: 30, motivo: 'internet' });
	});

	it('sobrando banda, solta aos poucos (+15% a cada 5 leituras) até o orçamento inicial', () => {
		const o = new OrcamentoEnvio();
		for (let i = 0; i < 3; i++) o.avaliar(varias(2, { banda: 6_000_000 }), MAX);
		const folgada = varias(2, { banda: 14_000_000 });
		for (let i = 0; i < 4; i++) expect(o.avaliar(folgada, MAX)).toBe(false);
		expect(o.avaliar(folgada, MAX)).toBe(true);
		expect(o.limites(MAX, 2).total).toBe(11_730_000);
		for (let i = 0; i < 100; i++) o.avaliar(folgada, MAX);
		expect(o.limites(MAX, 2)).toMatchObject({ maxBitrate: 10_000_000, motivo: 'nenhum', total: 20_000_000 });
	});

	it('PC no limite (codificar um quadro leva mais de 85% do tempo de um quadro): 30 fps até zerar', () => {
		const o = new OrcamentoEnvio();
		const lento = varias(3, { msQuadro: 20 });
		o.avaliar(lento, MAX);
		o.avaliar(lento, MAX);
		expect(o.avaliar(lento, MAX)).toBe(true);
		expect(o.limites(MAX, 3)).toMatchObject({ maxFramerate: 30, motivo: 'pc' });
		o.avaliar(varias(3, { msQuadro: 3 }), MAX);
		expect(o.limites(MAX, 3).maxFramerate).toBe(30); // não fica oscilando
		o.zerar();
		expect(o.limites(MAX, 3)).toMatchObject({ maxFramerate: 60, motivo: 'espectadores' });
	});

	it('"cpu" do navegador também conta; leituras isoladas não', () => {
		const o = new OrcamentoEnvio();
		o.avaliar(varias(1, { limitacao: 'cpu' }), MAX);
		o.avaliar(varias(1), MAX);
		o.avaliar(varias(1, { limitacao: 'cpu' }), MAX);
		expect(o.limites(MAX, 1).motivo).toBe('nenhum');
		o.avaliar(varias(1, { limitacao: 'cpu' }), MAX);
		o.avaliar(varias(1, { limitacao: 'cpu' }), MAX);
		expect(o.limites(MAX, 1).motivo).toBe('pc');
	});

	it('texto para quem compartilha', () => {
		const o = new OrcamentoEnvio();
		expect(textoProtecao(o.limites(MAX, 2))).toBeNull();
		expect(textoProtecao(o.limites(MAX, 5))).toBe('Dividindo o upload entre 5 pessoas: 4 Mbps e 30 fps para cada pessoa.');
		expect(textoProtecao(o.limites(MAX, 3))).toBe('Dividindo o upload entre 3 pessoas: 6,7 Mbps e 60 fps para cada pessoa.');
	});
});

describe('no transporte: cada espectador novo divide o upload de todos', () => {
	it('Máximo com 1, 3 e 5 espectadores; quem sai devolve a parte', async () => {
		const ultimo = new Map<number, RTCRtpEncodingParameters>();
		let n = 0;
		const criarConexao = () => {
			const id = ++n;
			let params = { encodings: [{}] } as RTCRtpSendParameters;
			const emissor = {
				track: { kind: 'video' },
				getParameters: () => params,
				setParameters: async (p: RTCRtpSendParameters) => {
					params = p;
					ultimo.set(id, { ...p.encodings[0] });
				},
			};
			return {
				addTrack() {},
				getSenders: () => [emissor],
				getTransceivers: () => [],
				getStats: async () => new Map(),
				localDescription: null as unknown,
				async setLocalDescription(this: { localDescription: unknown }) {
					this.localDescription = { type: 'offer', sdp: 'x' };
				},
				close() {},
				connectionState: 'new',
			} as unknown as ConexaoPar;
		};
		const t = new TransporteP2P({ enviar: () => {}, criarConexao, iceServers: [] });
		t.definirTransmissao({ getTracks: () => [{ kind: 'video', contentHint: '', stop() {} }] } as unknown as MediaStream);
		const pedir = async (de: string) => {
			t.receber({ tipo: 'pedido_assistir', de });
			await esperar();
		};
		const tetos = () => [...ultimo.values()].map((e) => [e.maxBitrate, e.maxFramerate]);

		await pedir('A');
		expect(tetos()).toEqual([[10_000_000, 60]]);
		await pedir('B');
		await pedir('C');
		expect(tetos()).toEqual([[6_666_666, 60], [6_666_666, 60], [6_666_666, 60]]);
		await pedir('D');
		await pedir('E');
		expect(new Set(tetos().map(String))).toEqual(new Set(['4000000,30']));
		expect(t.protecao()).toMatchObject({ n: 5, motivo: 'espectadores' });
		t.encerrarEspectador('E');
		t.encerrarEspectador('D');
		await esperar();
		expect([1, 2, 3].map((i) => ultimo.get(i)!.maxBitrate)).toEqual([6_666_666, 6_666_666, 6_666_666]);
	});
});