import { growCut, type Mascara } from './pinturaAlgoritmos'
import type { PedidoSementes } from './sementes.worker'

/**
 * SEMENTES SEM TRAVAR A TELA (RDX-029, 23/12/2026). Em estrutura grande a conta
 * leva varios segundos, e a tela ficava parada. Aqui ela roda em segundo plano;
 * o resultado e o mesmo. `cancelar` interrompe na hora: a promessa devolve null.
 */
export function crescerEmSegundoPlano(p: PedidoSementes): { pronto: Promise<Mascara | null>; cancelar: () => void } {
  const aqui = () => growCut(p.cinza, p.w, p.h, p.sementes)
  let trabalhador: Worker
  try {
    trabalhador = new Worker(new URL('./sementes.worker.ts', import.meta.url))
  } catch {
    return { pronto: Promise.resolve(aqui()), cancelar: () => undefined } // navegador sem segundo plano
  }
  let terminar: (m: Mascara | null) => void = () => undefined
  const pronto = new Promise<Mascara | null>((ok) => { terminar = ok })
  trabalhador.onmessage = (ev: MessageEvent<Mascara>) => terminar(ev.data)
  // nao carregou (rede, bloqueio): faz aqui mesmo, como antes
  trabalhador.onerror = (ev) => { ev.preventDefault(); terminar(aqui()) }
  trabalhador.postMessage(p)
  return { pronto: pronto.finally(() => trabalhador.terminate()), cancelar: () => terminar(null) }
}
