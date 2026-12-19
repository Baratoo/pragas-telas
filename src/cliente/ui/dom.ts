// Auxiliar mínimo para criar elementos sem innerHTML (evita injeção com nicks).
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
