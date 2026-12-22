// Qualidade escolhida por quem compartilha: "texto" (nitidez), "jogo" (fluidez) ou "maximo" (60 fps).
// - contentHint na faixa de vídeo (MDN: "detail" = detalhes importam; "motion" = movimento importa).
// - Limites POR ESPECTADOR em cada RTCRtpSender (setParameters): teto de bitrate e de fps.
//   A resolução é a da captura (só 4K é reduzida para 1440p). Em mesh, quem compartilha envia
//   uma cópia para cada espectador; os tetos são máximos, e cada conexão se ajusta à banda real.
// Sem dependência direta do navegador: testável com objetos simulados.

export type Qualidade = 'texto' | 'jogo' | 'maximo';

export type Perfil = {
	contentHint: 'detail' | 'motion';
	/** TETO em bits por segundo (não kbps), por espectador; a estimativa de banda decide abaixo disso */
	maxBitrate: number;
	maxFramerate: number;
	/** só telas MAIORES que isto são reduzidas (4K → 1440p); até 1440p vai na resolução da captura */
	alturaMax: number;
	/** o que sacrificar quando a rede aperta: sempre o fps, nunca a resolução */
	degradationPreference: 'maintain-resolution';
	/** prefere um codec com codificação em hardware, se o navegador tiver (codecs.ts) */
	preferirHardware: boolean;
};

// Regressão da etapa 7 (medida no Edge, 1080p em movimento): "motion" com
// maintain-framerate e redução para 720p começava em 320x180 e chegava a 853x480 em 15 s,
// porque o navegador trocava resolução por fps enquanto a estimativa de banda subia. E o
// teto de 1,5 Mbps no Texto ficava abaixo do que a etapa 5, sem teto, usava. Por isso agora:
// resolução da captura nos dois modos (maintain-resolution) e tetos de alguns Mbps.
export const PERFIS: Record<Qualidade, Perfil> = {
	// Texto, código, planilha: 15 fps, nitidez máxima.
	texto: { contentHint: 'detail', maxBitrate: 3_000_000, maxFramerate: 15, alturaMax: 1440, degradationPreference: 'maintain-resolution', preferirHardware: false },
	// Jogo, vídeo: 30 fps com mais banda; "motion" ajusta o codificador para movimento.
	jogo: { contentHint: 'motion', maxBitrate: 5_000_000, maxFramerate: 30, alturaMax: 1440, degradationPreference: 'maintain-resolution', preferirHardware: false },
	// Máximo: 60 fps, para PC com placa de vídeo e upload folgado (10 Mbps POR espectador).
	maximo: { contentHint: 'motion', maxBitrate: 10_000_000, maxFramerate: 60, alturaMax: 1440, degradationPreference: 'maintain-resolution', preferirHardware: true },
};

/** "até 10 Mbps por pessoa": teto do preset por espectador (orcamento.ts divide o upload entre vários). */
export function estimativaUpload(q: Qualidade): string {
	return `até ${(PERFIS[q].maxBitrate / 1e6).toLocaleString('pt-BR')} Mbps por pessoa`;
}

// Máximo por padrão (2026-12-22), protegido pelo orçamento de envio (orcamento.ts): com 3 ou mais
// espectadores, ou internet/PC no limite, cada cópia recebe menos bitrate e, abaixo de 5 Mbps, 30 fps.
export const QUALIDADE_PADRAO: Qualidade = 'maximo';

export function ehQualidade(v: unknown): v is Qualidade {
	return v === 'texto' || v === 'jogo' || v === 'maximo';
}

/** Quanto reduzir a resolução para não passar de `alturaMax` (nunca menos que 1, regra da MDN). */
export function fatorReducao(alturaOrigem: number | undefined, alturaMax: number): number {
	if (!alturaOrigem || alturaOrigem <= alturaMax) return 1;
	return Math.round((alturaOrigem / alturaMax) * 100) / 100;
}

/** O que usamos de RTCRtpSender. */
export type EmissorRtp = {
	readonly track: { kind: string } | null;
	getParameters(): RTCRtpSendParameters;
	setParameters(p: RTCRtpSendParameters): Promise<void>;
};

/**
 * Aplica os limites do perfil no emissor de VÍDEO (ignora o de áudio).
 * Segue a MDN: setParameters logo após getParameters, sem await no meio, com o mesmo objeto.
 * Falha (emissor ainda sem parâmetros, navegador sem suporte) é ignorada: fica o padrão.
 */
export async function aplicarNoEmissor(emissor: EmissorRtp, perfil: Perfil, alturaOrigem: number | undefined): Promise<boolean> {
	if (emissor.track?.kind !== 'video') return false;
	try {
		const p = emissor.getParameters();
		if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
		for (const c of p.encodings) {
			c.maxBitrate = perfil.maxBitrate;
			c.maxFramerate = perfil.maxFramerate;
			c.scaleResolutionDownBy = fatorReducao(alturaOrigem, perfil.alturaMax);
		}
		(p as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = perfil.degradationPreference;
		await emissor.setParameters(p);
		return true;
	} catch {
		return false;
	}
}

/** contentHint na faixa de vídeo capturada (vale para todas as conexões que a enviam). */
export function aplicarDica(faixaVideo: { contentHint: string } | undefined, perfil: Perfil): void {
	if (faixaVideo) faixaVideo.contentHint = perfil.contentHint;
}
