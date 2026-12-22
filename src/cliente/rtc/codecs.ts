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

/**
 * Opus em estéreo. RFC 7587 (6.1 e 7.1): `stereo` é a preferência de QUEM RECEBE, vale só no sentido dele, e
 * o padrão é 0 (mono); quem envia "MUST NOT use stereo when stereo is 0". Por isso o WebRTC manda mono por padrão.
 * Todo receptor precisa decodificar estéreo de qualquer forma (6.1), então ligar é seguro.
 *
 * O espectador aplica isto na própria resposta, antes de `setLocalDescription` (ver respostaEstereo em p2p.ts).
 * Só toca nas linhas `a=fmtp` dos payloads Opus; o resto do SDP volta igual. Sem Opus, devolve o SDP intacto.
 */
export function opusEstereo(sdp: string): string {
	const fim = sdp.includes('\r\n') ? '\r\n' : '\n';
	const linhas = sdp.split(fim);
	const tipos = new Set<string>();
	for (const l of linhas) {
		const m = /^a=rtpmap:(\d+) opus\/48000(\/2)?$/i.exec(l);
		if (m) tipos.add(m[1]!);
	}
	if (tipos.size === 0) return sdp;
	const comFmtp = new Set<string>();
	const saida = linhas.map((l) => {
		const m = /^a=fmtp:(\d+) (.*)$/.exec(l);
		if (!m || !tipos.has(m[1]!)) return l;
		comFmtp.add(m[1]!);
		const params = m[2]!.split(';').map((p) => p.trim()).filter((p) => p && !/^stereo=/i.test(p));
		return `a=fmtp:${m[1]} ${[...params, 'stereo=1'].join(';')}`;
	});
	// Opus sem linha fmtp (raro): cria uma logo depois do rtpmap.
	for (const pt of tipos) {
		if (comFmtp.has(pt)) continue;
		const i = saida.findIndex((l) => l.toLowerCase().startsWith(`a=rtpmap:${pt} opus/`));
		saida.splice(i + 1, 0, `a=fmtp:${pt} stereo=1`);
	}
	return saida.join(fim);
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
