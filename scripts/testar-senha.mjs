// Teste de ponta a ponta da etapa 6 (senha do servidor e Origin), com o dev rodando.
// Uso:
//   sem senha:  node scripts/testar-senha.mjs
//   com senha:  rode o dev com `npx wrangler dev --var SENHA_SERVIDOR:<valor-de-teste>` e
//               node scripts/testar-senha.mjs <valor-de-teste>
// Use um valor de TESTE, nunca a senha real. O WebSocket do Node permite mandar o cabeçalho Origin.
const BASE = process.env.URL_BASE ?? 'http://localhost:8787';
const URL_WS = BASE.replace(/^http/, 'ws') + '/ws';
const ORIGEM = new URL(BASE).origin;
const senha = process.argv[2] ?? null;

let falhas = 0;
function verificar(ok, texto) {
	console.log(`${ok ? 'OK  ' : 'FALHOU'} ${texto}`);
	if (!ok) falhas++;
}

/** Abre um WebSocket; resolve com {ws, msgs, fechou} ou com {erro} se o handshake falhar. */
function abrir(headers) {
	return new Promise((resolver) => {
		const ws = new WebSocket(URL_WS, headers === undefined ? undefined : { headers });
		const estado = { ws, msgs: [], fechou: null };
		ws.onmessage = (e) => estado.msgs.push(JSON.parse(e.data));
		ws.onclose = (e) => (estado.fechou = { code: e.code, reason: e.reason });
		ws.onopen = () => resolver(estado);
		ws.onerror = () => resolver({ erro: true });
	});
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function enviarEsperar(c, msg, ms = 300) {
	const antes = c.msgs.length;
	c.ws.send(JSON.stringify(msg));
	await esperar(ms);
	return c.msgs.slice(antes);
}
const erros = (msgs) => msgs.filter((m) => m.tipo === 'erro').map((m) => m.codigo);

// ---------- Origin ----------
verificar((await abrir({ Origin: 'https://site-malicioso.com' })).erro === true, 'Origin de outro site: handshake recusado');
verificar((await abrir({ Origin: ORIGEM.replace(':8787', ':9999') })).erro === true, 'Origin com outra porta: recusado');
const semOrigem = await abrir();
verificar(semOrigem.erro === true, 'sem Origin (cliente fora do navegador): recusado');
semOrigem.ws?.close();

// ---------- senha ----------
if (senha === null) {
	const c = await abrir({ Origin: ORIGEM });
	verificar(!c.erro, 'Origin do próprio site: conectou');
	const r = await enviarEsperar(c, { tipo: 'hello', nick: 'SemSenha' });
	verificar(r.some((m) => m.tipo === 'bem_vindo'), 'servidor sem senha: hello sem código entra (modo aberto)');
	c.ws.close();
} else {
	const certo = await abrir({ Origin: ORIGEM });
	let r = await enviarEsperar(certo, { tipo: 'hello', nick: 'Certo', codigo: senha });
	verificar(r.some((m) => m.tipo === 'bem_vindo'), 'código certo: bem_vindo');

	const ausente = await abrir({ Origin: ORIGEM });
	r = await enviarEsperar(ausente, { tipo: 'hello', nick: 'Ausente' });
	verificar(erros(r).includes('senha_incorreta') && !r.some((m) => m.tipo === 'bem_vindo'), 'código ausente: senha_incorreta');
	verificar(ausente.fechou === null, 'código ausente: conexão continua aberta para tentar de novo');
	r = await enviarEsperar(ausente, { tipo: 'entrar', sala: 'sala-1' });
	verificar(erros(r).includes('nao_identificado'), 'sem código aceito não entra em sala');
	r = await enviarEsperar(ausente, { tipo: 'hello', nick: 'Ausente', codigo: senha });
	verificar(r.some((m) => m.tipo === 'bem_vindo'), 'errar e depois acertar na mesma conexão: entra');
	const lobby = certo.msgs.filter((m) => m.tipo === 'lobby').at(-1);
	verificar(!JSON.stringify(certo.msgs).includes(senha), 'a senha nunca aparece nas mensagens do servidor');
	verificar(lobby?.no_lobby.some((p) => p.nick === 'Ausente'), 'os outros só veem quem passou pela senha');

	const errado = await abrir({ Origin: ORIGEM });
	for (let i = 1; i <= 4; i++) {
		r = await enviarEsperar(errado, { tipo: 'hello', nick: 'Chutador', codigo: `chute-${i}` });
		verificar(erros(r).includes('senha_incorreta') && errado.fechou === null, `código errado ${i}/5: senha_incorreta, conexão aberta`);
	}
	r = await enviarEsperar(errado, { tipo: 'hello', nick: 'Chutador', codigo: 'chute-5' }, 600);
	verificar(erros(r).includes('tentativas_excedidas'), 'código errado 5/5: tentativas_excedidas');
	verificar(errado.fechou?.code === 1008, `5ª tentativa: servidor fechou a conexão (código ${errado.fechou?.code})`);
	verificar(!certo.msgs.some((m) => m.tipo === 'lobby' && JSON.stringify(m).includes('Chutador')), 'quem errou nunca apareceu no lobby');

	certo.ws.close();
	ausente.ws.close();
}

await esperar(200);
console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
