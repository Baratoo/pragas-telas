// Auxiliares mínimos para criar elementos SEM innerHTML.
// Strings passadas como filhos viram nós de texto (append), então nicks nunca viram HTML.
type Filho = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	atributos: Partial<Record<string, string>> = {},
	...filhos: Filho[]
): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(atributos)) if (v !== undefined) e.setAttribute(k, v);
	for (const f of filhos) if (f) e.append(f);
	return e;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Ícone de alto-falante (som da transmissão). Usa currentColor, então segue a cor do tema. */
export function iconeSom(rotulo = 'com som'): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '12');
	svg.setAttribute('height', '12');
	svg.setAttribute('role', 'img');
	svg.setAttribute('aria-label', rotulo);
	const caminho = document.createElementNS(SVG_NS, 'path');
	caminho.setAttribute('fill', 'currentColor');
	caminho.setAttribute('d', 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z');
	svg.append(caminho);
	return svg;
}
