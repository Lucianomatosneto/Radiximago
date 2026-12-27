/**
 * AS SECOES DA PINTURA QUE JA CHEGARAM (RDX-180). A secao de uma estrutura num corte e feita no
 * servidor. Quem passa o corte esperava 0,3 s e mais a rede para ver a tinta. Aqui, cada pedido
 * traz tambem os cortes ao lado, e o corte seguinte ja abre pintado. A secao e pedida de novo de
 * todo jeito: esta memoria so preenche a espera, e qualquer mudanca na pintura a esvazia.
 */
import type { Plano2d } from './estacao/cena'
import { chaveDaEstrutura } from './segmentacao3d'
import { contadorDeCriadas, contadorDeSalvas, temPinturaACaminho } from './pinturaPendente'

/** cortes de cada lado, em cada pedido */
export const VIZINHOS = 4
const MAX_GUARDADAS = 600

export interface SecoesGuardadas {
  /** de cada estrutura: a imagem da secao neste corte (URL) */
  noCorte: (ficha: number, plano: string, corte: number) => Record<string, string>
  /** a imagem da secao pedida; as dos lados ficam guardadas. null = o servidor recusou */
  pedir: (q: { ficha: number; nome: string; plano: string; corte: number; versao: number; signal?: AbortSignal }) => Promise<string | null>
  /** a pintura mudou de um jeito que os contadores nao veem: apagada, recuperada, outra cor */
  esquecer: () => void
}

export function criarSecoesGuardadas(): SecoesGuardadas {
  const guardadas = new Map<string, Record<string, string>>()
  let esquecidas = 0
  const agora = () => `${contadorDeSalvas()}:${contadorDeCriadas()}:${esquecidas}`
  let valeEm = agora()
  const conferir = () => {
    if (valeEm === agora()) return
    guardadas.clear()
    valeEm = agora()
  }
  const onde = (ficha: number, plano: string, corte: number) => `${ficha}:${plano}:${corte}`
  return {
    noCorte(ficha, plano, corte) {
      conferir()
      // o que foi pintado, apagado ou desfeito e ainda nao chegou ao servidor nao esta nelas
      if (temPinturaACaminho({ ficha, camada: 'pessoal' })) return {}
      return { ...guardadas.get(onde(ficha, plano, corte)) }
    },
    async pedir({ ficha, nome, plano, corte, versao, signal }) {
      const antes = agora()
      const r = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/segmentacoes/ficha/${ficha}/estrutura-reslice?nome=${encodeURIComponent(nome)}&plano=${plano}&corte=${corte}&pessoal=true&vizinhos=${VIZINHOS}&_v=${versao}`,
        { credentials: 'include', signal },
      )
      if (!r.ok) return null
      // o servidor de antes desta mudanca manda so a imagem
      if (!r.headers.get('content-type')?.includes('json')) return URL.createObjectURL(await r.blob())
      const { cortes } = (await r.json()) as { cortes: { corte: number; png: string }[] }
      const url = (png: string) => `data:image/png;base64,${png}`
      conferir()
      if (antes === agora()) { // a pintura nao mudou enquanto a resposta vinha
        if (guardadas.size > MAX_GUARDADAS) guardadas.clear()
        for (const c of cortes) {
          const chave = onde(ficha, plano, c.corte)
          guardadas.set(chave, { ...guardadas.get(chave), [chaveDaEstrutura(nome)]: url(c.png) })
        }
      }
      const minha = cortes.find((c) => c.corte === corte)
      return minha ? url(minha.png) : null
    },
    esquecer() { esquecidas++ },
  }
}

/** o tamanho da imagem de cada plano: o mesmo em todos os cortes do exame */
export type TamanhoDosPlanos = Map<Plano2d, { largura: number; altura: number }>
