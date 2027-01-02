// Faz a conta das sementes fora da tela, num corte (GrowCut) ou no volume (3D), e a do
// dente rapido, e a da tinta que falta (RDX-366): ver sementesEmSegundoPlano.ts.
import { completarTinta, type PedidoDeCompletar } from './completarTinta'
import { calcularDente, type PedidoDente, type RegiaoDoDente } from './denteRapido'
import { growCut, type SementeGrowCut } from './pinturaAlgoritmos'
import { crescer3d, type Pedido3d, type Regiao3d } from './sementes3d'

export interface PedidoSementes { cinza: Uint8Array; w: number; h: number; sementes: SementeGrowCut[] }
/** quanto da conta ja foi feito, de 0 a 1: vem antes do resultado */
export interface Andamento { andamento: number }

type Pedido = PedidoSementes | Pedido3d | PedidoDente | PedidoDeCompletar
// o "self" daqui e o do segundo plano, e nao o da janela
const eu = self as unknown as { onmessage: ((ev: MessageEvent<Pedido>) => void) | null; postMessage: (m: null | Uint8Array | Regiao3d | RegiaoDoDente | Andamento) => void }
eu.onmessage = ({ data }) => {
  if ('marcas' in data) eu.postMessage(calcularDente(data, (andamento) => eu.postMessage({ andamento })))
  else if ('tinta' in data) eu.postMessage(completarTinta(data))
  else eu.postMessage('caixa' in data ? crescer3d(data) : growCut(data.cinza, data.w, data.h, data.sementes))
}
