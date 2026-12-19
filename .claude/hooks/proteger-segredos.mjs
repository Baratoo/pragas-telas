#!/usr/bin/env node
// Hook PreToolUse: bloqueia edição de .dev.vars e .env (e variantes como .env.local),
// inclusive por comandos de terminal (Bash/PowerShell) que citem esses arquivos.
// Bloqueio: exit 2 com a mensagem no stderr (conforme a documentação de hooks do Claude Code).
// Arquivos *.example são permitidos.

const EXEMPLO = /\.example$/i;

/** true se o nome base (sem pastas) for um arquivo de segredo protegido */
export function ehSegredo(caminho) {
	if (typeof caminho !== 'string' || caminho === '') return false;
	const base = caminho.replace(/\\/g, '/').split('/').pop() ?? '';
	if (EXEMPLO.test(base)) return false;
	return /^\.dev\.vars(\..+)?$/i.test(base) || /^\.env(\..+)?$/i.test(base);
}

/** true se um comando de terminal mencionar um arquivo de segredo */
export function comandoCitaSegredo(comando) {
	if (typeof comando !== 'string') return false;
	const re = /(?:^|[\s"'`=\\/(<>|;:,])(\.dev\.vars|\.env)((?:\.[\w-]+)*)(?=$|[\s"'`)<>|;:,])/gi;
	for (const m of comando.matchAll(re)) {
		if (!EXEMPLO.test(m[1] + m[2])) return true;
	}
	return false;
}

export function decidir(entrada) {
	const ferramenta = entrada?.tool_name ?? '';
	const ti = entrada?.tool_input ?? {};
	if (['Bash', 'PowerShell'].includes(ferramenta)) {
		return comandoCitaSegredo(ti.command) ? `comando cita arquivo de segredo` : null;
	}
	const caminho = ti.file_path ?? ti.notebook_path ?? ti.path;
	return ehSegredo(caminho) ? `edição de arquivo de segredo: ${caminho}` : null;
}

async function lerStdin() {
	const partes = [];
	for await (const p of process.stdin) partes.push(p);
	return Buffer.concat(partes).toString('utf8');
}

const executadoDireto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (executadoDireto) {
	let entrada;
	try {
		entrada = JSON.parse(await lerStdin());
	} catch {
		// Entrada ilegível: bloquear por segurança.
		process.stderr.write('proteger-segredos: entrada do hook inválida; bloqueado por segurança.\n');
		process.exit(2);
	}
	const motivo = decidir(entrada);
	if (motivo) {
		process.stderr.write(`BLOQUEADO pelo hook proteger-segredos (${motivo}). .dev.vars e .env não podem ser editados pelo Claude; peça ao usuário para editar manualmente.\n`);
		process.exit(2);
	}
	process.exit(0);
}
