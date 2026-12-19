import { describe, expect, it } from 'vitest';
import { decidir, ehSegredo } from '../.claude/hooks/proteger-segredos.mjs';

const w = (file_path: string) => ({ tool_name: 'Write', tool_input: { file_path } });
const sh = (tool_name: string, command: string) => ({ tool_name, tool_input: { command } });

describe('hook proteger-segredos', () => {
	it('bloqueia escrita em arquivos de segredo (caminho Windows)', () => {
		expect(decidir(w('D:\\pragas-telas\\.dev.vars'))).toBeTruthy();
		expect(decidir(w('D:\\pragas-telas\\.env'))).toBeTruthy();
		expect(decidir(w('D:/pragas-telas/.env.local'))).toBeTruthy();
		expect(decidir(w('D:/pragas-telas/.dev.vars.production'))).toBeTruthy();
	});

	it('permite arquivos de exemplo e arquivos comuns', () => {
		expect(decidir(w('D:/pragas-telas/.dev.vars.example'))).toBeNull();
		expect(decidir(w('D:/pragas-telas/.env.example'))).toBeNull();
		expect(decidir(w('D:/pragas-telas/src/index.ts'))).toBeNull();
		expect(decidir(w('D:/pragas-telas/.gitignore'))).toBeNull();
		expect(decidir(w('D:/pragas-telas/.environment.ts'))).toBeNull();
		expect(ehSegredo(undefined)).toBe(false);
	});

	it('bloqueia comandos de terminal que citam segredos', () => {
		expect(decidir(sh('PowerShell', 'Set-Content .dev.vars x'))).toBeTruthy();
		expect(decidir(sh('Bash', 'echo A=1 > .env'))).toBeTruthy();
		expect(decidir(sh('PowerShell', 'Get-Content D:\\pragas-telas\\.env.local'))).toBeTruthy();
	});

	it('permite comandos comuns', () => {
		expect(decidir(sh('PowerShell', 'npm run lint'))).toBeNull();
		expect(decidir(sh('Bash', 'git status'))).toBeNull();
		expect(decidir(sh('PowerShell', 'cp .env.example x'))).toBeNull();
	});
});
