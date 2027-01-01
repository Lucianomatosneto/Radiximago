// RDX-216, teste do Luciano na v214: ao trocar de corte, a tinta e a linha escudo sumiam de 0,6 a 1,0 s, sem
// aviso. Aqui a tela e olhada a cada quadro do navegador, contando desde a troca do corte: que corte o
// quadro diz mostrar, de que corte e a tinta a vista, se ha linha e se ha aviso.
import { deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { foto, irParaCorte } from './apoio'
import { responder } from './simular'
import { abrirEstacao, CORTES, LADO, TAMANHO, type Guardada, type P2d } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })

/** a tinta de cada corte e uma coluna noutro lugar: da para saber de que corte ela e */
const COLUNA = 20
function coluna(corte: number, largura: number, altura: number) {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
  const parte = (tipo: string, dados: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados])
    const [n, fim] = [Buffer.alloc(4), Buffer.alloc(4)]
    n.writeUInt32BE(dados.length)
    fim.writeUInt32BE(crc(corpo))
    return Buffer.concat([n, corpo, fim])
  }
  const cab = Buffer.alloc(13)
  cab.writeUInt32BE(largura, 0)
  cab.writeUInt32BE(altura, 4)
  cab[8] = 8
  cab[9] = 6 // RGBA
  const fila = Buffer.from([0, ...Array.from({ length: largura }, (_, x) => (x === COLUNA + corte ? [230, 159, 0, 255] : [0, 0, 0, 0])).flat()])
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', cab), parte('IDAT', deflateSync(Buffer.concat(Array.from({ length: altura }, () => fila)))), parte('IEND', Buffer.alloc(0))])
  return `data:image/png;base64,${png.toString('base64')}`
}
const DESENHO = Array.from({ length: CORTES }, (_, c) => coluna(c, LADO, LADO))

interface Olhada { t: number; corte: number; tintas: number[]; linha: boolean; aviso: boolean; aberto: boolean }
type Janela = { olhadas: Olhada[]; semPintor: Set<number> }

