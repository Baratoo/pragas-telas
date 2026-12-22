// Interface de rede da transmissão. A UI só conversa com isto, nunca com RTCPeerConnection.
// Hoje a implementação é P2P em mesh (p2p.ts); no futuro pode virar SFU sem mexer na UI.
import type { MsgFimAssistir, MsgPedidoAssistir, MsgSinalServidor } from '../../compartilhado/protocolo';
import type { EstatisticaEnvio } from './estatisticas';
import type { Limites } from './orcamento';
import type { Qualidade } from './qualidade';

/** Estado de uma tela que estou assistindo. */
export type EstadoAssistir = 'conectando' | 'ao_vivo' | 'falhou';

/** Mensagens do servidor que interessam ao transporte. */
export type MsgTransporte = MsgPedidoAssistir | MsgFimAssistir | MsgSinalServidor;

export interface Transporte {
	// ----- quem compartilha -----
	/** Minha transmissão atual (vídeo + áudio, se houver). `null` encerra todas as conexões de saída. */
	definirTransmissao(stream: MediaStream | null): void;
	/** Encerra a conexão de saída para um espectador (ele saiu da sala, por exemplo). */
	encerrarEspectador(id: string): void;
	/** Ids de quem está me assistindo agora. */
	espectadores(): string[];
	/** Vale para as conexões abertas e as próximas. Entrar ou sair do Máximo pode refazer as conexões (codec). */
	definirQualidade(q: Qualidade): void;
	qualidadeAtual(): Qualidade;
	/** Números reais do envio para cada espectador (só os que já recebem vídeo). */
	estatisticas(): Promise<Map<string, EstatisticaEnvio>>;
	/** Limites que cada espectador recebe agora (o upload dividido); null sem espectadores. */
	protecao(): Limites | null;

	// ----- quem assiste -----
	/** Começa a assistir `alvo` (manda `assistir`). Chamar de novo reinicia (tentar de novo). */
	assistir(alvo: string): void;
	/** Para de assistir. `avisarServidor = false` quando o servidor já sabe (alvo saiu/parou). */
	pararDeAssistir(alvo: string, avisarServidor?: boolean): void;
	/** Ids que estou assistindo (ou tentando). */
	assistindo(): string[];

	// ----- eventos -----
	aoEstado(fn: (alvo: string, estado: EstadoAssistir) => void): void;
	/** Mídia recebida de `alvo` (vídeo e, se houver, áudio). */
	aoMidia(fn: (alvo: string, stream: MediaStream) => void): void;

	/** Repasse das mensagens do servidor: pedido_assistir, fim_assistir e sinal. */
	receber(msg: MsgTransporte): void;
	/** Fecha tudo, sem mandar nada ao servidor (saí/troquei de sala, caiu a conexão, fechei a aba). */
	encerrarTudo(): void;
}
