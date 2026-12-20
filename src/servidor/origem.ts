// Checagem do cabeçalho Origin no handshake do WebSocket (RFC 6455, seção 10.2).
// O navegador sempre envia Origin no handshake; aceitamos só o próprio site
// (mesmo esquema, host e porta da URL pedida). Isso impede que uma página de outro
// site abra a conexão pelo navegador de alguém. Não barra clientes fora do navegador:
// para isso existe a senha do servidor.

export function origemPermitida(request: Request): boolean {
	const origem = request.headers.get('Origin');
	if (!origem) return false;
	return origem === new URL(request.url).origin;
}
