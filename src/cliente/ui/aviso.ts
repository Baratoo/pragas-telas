// Aviso flutuante (toast) para mensagens curtas, como "sala cheia".
import { el } from './dom';

let caixa: HTMLElement | null = null;
let temporizador: ReturnType<typeof setTimeout> | undefined;

export function avisar(texto: string, duracaoMs = 5000): void {
	if (!caixa) {
		caixa = el('div', { class: 'aviso', role: 'alert', 'aria-live': 'assertive' });
		document.body.append(caixa);
	}
	caixa.textContent = texto;
	caixa.classList.add('aviso-visivel');
	clearTimeout(temporizador);
	temporizador = setTimeout(() => caixa?.classList.remove('aviso-visivel'), duracaoMs);
}
