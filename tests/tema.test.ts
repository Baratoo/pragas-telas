// Garante a regra do tema: cores só em src/cliente/ui/tema.css.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(import.meta.dirname, '..');
const TEMA = join(RAIZ, 'src', 'cliente', 'ui', 'tema.css');
const COR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\s*\(/i;

function arquivos(dir: string, ext: string[]): string[] {
	return readdirSync(dir).flatMap((nome) => {
		const p = join(dir, nome);
		if (statSync(p).isDirectory()) return arquivos(p, ext);
		return ext.some((e) => p.endsWith(e)) ? [p] : [];
	});
}

describe('tema', () => {
	it('nenhuma cor literal fora de tema.css (CSS, TS e index.html)', () => {
		const alvos = [...arquivos(join(RAIZ, 'src', 'cliente'), ['.css', '.ts']), join(RAIZ, 'index.html')].filter((p) => p !== TEMA);
		const violacoes = alvos.filter((p) => COR_LITERAL.test(readFileSync(p, 'utf8')));
		expect(violacoes).toEqual([]);
	});

	it('tema.css define todas as variáveis da paleta e a exceção do botão Parar', () => {
		const css = readFileSync(TEMA, 'utf8');
		for (const v of [
			'--cor-fundo',
			'--cor-superficie',
			'--cor-borda',
			'--cor-roxo',
			'--cor-roxo-claro',
			'--cor-roxo-profundo',
			'--cor-texto',
			'--cor-texto-2',
			'--cor-cinza-rato',
			'--cor-dourado',
			'--cor-parar',
		]) {
			expect(css).toContain(`${v}:`);
		}
	});
});
