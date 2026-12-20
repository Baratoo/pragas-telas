// Worker: /ws vai para o Durable Object único; /api/* é tratado aqui; o resto são arquivos estáticos.
import { origemPermitida } from './origem';

export { Lobby } from './lobby';

/** Nome fixo da única instância do Durable Object. Nunca criar uma por sala. */
const NOME_DO_UNICO = 'pragas';

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === '/ws') {
			// Valida antes de acordar o DO, para não gastar request de DO com lixo.
			if (request.method !== 'GET' || request.headers.get('Upgrade') !== 'websocket') {
				return new Response('Esperado Upgrade: websocket', { status: 426 });
			}
			// Só o próprio site abre o WebSocket (RFC 6455 §10.2: origem inesperada → 403).
			if (!origemPermitida(request)) {
				return new Response('Origem não permitida', { status: 403 });
			}
			return env.LOBBY.getByName(NOME_DO_UNICO).fetch(request);
		}

		if (url.pathname.startsWith('/api/')) {
			// /api/ice: etapa 7.
			return Response.json({ erro: 'nao_encontrado' }, { status: 404 });
		}

		return env.ASSETS.fetch(request);
	},
} satisfies ExportedHandler<Env>;
