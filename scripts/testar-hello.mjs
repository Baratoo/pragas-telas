// Teste manual/automático da etapa 1: duas "abas" (dois WebSockets) trocam hello com o servidor local.
// Uso: com `npm run dev` rodando, execute `node scripts/testar-hello.mjs` (URL opcional como argumento).
const base = process.argv[2] ?? 'ws://localhost:8787/ws';

function aba(nick) {
	return new Promise((resolver, rejeitar) => {
		const ws = new WebSocket(base);
		const recebidas = [];
		const tempo = setTimeout(() => rejeitar(new Error(`${nick}: sem resposta em 5 s`)), 5000);
		ws.addEventListener('open', () => ws.send(JSON.stringify({ tipo: 'hello', nick })));
		ws.addEventListener('message', (e) => {
			const msg = JSON.parse(e.data);
			recebidas.push(msg);
			if (msg.tipo === 'bem_vindo') {
				clearTimeout(tempo);
				resolver({ ws, id: msg.id, recebidas });
			}
			if (msg.tipo === 'erro') rejeitar(new Error(`${nick}: erro ${msg.codigo}`));
		});
		ws.addEventListener('error', () => rejeitar(new Error(`${nick}: falha ao conectar em ${base}`)));
	});
}

try {
	const a = await aba('AbaA');
	const b = await aba('AbaB');
	// Mensagem inválida deve gerar erro sem derrubar a conexão.
	const erro = await new Promise((r) => {
		b.ws.addEventListener('message', (e) => {
			const m = JSON.parse(e.data);
			if (m.tipo === 'erro') r(m.codigo);
		});
		b.ws.send('isto não é json');
	});
	await new Promise((r) => setTimeout(r, 200));
	console.log('Aba A: bem_vindo id =', a.id, '| mensagens:', a.recebidas.map((m) => m.tipo).join(', '));
	console.log('Aba B: bem_vindo id =', b.id, '| mensagens:', b.recebidas.map((m) => m.tipo).join(', '));
	console.log('Mensagem inválida →', erro);
	const ok = a.id !== b.id && erro === 'mensagem_invalida' && a.recebidas.some((m) => m.tipo === 'lobby');
	console.log(ok ? 'OK: as duas abas trocaram hello.' : 'FALHOU');
	a.ws.close();
	b.ws.close();
	process.exit(ok ? 0 : 1);
} catch (e) {
	console.error('FALHOU:', e.message);
	process.exit(1);
}