/** 60 cortes axiais pintados e com linha escudo; depois da preparacao, cada resposta do servidor demora `ms` */
async function preparar(page: Page, plano: P2d, ms: number, outras = 0) {
  const guardadas = await abrirEstacao(page)
  const pintados = Array.from({ length: 60 }, (_, i) => 10 + i)
  for (const corte of pintados) {
    guardadas.push({ id: guardadas.length + 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte, mascara: DESENHO[corte], pixels: LADO, largura: LADO, altura: LADO, atualizado_em: '2026-12-29T00:00:00Z' } as Guardada)
  }
  // as pinturas antigas do exame: chegam antes na ordem do nome, e a secao delas aqui vem vazia
  for (let e = 0; e < outras; e += 1) for (const corte of [2, 3]) {
    guardadas.push({ id: guardadas.length + 1, curation_id: 101, nome: `Antiga ${e}`, dente: null, cor: '#56b4e9', plano: 'axial', corte, mascara: DESENHO[corte], pixels: LADO, largura: LADO, altura: LADO, atualizado_em: '2026-12-29T00:00:00Z' } as Guardada)
  }
  let demora = 0
  const esperar = () => new Promise((ok) => setTimeout(ok, demora))
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    await esperar()
    const q = new URL(r.request().url()).searchParams
    const [corte, n, deste] = [Number(q.get('corte')), Number(q.get('vizinhos') ?? 0), q.get('plano') as P2d]
    const cortes = Array.from({ length: 2 * n + 1 }, (_, i) => corte - n + i).filter((c) => c >= 0 && c < CORTES)
    await responder(r, { cortes: cortes.map((c) => ({ corte: c, png: (deste === 'axial' && q.get('nome') === 'Dente 11' && pintados.includes(c) ? DESENHO[c] : coluna(-1000, ...TAMANHO[deste])).split(',')[1] })) }).catch(() => undefined)
  })
  for (const url of ['**/segmentacoes-pessoais/**', '**/reconstrucao/55/plano.png**', '**/segmentacoes/ficha/101/escudo**']) {
    await page.route(url, async (r) => { await esperar(); await r.fallback().catch(() => undefined) })
  }
  await irParaCorte(page, plano, 41)
  await page.getByRole('button', { name: 'Segmentar', exact: true }).click()
  await page.getByRole('button', { name: 'Pintar Dente 11' }).click()
  await page.evaluate(async () => { await fetch('http://127.0.0.1:8790/segmentacoes/ficha/101/escudo', { method: 'PUT', body: JSON.stringify({ nome: 'Dente 11', pontos: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]] }) }) })
  await irParaCorte(page, plano, 40) // a lista do exame, com a linha, e relida
  const quadro = page.locator(`[data-quadro-pintura="${plano}"]`)
  await expect(quadro.locator('[data-linha-escudo] :is(polygon, rect)').first()).toBeAttached()
  await expect(quadro.locator('[data-secao]')).toHaveCount(1 + outras, { timeout: 30_000 }) // e as dos cortes ao lado
  await page.waitForTimeout(1500)
  await page.evaluate(({ desenhos, inicio, p }) => {
    const deQuem = new Map(desenhos.map((d, c) => [d, c]))
    const daFolha = (c: HTMLCanvasElement) => {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, 1)
      for (let x = 0; x < c.width; x += 1) if (data[x * 4 + 3] > 0) return x - inicio
      return undefined
    }
    const w = window as unknown as Janela
    w.olhadas = []
    w.semPintor = new Set()
    const ver = (): Olhada => {
      const q = document.querySelector<HTMLElement>(`[data-quadro-pintura="${p}"]`)!
      const tintas = new Set<number>()
      const por = (c: number | undefined) => { if (c !== undefined) tintas.add(c + 1) }
      q.querySelectorAll<HTMLImageElement>('[data-tinta-de="dente 11"] img[data-secao]').forEach((e) => { if (e.complete && e.naturalWidth) por(deQuem.get(e.currentSrc)) })
      q.querySelectorAll<HTMLCanvasElement>('[data-tinta-de="dente 11"] canvas').forEach((e) => por(daFolha(e)))
      return {
        t: performance.now(), corte: Number(document.querySelector<HTMLInputElement>(`[data-barra-cortes="${p}"]`)!.value), tintas: [...tintas],
        linha: !!q.querySelector('[data-linha-escudo] :is(polygon, rect)'), aviso: !!q.querySelector('[data-carregando-tinta]'), aberto: q.hasAttribute('data-corte'),
      }
    }
    // RDX-308: o pintor abre uns 0,2 s depois da troca. A maquina que fica mais do que isso sem desenhar so mostra
    // quadros com ele ja aberto: o que veio antes dele e visto a cada mudanca da pagina, e nao a cada quadro
    const antesDoPintor = () => { const o = ver(); if (!o.aberto && o.linha && o.tintas.includes(o.corte)) w.semPintor.add(o.corte); return o }
    new MutationObserver(antesDoPintor).observe(document.querySelector(`[data-quadro-pintura="${p}"]`)!, { subtree: true, childList: true, attributes: true })
    const olhar = () => {
      w.olhadas.push(antesDoPintor())
      requestAnimationFrame(olhar)
    }
    requestAnimationFrame(olhar)
  }, { desenhos: DESENHO, inicio: COLUNA, p: plano })
  demora = ms
}

/** passa os cortes sem parar, mais depressa do que o pintor abre. Devolve a hora de cada troca: a maquina
 *  lenta nao mostra todos os cortes, e a hora em que um apareceu na tela nao serve */
const passar = (page: Page, plano: P2d, passos: number) => page.evaluate(async ({ p, n }) => {
  const trocas: Record<number, number> = {}
  const barra = document.querySelector<HTMLInputElement>(`[data-barra-cortes="${p}"]`)!
  const por = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  for (let i = 0; i < n; i += 1) {
    por.call(barra, String(Number(barra.value) + 1))
    trocas[Number(barra.value)] = performance.now()
    barra.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((ok) => setTimeout(ok, 60))
  }
  return trocas
}, { p: plano, n: passos })

/** o que se viu em cada corte, desde a troca ate a troca seguinte */
async function porCorte(page: Page) {
  const lista = await page.evaluate(() => (window as unknown as Janela).olhadas)
  const trechos: Olhada[][] = []
  for (const o of lista) {
    if (trechos.at(-1)?.[0].corte === o.corte) trechos.at(-1)!.push(o)
    else trechos.push([o])
  }
  return trechos
}

