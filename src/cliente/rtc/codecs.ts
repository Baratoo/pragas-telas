// Preferência por codificação em hardware (só no preset Máximo). Sem dependência direta do navegador.
//
// Conferido em 2026-12-21 no Edge 159 e no Opera GX 141 (RTX 5060 Ti): `powerEfficient` de
// mediaCapabilities.encodingInfo({type: 'webrtc'}) bateu com o `powerEfficientEncoder` real em
// VP8, VP9, AV1 (software) e H.264 (hardware). Só REORDENA a lista: os outros codecs continuam
// na oferta, então quem não decodifica o preferido negocia o seguinte.

/**
 * Candidatos, em ordem. H.264 primeiro: quase todo aparelho decodifica por hardware.
 * O nível 4.2 (2a) é o que comporta 1080p60; com nível 3.1 o navegador responde "não eficiente".
 */
const CANDIDATOS = [
	{ mime: 'video/H264', contentType: 'video/H264;level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=64002a' },
	{ mime: 'video/AV1', contentType: 'video/AV1' },
	{ mime: 'video/VP9', contentType: 'video/VP9' },
] as const;

export type CapacidadesMidia = {
	encodingInfo(c: MediaEncodingConfiguration): Promise<{ supported: boolean; powerEfficient: boolean }>;
};

/** MIME do primeiro codec que o navegador codifica com eficiência em 1080p60, ou null (não mexer). */
export async function detectarCodecEficiente(mc: CapacidadesMidia | undefined): Promise<string | null> {
	if (typeof mc?.encodingInfo !== 'function') return null;
	const consultar = async (contentType: string): Promise<boolean> => {
		try {
			const i = await mc.encodingInfo({ type: 'webrtc', video: { contentType, width: 1920, height: 1080, bitrate: 10_000_000, framerate: 60 } });
			return i.supported && i.powerEfficient;
		} catch {
			return false;
		}
	};
	// VP8 não tem codificador em hardware nos PCs comuns. Se ele também vier "eficiente", o navegador
	// está respondendo "sim" para tudo (a MDN avisa que isso acontece): resposta não confiável.
	if (await consultar('video/VP8')) return null;
	for (const c of CANDIDATOS) if (await consultar(c.contentType)) return c.mime;
	return null;
}

/** Põe `mime` na frente, sem tirar nenhum codec. null se ele não existe na lista. */
export function ordenarCodecs<T extends { mimeType: string }>(codecs: readonly T[], mime: string): T[] | null {
	const igual = (c: T) => c.mimeType.toLowerCase() === mime.toLowerCase();
	const preferidos = codecs.filter(igual);
	return preferidos.length ? [...preferidos, ...codecs.filter((c) => !igual(c))] : null;
}

/** O que usamos de RTCRtpTransceiver. */
export type TransceptorRtp = {
	readonly sender: { readonly track: { kind: string } | null };
	setCodecPreferences?(codecs: RTCRtpCodec[]): void;
};

/** Aplica a preferência no transceptor de vídeo, ANTES da oferta. Qualquer falha deixa o padrão. */
export function preferirCodec(transceptores: readonly TransceptorRtp[], codecs: readonly RTCRtpCodec[], mime: string): boolean {
	const t = transceptores.find((x) => x.sender.track?.kind === 'video');
	const lista = ordenarCodecs(codecs, mime);
	if (!t?.setCodecPreferences || !lista) return false;
	try {
		t.setCodecPreferences(lista);
		return true;
	} catch {
		return false;
	}
}
