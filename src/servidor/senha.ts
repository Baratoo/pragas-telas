// Senha opcional do servidor (variável/secret SENHA_SERVIDOR), digitada junto com o nick.
// Puro e testável: não depende do Durable Object. A senha nunca é registrada em log nem enviada.

/** Tentativas de código erradas permitidas por conexão. Na última, a conexão é fechada. */
export const TENTATIVAS_MAX = 5;

/** Compara dois buffers do MESMO tamanho em tempo constante. */
export type Comparador = (a: Uint8Array, b: Uint8Array) => boolean;

/**
 * Comparação em tempo constante feita à mão (OU-exclusivo acumulado, sem sair no meio).
 * Só é usada onde `crypto.subtle.timingSafeEqual` não existe (testes no Node).
 */
export function compararXor(a: Uint8Array, b: Uint8Array): boolean {
	if (a.byteLength !== b.byteLength) throw new RangeError('tamanhos diferentes');
	let diferenca = 0;
	for (let i = 0; i < a.byteLength; i++) diferenca |= a[i] ^ b[i];
	return diferenca === 0;
}

/** `crypto.subtle.timingSafeEqual` dos Workers (extensão da Cloudflare), ou o XOR acima fora deles. */
function comparadorPadrao(): Comparador {
	const subtle = crypto.subtle as unknown as { timingSafeEqual?: Comparador };
	const nativo = subtle.timingSafeEqual;
	return typeof nativo === 'function' ? (a, b) => nativo.call(subtle, a, b) : compararXor;
}

/**
 * Compara o código digitado com a senha, como no exemplo oficial da Cloudflare
 * ("Protect against timing attacks"): não sai mais cedo quando os tamanhos diferem;
 * nesse caso compara o código consigo mesmo (gasta o mesmo tempo) e nega.
 */
export function senhaConfere(digitada: string, esperada: string, comparar: Comparador = comparadorPadrao()): boolean {
	const codificador = new TextEncoder();
	const a = codificador.encode(digitada);
	const b = codificador.encode(esperada);
	const mesmoTamanho = a.byteLength === b.byteLength;
	return mesmoTamanho ? comparar(a, b) : !comparar(a, a);
}

export type VereditoCodigo = 'aberto' | 'ok' | 'senha_incorreta' | 'tentativas_excedidas';

/**
 * Decide o `hello` quanto ao código do servidor.
 * - Sem senha configurada (dev): 'aberto'.
 * - Código certo: 'ok'.
 * - Errado ou ausente: soma uma tentativa em `conexao.tentativas`; na TENTATIVAS_MAX-ésima,
 *   'tentativas_excedidas' (quem chama fecha a conexão), antes disso 'senha_incorreta'.
 * Sem timers: o contador vive no attachment da conexão.
 */
export function verificarCodigo(
	conexao: { tentativas: number },
	codigo: string | undefined,
	senha: string | undefined,
	comparar?: Comparador,
): VereditoCodigo {
	if (!senha) return 'aberto';
	if (conexao.tentativas >= TENTATIVAS_MAX) return 'tentativas_excedidas';
	if (senhaConfere(codigo ?? '', senha, comparar)) return 'ok';
	conexao.tentativas++;
	return conexao.tentativas >= TENTATIVAS_MAX ? 'tentativas_excedidas' : 'senha_incorreta';
}
