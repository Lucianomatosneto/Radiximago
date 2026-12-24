// Faz a conta das sementes fora da tela, num corte (GrowCut) ou no volume (3D):
// ver sementesEmSegundoPlano.ts.
import { growCut, type SementeGrowCut } from './pinturaAlgoritmos'
import { crescer3d, type Pedido3d, type Regiao3d } from './sementes3d'

export interface PedidoSementes { cinza: Uint8Array; w: number; h: number; sementes: SementeGrowCut[] }

// o "self" daqui e o do segundo plano, e nao o da janela
const eu = self as unknown as { onmessage: ((ev: MessageEvent<PedidoSementes | Pedido3d>) => void) | null; postMessage: (m: Uint8Array | Regiao3d) => void }
eu.onmessage = ({ data }) => eu.postMessage('caixa' in data ? crescer3d(data) : growCut(data.cinza, data.w, data.h, data.sementes))
