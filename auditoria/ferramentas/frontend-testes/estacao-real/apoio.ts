// Apoio dos testes da bancada: abrir a Estacao e MEDIR o que foi desenhado.
import path from 'node:path'
import { expect, type Page } from '@playwright/test'

// os mesmos numeros de auditoria/ferramentas/estacao/servidor_bancada.py
export const CALIBRADO = '1.2.826.0.1.3680043.10.1338.1'
export const SEM_ESCALA = '1.2.826.0.1.3680043.10.1338.2'
export const CORONAL = '1.2.826.0.1.3680043.10.1338.3'
export const INCLINADO = '1.2.826.0.1.3680043.10.1338.4'
export const GRANDE = '1.2.826.0.1.3680043.10.1338.5' // 400 cortes de 240 x 240

export type Plano = 'axial' | 'sagital' | 'coronal' | 'tresD'

// Tom de cinza (0 a 255) de cada objeto na janela "osso" da Estacao, com que o
// exame abre. As faixas nao se tocam, entao o tom diz qual objeto esta na tela.
export const TOM = {
  cilindro: [125, 148], // 1000 HU
  esfera: [165, 192], // 1500 HU
  marca: [240, 255], // 2500 HU
} as const

const FOTOS = path.resolve(__dirname, '../../../relatorios/estacao')

export async function abrir(page: Page, estudo = CALIBRADO) {
  // o guia do primeiro acesso cobriria os quadros
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.goto(`/estacao?estudo=${estudo}`)
  // o 3D so recebe o volume depois do ultimo corte: se ele desenhou, chegou tudo
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 90_000, message: 'o 3D nao foi desenhado' }).toBeGreaterThan(500)
}

export const foto = (page: Page, nome: string) => page.screenshot({ path: path.join(FOTOS, `${nome}.png`) })

/** Quantos pontos claros ha na imagem de um quadro (sem contar textos e linhas, que ficam noutra camada). */
export function pontosClaros(page: Page, plano: Plano): Promise<number> {
  return page.evaluate((p) => {
    const tela = document.querySelector<HTMLCanvasElement>(`[data-plano="${p}"] canvas`)
    if (!tela || !tela.width || !tela.height) return 0
    const { data } = tela.getContext('2d')!.getImageData(0, 0, tela.width, tela.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 90) n += 1
    return n
  }, plano)
}

export interface Caixa { largura: number; altura: number; x: number; y: number }

/**
 * A caixa em volta de um objeto, em pontos DA TELA (o que a pessoa ve: se o
 * navegador esticar a imagem, a medida estica junto; se a mostrar inteira com tarja,
 * a tarja nao conta). null = nao esta desenhado.
 */
export function medir(page: Page, plano: Plano, objeto: keyof typeof TOM): Promise<Caixa | null> {
  return page.evaluate(
    ({ p, min, max }) => {
      const tela = document.querySelector<HTMLCanvasElement>(`[data-plano="${p}"] canvas`)
      if (!tela || !tela.width || !tela.height) return null
      const { data } = tela.getContext('2d')!.getImageData(0, 0, tela.width, tela.height)
      const noTom = (x: number, y: number) => { const v = data[(y * tela.width + x) * 4]; return v >= min && v <= max }
      let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1
      for (let y = 1; y < tela.height - 1; y += 1) {
        for (let x = 1; x < tela.width - 1; x += 1) {
          // o contorno suavizado de um objeto mais claro passa por este tom:
          // so conta o ponto cercado de pontos do mesmo tom
          if (noTom(x, y) && noTom(x - 1, y) && noTom(x + 1, y) && noTom(x, y - 1) && noTom(x, y + 1)) {
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
          }
        }
      }
      if (x1 < 0) return null
      const r = tela.getBoundingClientRect()
      let [ex, ey] = [r.width / tela.width, r.height / tela.height]
      if (getComputedStyle(tela).objectFit === 'contain') ex = ey = Math.min(ex, ey)
      const [sx, sy] = [(r.width - tela.width * ex) / 2, (r.height - tela.height * ey) / 2]
      return { largura: (x1 - x0 + 1) * ex, altura: (y1 - y0 + 1) * ey, x: sx + ((x0 + x1) / 2) * ex, y: sy + ((y0 + y1) / 2) * ey }
    },
    { p: plano, min: TOM[objeto][0], max: TOM[objeto][1] },
  )
}

/** Leva um quadro a um corte pela barra lateral, como a pessoa faria. */
export async function irParaCorte(page: Page, plano: Exclude<Plano, 'tresD'>, corte: number) {
  await page.locator(`[data-barra-cortes="${plano}"]`).fill(String(corte))
}
