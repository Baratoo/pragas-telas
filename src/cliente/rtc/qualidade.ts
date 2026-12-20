// Qualidade da transmissão escolhida por quem compartilha: "texto" (nitidez) ou "jogo" (fluidez).
// - contentHint na faixa de vídeo (MDN: "detail" = detalhes importam; "motion" = movimento importa).
// - Limites POR ESPECTADOR em cada RTCRtpSender (setParameters): bitrate, fps e resolução.
//   Em mesh, quem compartilha envia uma cópia para cada espectador (até 5), então os limites
//   ficam modestos para caber no upload de uma internet doméstica.
// Sem dependência direta do navegador: testável com objetos simulados.

export type Qualidade = 'texto' | 'jogo';

export type Perfil = {
	contentHint: 'detail' | 'motion';
	/** bits por segundo, por espectador */
	maxBitrate: number;
	maxFramerate: number;
	/** altura máxima enviada (a largura acompanha a proporção da tela) */
	alturaMax: number;
	/** o que sacrificar quando a rede aperta */
	degradationPreference: 'maintain-resolution' | 'maintain-framerate';
};

export const PERFIS: Record<Qualidade, Perfil> = {
	// Texto, código, planilha: resolução alta e poucos quadros; sob aperto, perde fps, não nitidez.
	texto: { contentHint: 'detail', maxBitrate: 1_500_000, maxFramerate: 15, alturaMax: 1080, degradationPreference: 'maintain-resolution' },
	// Jogo, vídeo: 30 fps em até 720p; sob aperto, perde resolução, não fluidez.
	jogo: { contentHint: 'motion', maxBitrate: 2_500_000, maxFramerate: 30, alturaMax: 720, degradationPreference: 'maintain-framerate' },
};

export const QUALIDADE_PADRAO: Qualidade = 'jogo';

export function ehQualidade(v: unknown): v is Qualidade {
	return v === 'texto' || v === 'jogo';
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
