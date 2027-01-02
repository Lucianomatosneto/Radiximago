import { completarTinta, type PedidoDeCompletar } from './completarTinta'
import { calcularDente, type PedidoDente, type RegiaoDoDente } from './denteRapido'
import { growCut, type Mascara } from './pinturaAlgoritmos'
import { crescer3d, type Pedido3d, type Regiao3d } from './sementes3d'
import type { Andamento, PedidoSementes } from './sementes.worker'

export interface Conta<R> { pronto: Promise<R | null>; cancelar: () => void }

/**
 * SEMENTES SEM TRAVAR A TELA (RDX-029, 23/12/2026). Em estrutura grande a conta
 * leva varios segundos, e a tela ficava parada. Aqui ela roda em segundo plano;
 * o resultado e o mesmo. `cancelar` interrompe na hora: a promessa devolve null.
 * `aoAndar` recebe de 0 a 1, nas contas que avisam o andamento.
 */
function emSegundoPlano<P, R>(pedido: P, aqui: () => R | null, aoAndar?: (parte: number) => void): Conta<R> {
  let trabalhador: Worker
  try {
    trabalhador = new Worker(new URL('./sementes.worker.ts', import.meta.url))
  } catch {
    return { pronto: Promise.resolve(aqui()), cancelar: () => undefined } // navegador sem segundo plano
  }
  let terminar: (r: R | null) => void = () => undefined
  const pronto = new Promise<R | null>((ok) => { terminar = ok })
  let acabou = false
  trabalhador.onmessage = ({ data }: MessageEvent<R | Andamento>) => {
    if (typeof data === 'object' && data !== null && 'andamento' in data) { if (!acabou) aoAndar?.(data.andamento) }
    else terminar(data)
  }
  // nao carregou (rede, bloqueio): faz aqui mesmo, como antes
  trabalhador.onerror = (ev) => { ev.preventDefault(); terminar(aqui()) }
  trabalhador.postMessage(pedido)
  return { pronto: pronto.finally(() => trabalhador.terminate()), cancelar: () => { acabou = true; terminar(null) } }
}

export const crescerEmSegundoPlano = (p: PedidoSementes): Conta<Mascara> => emSegundoPlano(p, () => growCut(p.cinza, p.w, p.h, p.sementes))
/** a semente em 3D (RDX-042) */
export const crescer3dEmSegundoPlano = (p: Pedido3d): Conta<Regiao3d> => emSegundoPlano(p, () => crescer3d(p))
/** o dente inteiro a partir de 6 pontos (RDX-177) */
export const calcularDenteEmSegundoPlano = (p: PedidoDente, aoAndar?: (parte: number) => void): Conta<RegiaoDoDente> => emSegundoPlano(p, () => calcularDente(p, aoAndar), aoAndar)
/** a tinta que falta na borda (RDX-366) */
export const completarEmSegundoPlano = (p: PedidoDeCompletar): Conta<Uint8Array> => emSegundoPlano(p, () => completarTinta(p))
