// Ambiente de desenvolvimento: um build inicial do front, depois `vite build --watch`
// e `wrangler dev` (porta 8787) em paralelo. Ctrl+C encerra os dois.
// Script Node para funcionar igual no PowerShell (sem && nem dependências extras).
// Os binários são chamados direto pelo Node (sem shell), e no Windows a árvore de processos
// inteira é encerrada com taskkill /T, para não sobrar vite/wrangler/workerd órfão.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const bin = (caminho) => fileURLToPath(new URL(`../node_modules/${caminho}`, import.meta.url));
const VITE = bin('vite/bin/vite.js');
const WRANGLER = bin('wrangler/bin/wrangler.js');
const opcoes = { stdio: 'inherit' };

console.log('[dev] build inicial do front...');
const build = spawnSync(process.execPath, [VITE, 'build'], opcoes);
if (build.status !== 0) process.exit(build.status ?? 1);

const filhos = [
	spawn(process.execPath, [VITE, 'build', '--watch'], opcoes),
	spawn(process.execPath, [WRANGLER, 'dev', '--port', '8787'], opcoes),
];

function matarArvore(filho) {
	if (filho.exitCode !== null || !filho.pid) return;
	if (process.platform === 'win32') {
		spawnSync('taskkill', ['/PID', String(filho.pid), '/T', '/F'], { stdio: 'ignore' });
	} else {
		filho.kill('SIGTERM');
	}
}

let encerrando = false;
function encerrar(codigo = 0) {
	if (encerrando) return;
	encerrando = true;
	for (const f of filhos) matarArvore(f);
	process.exit(codigo);
}

for (const f of filhos) f.on('exit', (c) => encerrar(c ?? 0));
process.on('SIGINT', () => encerrar(0));
process.on('SIGTERM', () => encerrar(0));
process.on('SIGHUP', () => encerrar(0));
