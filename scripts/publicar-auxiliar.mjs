// Publica o auxiliar autocontido (sem precisar de .NET instalado) em public/auxiliar/, de onde o Vite copia
// para dist/ e o Worker serve como asset estático: /auxiliar/pragas-auxiliar.exe e /auxiliar/versao.json.
//
// Limite conferido: um asset estático pode ter até 25 MiB (developers.cloudflare.com/workers/platform/limits/,
// "Individual Static Asset file size"). O exe cortado (trimmed) e comprimido fica em ~10,5 MiB.
//
// Uso: node scripts/publicar-auxiliar.mjs   (precisa do .NET 8 SDK; roda também no npm run deploy)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RAIZ = join(import.meta.dirname, '..');
const PROJETO = join(RAIZ, 'auxiliar', 'pragas-auxiliar.csproj');
const SAIDA_DOTNET = join(RAIZ, 'auxiliar', 'bin', 'publicar');
const DESTINO = join(RAIZ, 'public', 'auxiliar');
const ARQUIVO = 'pragas-auxiliar.exe';
const LIMITE_ASSET = 25 * 1024 * 1024;

const versao = /<Version>(\d+\.\d+\.\d+)<\/Version>/.exec(readFileSync(PROJETO, 'utf8'))?.[1];
if (!versao) throw new Error('auxiliar/pragas-auxiliar.csproj sem <Version>X.Y.Z</Version>');

console.log(`Publicando o auxiliar ${versao} (autocontido, arquivo único)…`);
execFileSync(
	'dotnet',
	[
		'publish', PROJETO,
		'-c', 'Release',
		'-r', 'win-x64',
		'--self-contained', 'true',
		'-p:PublishSingleFile=true',
		'-p:EnableCompressionInSingleFile=true',
		// Corta o que não é usado do .NET. "partial" mantém o nosso código inteiro (COM do WASAPI incluso).
		'-p:PublishTrimmed=true',
		'-p:TrimMode=partial',
		'-p:BuiltInComInteropSupport=true',
		'-o', SAIDA_DOTNET,
		'--nologo',
	],
	{ stdio: 'inherit' },
);

const exe = join(SAIDA_DOTNET, ARQUIVO);
const tamanho = statSync(exe).size;
if (tamanho > LIMITE_ASSET) throw new Error(`${ARQUIVO} tem ${tamanho} bytes: passa do limite de 25 MiB por asset da Cloudflare`);
const sha256 = createHash('sha256').update(readFileSync(exe)).digest('hex');

mkdirSync(DESTINO, { recursive: true });
copyFileSync(exe, join(DESTINO, ARQUIVO));
writeFileSync(join(DESTINO, 'versao.json'), `${JSON.stringify({ versao, arquivo: ARQUIVO, sha256, tamanho })}\n`);
console.log(`public/auxiliar/${ARQUIVO}: ${(tamanho / 1024 / 1024).toFixed(2)} MiB, SHA-256 ${sha256}`);
