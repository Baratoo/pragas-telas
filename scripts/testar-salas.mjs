// Teste de ponta a ponta da etapa 3 contra o servidor local (`npm run dev` rodando).
// Uso: node scripts/testar-salas.mjs [ws://localhost:8787/ws]
// Verifica: limite de 6 validado no servidor (7º recebe sala_cheia), entrar em outra sala sai
// da anterior, sair volta para "No lobby", e queda de conexão dentro da sala libera a vaga.
import { spawn } from 'node:child_process';

const URL_WS = process.argv[2] ?? 'ws://localhost:8787/ws';
// Etapa 6: o servidor exige Origin do próprio site; com senha, defina CODIGO_TESTE no ambiente.
const OPCOES_WS = { headers: { Origin: new URL(URL_WS.replace(/^ws/, 'http')).origin } };
const CODIGO = process.env.CODIGO_TESTE;
const TEMPO = 5000;

class Cliente {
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
				this.enviar({ tipo: 'hello', nick: this.nick, codigo: CODIGO });
				this.esperar((m) => m.tipo === 'lobby' && this.id, 'lobby inicial').then(() => r(this), j);
			});
			this.ws.addEventListener('error', () => j(new Error(`falha ao conectar em ${URL_WS}`)));
		});
	}
	enviar(m) {
		this.ws.send(JSON.stringify(m));
	}
	esperar(cond, descricao) {
		return new Promise((r, j) => {
			const t = setTimeout(() => j(new Error(`${this.nick}: tempo esgotado esperando ${descricao}`)), TEMPO);
			this.esperas.push((m) => (cond(m) ? (clearTimeout(t), r(m), true) : false));
		});
	}
}

const sala = (lobby, id) => lobby.salas.find((s) => s.id === id);
const qtd = (lobby, id) => sala(lobby, id).membros.length;
const verificar = (ok, texto) => {
	console.log(`${ok ? 'OK    ' : 'FALHOU'} ${texto}`);
	if (!ok) process.exitCode = 1;
};

const todos = [];
try {
	// Observador fica no lobby e confere as atualizações em tempo real.
	const obs = await new Cliente('Observador').abrir();
	todos.push(obs);

	// 6 pessoas entram na Sala 1.
	const seis = [];
	for (let i = 1; i <= 6; i++) {
		const c = await new Cliente(`P${i}`).abrir();
		todos.push(c);
		const ok = obs.esperar((m) => m.tipo === 'lobby' && sala(m, 'sala-1').membros.some((x) => x.id === c.id), `P${i} na sala 1`);
		c.enviar({ tipo: 'entrar', sala: 'sala-1' });
		await ok;
		seis.push(c);
	}
	verificar(qtd(obs.lobby, 'sala-1') === 6, `observador vê a Sala 1 com 6/6`);

	// 7º: o servidor recusa.
	const setimo = await new Cliente('Sétimo').abrir();
	todos.push(setimo);
	const erro = setimo.esperar((m) => m.tipo === 'erro', 'erro do 7º');
	setimo.enviar({ tipo: 'entrar', sala: 'sala-1' });
	const e = await erro;
	verificar(e.codigo === 'sala_cheia', `7º recebe erro "${e.codigo}"`);
	verificar(qtd(setimo.lobby, 'sala-1') === 6 && setimo.lobby.no_lobby.some((p) => p.id === setimo.id), '7º continua no lobby e a sala segue com 6');

	// Entrar em outra sala sai da anterior.
	const p1 = seis[0];
	const moveu = obs.esperar((m) => m.tipo === 'lobby' && qtd(m, 'sala-1') === 5 && sala(m, 'sala-2').membros.some((x) => x.id === p1.id), 'P1 mudar de sala');
	p1.enviar({ tipo: 'entrar', sala: 'sala-2' });
	await moveu;
	verificar(true, 'P1 entrou na Sala 2 e saiu da Sala 1 automaticamente (1: 5/6, 2: 1/6)');

	// Agora há vaga: o 7º consegue entrar.
	const entrou7 = obs.esperar((m) => m.tipo === 'lobby' && qtd(m, 'sala-1') === 6, '7º entrar');
	setimo.enviar({ tipo: 'entrar', sala: 'sala-1' });
	await entrou7;
	verificar(true, 'com a vaga liberada, o 7º entrou (6/6)');

	// Sair volta para "No lobby".
	const p2 = seis[1];
	const saiu = obs.esperar((m) => m.tipo === 'lobby' && qtd(m, 'sala-1') === 5 && m.no_lobby.some((p) => p.id === p2.id), 'P2 sair');
	p2.enviar({ tipo: 'sair' });
	await saiu;
	verificar(true, 'P2 saiu e voltou para "No lobby"');

	// Queda brusca dentro da sala: processo morto sem fechar o WebSocket.
	const filho = spawn(process.execPath, [
		'-e',
		`const ws=new WebSocket(${JSON.stringify(URL_WS)},${JSON.stringify(OPCOES_WS)});ws.onopen=()=>ws.send(JSON.stringify({tipo:'hello',nick:'Caiu',codigo:${JSON.stringify(CODIGO ?? null)}??undefined}));` +
			`ws.onmessage=(e)=>{const m=JSON.parse(e.data);if(m.tipo==='bem_vindo')ws.send(JSON.stringify({tipo:'entrar',sala:'sala-3'}))};setInterval(()=>{},1000);`,
	]);
	await obs.esperar((m) => m.tipo === 'lobby' && sala(m, 'sala-3').membros.some((x) => x.nick === 'Caiu'), 'Caiu entrar na sala 3');
	const sumiu = obs.esperar((m) => m.tipo === 'lobby' && qtd(m, 'sala-3') === 0 && !m.no_lobby.some((p) => p.nick === 'Caiu'), 'Caiu sumir');
	const t0 = Date.now();
	filho.kill('SIGKILL');
	await sumiu;
	verificar(true, `queda dentro da Sala 3 removeu a pessoa em ${Date.now() - t0} ms`);

	// Sala inexistente.
	const erro2 = p2.esperar((m) => m.tipo === 'erro', 'erro sala inexistente');
	p2.enviar({ tipo: 'entrar', sala: 'sala-9' });
	verificar((await erro2).codigo === 'sala_inexistente', 'sala inexistente gera erro "sala_inexistente"');
} catch (e) {
	verificar(false, e.message);
}
for (const c of todos) c.ws.close();
setTimeout(() => process.exit(), 150);