test('trocar de corte: a tinta e a linha vão junto com a imagem, sem esperar o pintor abrir, e nunca são de outro corte', async ({ page }) => {
  await preparar(page, 'axial', 700)
  for (const c of [41, 42, 62, 22]) { // ao lado, e salto de 20
    await irParaCorte(page, 'axial', c)
    await page.waitForTimeout(2500)
  }
  await passar(page, 'axial', 12)
  await page.waitForTimeout(2500)
  const trechos = await porCorte(page)
  await foto(page, 'rdx-216-tinta-na-troca')
  // dos 12 que passaram depressa, a maquina lenta mostra so alguns; estes, em que se parou, tem de estar
  expect(trechos.map((x) => x[0].corte)).toEqual(expect.arrayContaining([41, 42, 62, 22, 34]))
  const semPintor = await page.evaluate(() => [...(window as unknown as Janela).semPintor])
  for (const trecho of trechos) {
    const { corte } = trecho[0]
    expect(trecho.filter((o) => o.tintas.some((c) => c !== corte)), `tinta de outro corte no ${corte}`).toEqual([])
    const comTinta = trecho.findIndex((o) => o.tintas.length > 0 && o.linha)
    expect(comTinta, `sem tinta ou sem linha no ${corte}`).toBeGreaterThanOrEqual(0)
    if (trecho !== trechos[0]) expect(semPintor, `no ${corte}, so depois de o pintor abrir`).toContain(corte)
    expect(trecho.slice(comTinta).every((o) => o.tintas.length > 0 && o.linha), `piscou no ${corte}`).toBe(true)
    expect(trecho.some((o) => o.aviso), `avisou a toa no ${corte}`).toBe(false)
  }
})

test('passando cortes de que a tela ainda não sabe a tinta: avisa, contando desde a troca, e o aviso sai quando ela chega', async ({ page }) => {
  await preparar(page, 'sagital', 700) // nele, a tinta so vem do servidor, e ate 4 cortes de cada lado
  const trocas = await passar(page, 'sagital', 25)
  const passando = (await porCorte(page)).flat()
  await foto(page, 'rdx-216-aviso')
  const aviso = passando.find((o) => o.aviso)!
  expect(aviso, 'nenhum aviso com os cortes passando').toBeTruthy()
  expect(passando.some((o) => o.aberto && o.corte > 40)).toBe(false) // nenhum pintor chegou a abrir
  expect(aviso.t - trocas[45]).toBeGreaterThan(250) // o 45 e o primeiro que nao veio com o 40
  // e nao recomeca a conta quando o pintor abre
  const depois = passando.slice(passando.indexOf(aviso))
  expect(depois.every((o) => o.aviso)).toBe(true)
  await expect(page.locator('[data-quadro-pintura="sagital"] [data-carregando-tinta]')).toHaveCount(0, { timeout: 20_000 })
})

// RDX-231, teste do Luciano na v215: com outras estruturas no exame, a secao delas (vazia ali) chegava antes, e a tela dava a tinta por vista
test('com outras estruturas no exame: no axial a tinta vai com a imagem, e no sagital a seção vazia de outra não esconde o aviso', async ({ page }) => {
  await preparar(page, 'axial', 700, 4)
  for (const c of [41, 42, 62]) {
    await irParaCorte(page, 'axial', c)
    await page.waitForTimeout(1500)
  }
  for (const trecho of await porCorte(page)) {
    const { corte } = trecho[0]
    // a leitura e feita antes de cada quadro: a primeira ja tem de ter a tinta
    expect(trecho[1]?.tintas ?? trecho[0].tintas, `sem tinta na troca para o ${corte}`).toEqual([corte])
    expect(trecho.filter((o) => o.tintas.some((c) => c !== corte)), `tinta de outro corte no ${corte}`).toEqual([])
    expect(trecho.slice(1).every((o) => o.tintas.length > 0), `piscou no ${corte}`).toBe(true)
  }
  const sagital = page.locator('[data-quadro-pintura="sagital"]')
  await irParaCorte(page, 'sagital', 70)
  await expect(sagital.locator('[data-carregando-tinta]')).toBeVisible()
  // a primeira que chega e a que esta em uso
  await expect(sagital.locator('[data-tinta-de="dente 11"] [data-secao]')).toBeAttached()
  expect(await sagital.locator('[data-secao]').count()).toBeLessThan(5)
  await expect(sagital.locator('[data-carregando-tinta]')).toHaveCount(0, { timeout: 20_000 })
})
