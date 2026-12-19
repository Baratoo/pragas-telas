// Nick é entrada de outros usuários: a UI nunca pode interpretá-lo como HTML.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const RAIZ = join(import.meta.dirname, '..');
const NICK_MALICIOSO = '<img src=x onerror=alert(1)>';

function arquivos(dir: string): string[] {
	return readdirSync(dir).flatMap((nome) => {
		const p = join(dir, nome);
		return statSync(p).isDirectory() ? arquivos(p) : p.endsWith('.ts') ? [p] : [];
	});
}

describe('segurança dos nicks', () => {
	it('nenhum código do cliente usa APIs que interpretam HTML', () => {
		const proibido = /\b(innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser)\b|document\.write/;
		const semComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
		const violacoes = arquivos(join(RAIZ, 'src', 'cliente')).filter((p) => proibido.test(semComentarios(readFileSync(p, 'utf8'))));
		expect(violacoes).toEqual([]);
	});

	it('a checagem acima detecta innerHTML de verdade (teste do teste)', () => {
		const proibido = /\b(innerHTML|outerHTML|insertAdjacentHTML)\b/;
		expect(proibido.test('li.innerHTML = nick')).toBe(true);
	});

	// DOM falso mínimo: registra a árvore criada. Strings em append viram nós de texto,
	// exatamente como no navegador; o teste confere que o nick nunca vira elemento.
	type NoFalso = { tag: string; attrs: Record<string, string>; filhos: (NoFalso | { texto: string })[] };
	const docOriginal = (globalThis as { document?: unknown }).document;

	beforeAll(() => {
		const criar = (tag: string): NoFalso & { setAttribute: (k: string, v: string) => void; append: (...f: unknown[]) => void } => {
			const no: NoFalso = { tag, attrs: {}, filhos: [] };
			return Object.assign(no, {
				setAttribute: (k: string, v: string) => void (no.attrs[k] = v),
				append: (...f: unknown[]) => {
					for (const x of f) no.filhos.push(typeof x === 'string' ? { texto: x } : (x as NoFalso));
				},
			});
		};
		(globalThis as { document?: unknown }).document = {
			createElement: criar,
			createElementNS: (_ns: string, tag: string) => criar(tag),
		};
	});

	afterAll(() => {
		(globalThis as { document?: unknown }).document = docOriginal;
	});

	function tags(no: NoFalso): string[] {
		return [no.tag, ...no.filhos.flatMap((f) => ('tag' in f ? tags(f) : []))];
	}
	function textos(no: NoFalso): string[] {
		return no.filhos.flatMap((f) => ('texto' in f ? [f.texto] : textos(f)));
	}

	it('itemMembro e itemNoLobby exibem o nick como texto puro', async () => {
		const { itemMembro, itemNoLobby } = await import('../src/cliente/ui/telaLobby');
		const li = itemMembro({ id: 'x', nick: NICK_MALICIOSO, ao_vivo: true, audio: true }, 'eu') as unknown as NoFalso;
		expect(tags(li)).not.toContain('img');
		expect(textos(li)).toContain(NICK_MALICIOSO);

		const li2 = itemNoLobby({ id: 'x', nick: NICK_MALICIOSO }, 'eu') as unknown as NoFalso;
		expect(tags(li2)).not.toContain('img');
		expect(textos(li2)).toContain(NICK_MALICIOSO);
	});

	it('a área de tela da sala exibe o nick como texto puro', async () => {
		const { areaTela } = await import('../src/cliente/ui/telaSala');
		const fig = areaTela({ id: 'x', nick: NICK_MALICIOSO, ao_vivo: false, audio: false }, 'eu') as unknown as NoFalso;
		// A única <img> é o rato decorativo do placeholder (src fixo), nunca vinda do nick.
		const imgs: NoFalso[] = [];
		const coletar = (n: NoFalso) => {
			if (n.tag === 'img') imgs.push(n);
			n.filhos.forEach((f) => 'tag' in f && coletar(f));
		};
		coletar(fig);
		expect(imgs.map((i) => i.attrs.src)).toEqual(['/favicon-192.png']);
		expect(textos(fig)).toContain(NICK_MALICIOSO);
	});
});
