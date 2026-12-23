// Faz a conta das sementes (GrowCut) fora da tela: ver sementesEmSegundoPlano.ts.
import { growCut, type SementeGrowCut } from './pinturaAlgoritmos'

export interface PedidoSementes { cinza: Uint8Array; w: number; h: number; sementes: SementeGrowCut[] }

// o "self" daqui e o do segundo plano, e nao o da janela
const eu = self as unknown as { onmessage: ((ev: MessageEvent<PedidoSementes>) => void) | null; postMessage: (m: Uint8Array) => void }
eu.onmessage = ({ data }) => eu.postMessage(growCut(data.cinza, data.w, data.h, data.sementes))
