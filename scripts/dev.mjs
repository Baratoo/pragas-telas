// Ambiente de desenvolvimento: um build inicial do front, depois `vite build --watch`
// e `wrangler dev` (porta 8787) em paralelo. Ctrl+C encerra os dois.
// Script Node para funcionar igual no PowerShell (sem && nem dependências extras).
import { spawn, spawnSync } from 'node:child_process';

const opcoes = { stdio: 'inherit', shell: true };

console.log('[dev] build inicial do front...');
const build = spawnSync('npx', ['vite', 'build'], opcoes);
if (build.status !== 0) process.exit(build.status ?? 1);

const filhos = [
	spawn('npx', ['vite', 'build', '--watch'], opcoes),
	spawn('npx', ['wrangler', 'dev', '--port', '8787'], opcoes),
];

let encerrando = false;
function encerrar(codigo = 0) {
	if (encerrando) return;
	encerrando = true;
	for (const f of filhos) if (f.exitCode === null) f.kill();
	process.exit(codigo);
}

for (const f of filhos) f.on('exit', (c) => encerrar(c ?? 0));
process.on('SIGINT', () => encerrar(0));
process.on('SIGTERM', () => encerrar(0));
