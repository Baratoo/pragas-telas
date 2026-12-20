// Teste de ponta a ponta da etapa 2 contra o servidor local (`npm run dev` rodando).
// Uso: node scripts/testar-presenca.mjs [ws://localhost:8787/ws]
// Verifica: aba nova aparece no lobby das outras, nick repetido ganha sufixo,
// quem fecha some na hora, e quem cai sem fechar (processo morto) também some.
import { spawn } from 'node:child_process';

const URL_WS = process.argv[2] ?? 'ws://localhost:8787/ws';
// Etapa 6: o servidor exige Origin do próprio site; com senha, defina CODIGO_TESTE no ambiente.
const OPCOES_WS = { headers: { Origin: new URL(URL_WS.replace(/^ws/, 'http')).origin } };
const CODIGO = process.env.CODIGO_TESTE;
const TEMPO = 5000;

class Aba {
	constructor(nick) {
		this.nick = nick;
		this.lobby = null;
		this.esperas = [];
		this.ws = new WebSocket(URL_WS, OPCOES_WS);
		this.ws.addEventListener('message', (e) => {
			const m = JSON.parse(e.data);
			if (m.tipo === 'bem_vindo') this.id = m.id;
			if (m.tipo === 'lobby') this.lobby = m;
			this.esperas = this.esperas.filter((w) => !w(m));
		});
	}
	abrir() {
		return new Promise((r, j) => {
			this.ws.addEventListener('open', () => {
				this.ws.send(JSON.stringify({ tipo: 'hello', nick: this.nick, codigo: CODIGO }));
				this.esperar((m) => m.tipo === 'lobby' && this.id).then(() => r(this), j);
			});
			this.ws.addEventListener('error', () => j(new Error(`falha ao conectar em ${URL_WS}`)));
		});
	}
	/** Espera a próxima mensagem que satisfaça `cond` (ou a condição já valer no último lobby). */
	esperar(cond, descricao = 'condição') {
		return new Promise((r, j) => {
			const t = setTimeout(() => j(new Error(`${this.nick}: tempo esgotado esperando ${descricao}`)), TEMPO);
			this.esperas.push((m) => (cond(m) ? (clearTimeout(t), r(m), true) : false));
		});
	}
	nicksNoLobby() {
		return (this.lobby?.no_lobby ?? []).map((p) => p.nick);
	}
}

const verificar = (ok, texto) => {
	console.log(`${ok ? 'OK  ' : 'FALHOU'} ${texto}`);
	if (!ok) process.exitCode = 1;
};

try {
	const a = await new Aba('Léo').abrir();
	verificar(a.nicksNoLobby().includes('Léo'), 'A aparece em "No lobby" com o nick Léo');

	// B digita o mesmo nick com outra caixa e espaços: ganha sufixo e mantém o que digitou ("léo (2)").
	const chegouB = a.esperar((m) => m.tipo === 'lobby' && m.no_lobby.some((p) => p.nick === 'léo (2)'), 'B no lobby');
	const b = await new Aba('  léo ').abrir();
	await chegouB;
	verificar(true, 'aba nova (B) apareceu no lobby de A');
	verificar(b.nicksNoLobby().includes('léo (2)'), `nick repetido ganhou sufixo: ${JSON.stringify(b.nicksNoLobby())}`);

	// Saída normal: fechar o WebSocket.
	const saiuB = a.esperar((m) => m.tipo === 'lobby' && !m.no_lobby.some((p) => p.id === b.id), 'B sumir');
	const t0 = Date.now();
	b.ws.close();
	await saiuB;
	verificar(true, `B fechou e sumiu do lobby de A em ${Date.now() - t0} ms`);

	// Queda brusca: outro processo conecta e é morto sem fechar o WebSocket.
	const filho = spawn(process.execPath, [
		'-e',
		`const ws=new WebSocket(${JSON.stringify(URL_WS)},${JSON.stringify(OPCOES_WS)});ws.onopen=()=>ws.send(JSON.stringify({tipo:'hello',nick:'Caiu',codigo:${JSON.stringify(CODIGO ?? null)}??undefined}));setInterval(()=>{},1000);`,
	]);
	await a.esperar((m) => m.tipo === 'lobby' && m.no_lobby.some((p) => p.nick === 'Caiu'), 'Caiu entrar');
	const sumiuCaiu = a.esperar((m) => m.tipo === 'lobby' && !m.no_lobby.some((p) => p.nick === 'Caiu'), 'Caiu sumir');
	const t1 = Date.now();
	filho.kill('SIGKILL');
	await sumiuCaiu;
	verificar(true, `processo morto sem fechar sumiu do lobby de A em ${Date.now() - t1} ms`);

	a.ws.close();
} catch (e) {
	verificar(false, e.message);
}
setTimeout(() => process.exit(), 100);
