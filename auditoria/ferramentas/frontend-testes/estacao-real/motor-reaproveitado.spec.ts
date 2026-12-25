// RDX-131: reabrir a tomografia reaproveita a area de desenho (WebGL) que ja estava aberta,
// em vez de derruba-la e pedir outra ao navegador. Aqui se conta tudo o que a pagina pede a
// placa de video, inclusive as perdas propositais, que nao aparecem no console (RDX-111).
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, irParaCorte, pontosClaros } from './apoio'
import { abrirImagemSalva, responder } from './simular'

interface Conta { criadas: number; vivas: number; derrubadas: number; programas: number; texturas: number; volumesMB: number }

const contarPlaca = (page: Page) =>
  page.addInitScript(() => {
    type Gl = WebGL2RenderingContext
    const areas: Gl[] = []
    const conta = { derrubadas: 0, programas: 0 }
    const texturas = new Map<WebGLTexture, { gl: Gl; bytes: number }>()
    // so as da pagina: a biblioteca testa a placa ao ligar, com areas de ate 64 pontos
    const deVerdade = (gl: Gl) => gl.canvas.width > 64 || gl.canvas.height > 64
    const pedir = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      const c = pedir.apply(this, a) as Gl | null
      if (a[0] === 'webgl2' && c && !areas.includes(c)) areas.push(c)
      return c
    } as never
    const G = WebGL2RenderingContext.prototype
    const trocar = (nome: string, antes: (gl: Gl, a: never[], saida: unknown) => void) => {
      const original = (G as unknown as Record<string, (...a: unknown[]) => unknown>)[nome]
      ;(G as unknown as Record<string, unknown>)[nome] = function (this: Gl, ...a: never[]) {
        const saida = original.apply(this, a)
        antes(this, a, saida)
        return saida
      }
    }
    trocar('getExtension', (gl, [nome], ext) => {
      const e = ext as { loseContext?: () => void; anotada?: boolean } | null
      if (nome !== 'WEBGL_lose_context' || !e?.loseContext || e.anotada) return
      const perder = e.loseContext.bind(e)
      Object.assign(e, { anotada: true, loseContext: () => { if (deVerdade(gl)) conta.derrubadas += 1; perder() } })
    })
    trocar('linkProgram', () => { conta.programas += 1 })
    trocar('createTexture', (gl, _a, t) => { if (t) texturas.set(t as WebGLTexture, { gl, bytes: 0 }) })
    trocar('deleteTexture', (_gl, [t]) => { texturas.delete(t) })
    const volume = (gl: Gl, l: number, a: number, p: number) => {
      const t = texturas.get(gl.getParameter(gl.TEXTURE_BINDING_3D) as WebGLTexture)
      if (t) t.bytes = l * a * p * 2
    }
    trocar('texStorage3D', (gl, [, , , l, a, p]) => volume(gl, l, a, p))
    trocar('texImage3D', (gl, [, , , l, a, p]) => volume(gl, l, a, p))
    Object.assign(window, { areasDaPlaca: areas, contaDaPlaca: () => {
      const vivas = [...texturas.values()].filter((t) => !t.gl.isContextLost())
      return {
        ...conta, criadas: areas.filter(deVerdade).length, vivas: areas.filter((gl) => deVerdade(gl) && !gl.isContextLost()).length,
        texturas: vivas.length, volumesMB: Math.round(vivas.reduce((s, t) => s + t.bytes, 0) / 1e5) / 10,
      }
    } })
  })
const conta = (page: Page) => page.evaluate(() => (window as unknown as { contaDaPlaca: () => Conta }).contaDaPlaca())
const temImagem = async (page: Page, vez: number) => {
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 60_000, message: `3D preto na vez ${vez}` }).toBeGreaterThan(300)
  // o corte do meio do exame sintetico e vazio nestes dois planos: vai ao centro da esfera
  for (const p of ['sagital', 'coronal'] as const) await irParaCorte(page, p, 41)
  for (const p of ['axial', 'sagital', 'coronal'] as const)
    await expect.poll(() => pontosClaros(page, p), { timeout: 60_000, message: `${p} preto na vez ${vez}` }).toBeGreaterThan(300)
}

async function abrirVisualizador(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.route('**/search/101/series', (r) => responder(r, { series: [{ series_instance_uid: `${CALIBRADO}.1`, modalidade: 'CT', total_instancias: 80, descricao: 'Exame sintetico' }] }))
  await page.route('**/search/101/serie-info', (r) => responder(r, { eh_serie: true, total_cortes: 80, orthanc_reference_id: 55 }))
  await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: 80 })
  await page.locator('[data-celula="0"]').dblclick()
}

