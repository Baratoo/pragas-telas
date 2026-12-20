// Rotas por hash: "#/" = lobby, "#/sala/2" = Sala 2. Funções puras (testáveis sem navegador).
import { ehIdSala, SALAS, type IdSala } from '../compartilhado/protocolo';

/** Lê a sala de um hash como "#/sala/2". Retorna null para o lobby ou hash inválido. */
export function salaDaRota(hash: string): IdSala | null {
	const m = /^#\/sala\/(\d+)\/?$/.exec(hash.trim());
	if (!m) return null;
	const id = `sala-${Number(m[1])}`;
	return ehIdSala(id) ? id : null;
}

/** Hash para uma sala (ou para o lobby, com null). */
export function rotaDaSala(sala: IdSala | null): string {
	return sala ? `#/sala/${sala.slice('sala-'.length)}` : '#/';
}

/**
 * Endereço HTTPS equivalente quando a página abriu em http:// num domínio de verdade
 * (sem HTTPS não há getDisplayMedia). Localhost e IPs ficam em http (dev local).
 * Retorna null quando não precisa trocar.
 */
export function urlHttps(loc: Pick<Location, 'protocol' | 'hostname' | 'host' | 'pathname' | 'search' | 'hash'>): string | null {
	if (loc.protocol !== 'http:') return null;
	const h = loc.hostname;
	const local = h === 'localhost' || h.endsWith('.localhost') || h.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
	return local ? null : `https://${loc.host}${loc.pathname}${loc.search}${loc.hash}`;
}

export function nomeDaSala(sala: IdSala): string {
	return SALAS.find((s) => s.id === sala)?.nome ?? sala;
}