test('10 reaberturas entre a Estação e o Visualizador: as mesmas áreas de desenho, nenhuma derrubada, sem acumular memória', async ({ page }) => {
  test.setTimeout(600_000)
  await contarPlaca(page)
  await abrirVisualizador(page)
  const naEstacao: Conta[] = []
  const fora: Conta[] = []
  for (let vez = 1; vez <= 11; vez++) { // a 1a abre; as outras 10 reabrem
    await page.locator('[data-abrir-estacao]').click()
    await temImagem(page, vez)
    await page.waitForTimeout(1500) // o 3D ganha detalhe aos poucos
    naEstacao.push(await conta(page))
    await page.getByRole('button', { name: 'Visualizador' }).first().click()
    await expect(page.locator('[data-abrir-estacao]')).toBeVisible()
    await page.waitForTimeout(1000)
    fora.push(await conta(page))
  }
  console.table(naEstacao)
  console.table(fora)
  // a biblioteca testa a placa uma vez ao ligar, com a propria area: por isso conta-se a diferenca
  const [primeira, ultima] = [naEstacao[0], naEstacao[10]]
  expect(ultima.derrubadas - primeira.derrubadas, 'áreas derrubadas nas 10 voltas').toBe(0)
  expect(ultima.criadas - primeira.criadas, 'áreas pedidas ao navegador nas 10 voltas').toBe(0)
  expect(ultima.vivas).toBe(primeira.vivas)
  // eram uns 30; sobra um ou outro, quando o 3D muda de detalhe num momento diferente
  expect(ultima.programas - primeira.programas, 'programas compilados de novo').toBeLessThanOrEqual(4)
  expect(ultima.volumesMB).toBeLessThanOrEqual(primeira.volumesMB)
  expect(fora[10].volumesMB, 'o volume continuou na placa fora da Estação').toBeLessThan(0.1)
  // ficam 2 por quadro da Estacao, de ate 4 KB, que a biblioteca nao deixa soltar; as tabelas de cor saem
  expect((ultima.texturas - primeira.texturas) / 10, 'texturas que sobram por volta').toBeLessThan(10)
})

/** a placa cai e o navegador devolve a area cerca de 1 s depois, como faz quando so o processo da placa cai */
const cairEVoltar = (page: Page) => page.evaluate(async () => {
  const vivas = (window as unknown as { areasDaPlaca: WebGL2RenderingContext[] }).areasDaPlaca.filter((gl) => !gl.isContextLost())
  const chaves = vivas.map((gl) => gl.getExtension('WEBGL_lose_context')!)
  chaves.forEach((c) => c.loseContext())
  await new Promise((ok) => setTimeout(ok, 1000))
  chaves.forEach((c) => c.restoreContext())
  await new Promise((ok) => setTimeout(ok, 500))
  return vivas.length
})
/** pontos claros na imagem do visualizador 2D */
const claros2d = (page: Page) => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll<HTMLCanvasElement>('canvas.cornerstone-canvas')].filter((t) => t.width && t.height && t.offsetParent).map((t) => {
  const { data } = t.getContext('2d')!.getImageData(0, 0, t.width, t.height)
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] > 90) n += 1
  return n
})))

test('a placa cai e a área volta: "Recarregar imagem", "Tentar de novo" e reabrir mostram a imagem', async ({ page }) => {
  await contarPlaca(page)
  await abrirVisualizador(page)
  const barra = page.getByRole('slider', { name: /corte/i }).first()
  // o corte 1 e quase vazio: vai ao da esfera (de novo, se o visualizador ainda estava montando)
  const temEsfera = (quando: string) => expect(async () => { await barra.fill('0'); await barra.fill('40'); await page.waitForTimeout(400); expect(await claros2d(page), quando).toBeGreaterThan(300) }).toPass({ timeout: 20_000 })
  await temEsfera('2D preto ao abrir')

  // visualizador 2D aberto
  expect(await cairEVoltar(page)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Tentar de novo' }).first().click()
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0)
  await temEsfera('2D preto depois de Tentar de novo')

  // Estacao aberta (o motor do visualizador esta guardado ou por baixo)
  await page.locator('[data-abrir-estacao]').click()
  await temImagem(page, 1)
  await cairEVoltar(page)
  await page.getByRole('button', { name: 'Recarregar imagem' }).click()
  await temImagem(page, 2)

  // Estacao fechada, com os motores guardados
  await page.evaluate(() => (window as unknown as { next: { router: { push: (e: string) => void } } }).next.router.push('/sugestoes'))
  await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
  expect(await cairEVoltar(page), 'havia motor guardado').toBeGreaterThan(0)
  await page.evaluate((e) => (window as unknown as { next: { router: { push: (e: string) => void } } }).next.router.push(e), `/estacao?estudo=${CALIBRADO}`)
  await temImagem(page, 3)
  await expect(page.getByRole('button', { name: 'Recarregar imagem' })).toHaveCount(0)
})
