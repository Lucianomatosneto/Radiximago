// RDX-040: no modo Segmentar da nova tela, pinta-se nos proprios quadros. Com o
// motor real e o exame sintetico: o que a pessoa pinta sobre a esfera tem de chegar
// ao servidor no lugar da esfera, nos tres planos, em qualquer zoom e tamanho.
import { deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { abrir, CALIBRADO, foto, irParaCorte, medir, pontosClaros, type Plano } from './apoio'
import { abrirImagemSalva, responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })
type P2d = Exclude<Plano, 'tresD'>

// exame sintetico: 80 cortes, 120 linhas, 120 colunas, voxel de 0,5 mm; a esfera
// (raio 8 mm) tem o centro em 20 mm nos tres eixos (backend/tests/exame_sintetico.py)
const [CORTES, LADO, CENTRO] = [80, 120, 20 / 0.5]
/** a imagem de cada plano, como o servidor a monta: o alto do paciente em cima no sagital e no coronal */
const TAMANHO: Record<P2d, [number, number]> = { axial: [LADO, LADO], sagital: [LADO, CORTES], coronal: [LADO, CORTES] }
const ESFERA_NA_IMAGEM: Record<P2d, [number, number]> = { axial: [CENTRO, CENTRO], sagital: [CENTRO, CORTES - CENTRO], coronal: [CENTRO, CORTES - CENTRO] }
const CORTE_DA_ESFERA = 41

/** PNG cinza liso, no tamanho pedido */
function png(l: number, a: number) {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
  const parte = (tipo: string, dados: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados])
    const [n, fim] = [Buffer.alloc(4), Buffer.alloc(4)]
    n.writeUInt32BE(dados.length)
    fim.writeUInt32BE(crc(corpo))
    return Buffer.concat([n, corpo, fim])
  }
  const cab = Buffer.alloc(13)
  cab.writeUInt32BE(l, 0)
  cab.writeUInt32BE(a, 4)
  cab[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', cab), parte('IDAT', deflateSync(Buffer.alloc((l + 1) * a, 128))), parte('IEND', Buffer.alloc(0))])
}

interface Guardada { id: number; nome: string; cor: string; dente: number | null; plano: P2d; corte: number; mascara: string; [k: string]: unknown }

async function abrirEstacao(page: Page, serie = `${CALIBRADO}.1`) {
  await page.addInitScript(() => {
    window.localStorage.setItem('radix-estacao-guia-visto', '1')
    window.localStorage.setItem('workstation_v2', '1')
  })
  const guardadas: Guardada[] = []
  await page.route('**/reconstrucao/55/geometria', (r) => responder(r, {
    cortes: CORTES, linhas: LADO, colunas: LADO, espacamento_mm: [0.5, 0.5, 0.5], altura_mm: 39.5, calibrado: true, serie_uid: serie,
    limites: { espessura_mm: [0.5, 40], intervalo_mm: [0.2, 10], largura_mm: [5, 80] },
  }))
  await page.route('**/reconstrucao/55/plano.png**', (r) => responder(r, png(...TAMANHO[new URL(r.request().url()).searchParams.get('plano') as P2d])))
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', (r) => responder(r, png(LADO, CORTES)))
  await page.route('**/segmentacoes-pessoais/**', async (r) => {
    const [pedido, id] = [r.request(), Number(new URL(r.request().url()).pathname.split('/').pop())]
    if (pedido.method() === 'OPTIONS') return responder(r, {})
    if (pedido.method() === 'GET') return responder(r, { itens: guardadas })
    if (pedido.method() === 'POST' && pedido.url().endsWith('/lote')) {
      const { cortes, ...estrutura } = pedido.postDataJSON() as Omit<Guardada, 'plano' | 'corte' | 'mascara'> & { cortes: Pick<Guardada, 'plano' | 'corte' | 'mascara'>[] }
      const itens = cortes.map((c) => {
        const s = { ...estrutura, ...c, id: guardadas.length + 1, curation_id: 101, largura: LADO, altura: LADO, atualizado_em: new Date().toISOString() } as Guardada
        guardadas.push(s)
        return { id: s.id, versao: s.atualizado_em, anterior: null }
      })
      return responder(r, { itens })
    }
    if (pedido.method() === 'POST') {
      const dados = pedido.postDataJSON() as Guardada
      const [largura, altura] = TAMANHO[dados.plano]
      guardadas.push({ ...dados, id: guardadas.length + 1, curation_id: 101, largura, altura, atualizado_em: new Date().toISOString() })
      return responder(r, guardadas.at(-1))
    }
    const s = guardadas.find((x) => x.id === id)!
    Object.assign(s, pedido.postDataJSON(), { atualizado_em: new Date().toISOString() })
    return responder(r, s)
  })
  await page.route('**/search/101/series', (r) => responder(r, { series: [{ series_instance_uid: `${CALIBRADO}.1`, modalidade: 'CT', total_instancias: CORTES, descricao: 'Exame sintetico' }] }))
  await page.route('**/search/101/serie-info', (r) => responder(r, { eh_serie: true, total_cortes: CORTES, orthanc_reference_id: 55 }))
  await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: CORTES })
  await page.locator('[data-celula="0"]').dblclick()
  await page.locator('[data-abrir-estacao]').click()
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 90_000 }).toBeGreaterThan(500)
  return guardadas
}

/** a caixa em volta do que foi pintado, em pontos da mascara */
const pintado = (page: Page, mascara: string) => page.evaluate(async (src) => {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  const x = c.getContext('2d')!
  x.drawImage(img, 0, 0)
  const { data } = x.getImageData(0, 0, c.width, c.height)
  let [n, sx, sy] = [0, 0, 0]
  for (let i = 0; i < c.width * c.height; i += 1) if (data[i * 4 + 3] > 127) { n += 1; sx += (i % c.width) + 0.5; sy += Math.floor(i / c.width) + 0.5 }
  return { largura: c.width, altura: c.height, n, x: sx / n, y: sy / n }
}, mascara)

const quadro = (page: Page, p: Plano) => page.locator(`[data-plano="${p}"]`)
const pronto = (page: Page, p: P2d, corte: number) => expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${corte}"] [data-pintura]`)).toBeVisible()
const situacao = async (page: Page, p: P2d) => (await quadro(page, p).innerText()).match(/(\d+)\/\d+ · (\d+)%[\s\S]*?Larg\. (\d+)/)?.slice(1)

/** pinta um ponto no meio da esfera, onde ela aparece na tela */
async function pintarNaEsfera(page: Page, p: P2d) {
  await expect.poll(() => medir(page, p, 'esfera')).not.toBeNull()
  const e = (await medir(page, p, 'esfera'))!
  const q = (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!
  await page.mouse.move(q.x + e.x, q.y + e.y)
  await page.mouse.down()
  await page.mouse.up()
}
async function conferir(page: Page, guardadas: Guardada[], p: P2d, corte = CORTE_DA_ESFERA) {
  await expect.poll(() => guardadas.filter((s) => s.plano === p && s.corte === corte - 1).length, { message: `${p} chegou ao servidor` }).toBe(1)
  const s = guardadas.find((x) => x.plano === p && x.corte === corte - 1)!
  const m = await pintado(page, s.mascara)
  expect([m.largura, m.altura]).toEqual(TAMANHO[p])
  // a esfera e simetrica: o centro medido na tela tem erro de ate 1 ponto
  expect(Math.abs(m.x - ESFERA_NA_IMAGEM[p][0]), `${p}: coluna ${m.x}`).toBeLessThanOrEqual(1.5)
  expect(Math.abs(m.y - ESFERA_NA_IMAGEM[p][1]), `${p}: linha ${m.y}`).toBeLessThanOrEqual(1.5)
  return { s, m }
}

test('RDX-089 e RDX-098: por cima de outra tela, os quadros usam a altura toda; Ampliar recebe o clique do mouse', async ({ page }) => {
  await abrirEstacao(page)
  expect(await page.evaluate(() => 'topbar' in document.documentElement.dataset)).toBe(true) // a tela de baixo continua montada
  const parteDaImagem = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-plano]')).reduce((s, q) => s + q.getBoundingClientRect().width * q.getBoundingClientRect().height, 0) / (window.innerWidth * window.innerHeight))
  expect(await parteDaImagem()).toBeGreaterThanOrEqual(0.65) // o mesmo que aberta por endereco (nova-tela.spec.ts)
  await foto(page, 'rdx-089-por-cima')
  for (const p of ['axial', 'sagital', 'coronal'] as const) {
    const [ampliar, antes] = [quadro(page, p).getByRole('button', { name: /^Ampliar/ }), (await quadro(page, p).boundingBox())!]
    const b = (await ampliar.boundingBox())!
    // cada ponto do botao e dele: antes, o meio caia no botao de passar os cortes
    for (const x of [0.15, 0.5, 0.85]) {
      expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.getAttribute('aria-label') ?? '', [b.x + b.width * x, b.y + b.height / 2]), `${p} ${x}`).toMatch(/^Ampliar/)
    }
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
    await expect.poll(async () => (await quadro(page, p).boundingBox())!.height).toBeGreaterThan(antes.height * 1.8)
    await quadro(page, p).getByRole('button', { name: 'Voltar ao layout' }).click()
    await expect.poll(async () => (await quadro(page, p).boundingBox())!.height).toBeLessThan(antes.height * 1.2)
    // e o de passar os cortes continua clicavel
    const cine = page.locator(`[data-cine="${p}"]`)
    await cine.click()
    await expect(cine).toHaveAttribute('aria-pressed', 'true')
    await cine.click()
  }
})

test('RDX-098 e RDX-102: nada cobre as letras de orientação, em nenhum layout; e os controles não se cobrem', async ({ page }) => {
  await abrir(page)
  for (const [width, height] of [[1280, 720], [1278, 987]]) {
    await page.setViewportSize({ width, height })
    for (const nova of [false, true]) {
      if (nova) await page.getByRole('button', { name: 'Nova tela' }).click()
      for (const layout of ['1', '2', '3', '4']) {
        await page.keyboard.press(layout)
        await page.waitForTimeout(500)
        const cruzam = await page.evaluate(() => Array.from(document.querySelectorAll('[data-plano]')).flatMap((q) => {
          const caixas = Array.from(q.querySelectorAll('[role="toolbar"], [data-letra], [data-cine], [data-barra-cortes]')).map((e) => ({ e, r: e.getBoundingClientRect() })).filter((c) => c.r.width > 0)
          const nome = (e: Element) => e.getAttribute('data-letra') ?? e.getAttribute('role') ?? e.tagName
          return caixas.flatMap((a, i) => caixas.slice(i + 1).filter((b) => a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom)
            .map((b) => `${q.getAttribute('data-plano')}: ${nome(a.e)} x ${nome(b.e)}`))
        }))
        expect(cruzam, `${width} x ${height}, layout ${layout}, nova tela ${nova}`).toEqual([])
      }
      if (width === 1280 && !nova) { await page.keyboard.press('2'); await page.waitForTimeout(500); await foto(page, 'rdx-102-letras') }
      if (nova) await page.getByRole('button', { name: 'Nova tela' }).click()
    }
  }
})

test('RDX-040: pintar nos três planos, sem sair dos quadros, com o mesmo corte, zoom e janela', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of ['axial', 'sagital', 'coronal'] as const) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await quadro(page, 'sagital').getByRole('button', { name: 'Aproximar (zoom +)' }).click()
  const antes = await Promise.all((['axial', 'sagital', 'coronal'] as const).map((p) => situacao(page, p)))
  expect(antes.every(Boolean)).toBe(true)

  await page.locator('[data-modo="segmentar"]').click()
  for (const p of ['axial', 'sagital', 'coronal'] as const) await pronto(page, p, CORTE_DA_ESFERA)
  await expect(page.getByRole('button', { name: 'Voltar ao 3D' })).toHaveCount(0) // nao e outra tela
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.getByRole('slider', { name: /Tamanho do pincel/ }).fill('14')
  expect(guardadas).toHaveLength(0) // nenhuma estrutura vazia vai para o servidor

  for (const p of ['axial', 'sagital', 'coronal'] as const) {
    await pintarNaEsfera(page, p)
    await conferir(page, guardadas, p)
    // o quadro clicado passa a ser o do painel e o do teclado
    await expect(page.locator('[data-situacao-quadro]')).toContainText({ axial: 'Axial', sagital: 'Sagital', coronal: 'Coronal' }[p])
  }
  expect(new Set(guardadas.map((s) => `${s.nome} ${s.cor}`)).size).toBe(1) // a mesma estrutura nos tres
  expect(await Promise.all((['axial', 'sagital', 'coronal'] as const).map((p) => situacao(page, p)))).toEqual(antes)
  await foto(page, 'rdx-040-segmentar')

  // a roda passa os cortes; voltar ao corte traz a pintura, no mesmo lugar
  const q = (await quadro(page, 'axial').boundingBox())!
  await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2)
  await page.mouse.wheel(0, 100)
  await expect(page.locator('[data-barra-cortes="axial"]')).not.toHaveValue(String(CORTE_DA_ESFERA))
  await irParaCorte(page, 'axial', CORTE_DA_ESFERA)
  await pronto(page, 'axial', CORTE_DA_ESFERA)

  // outro zoom e outro tamanho de quadro: o novo traco cai no mesmo ponto da imagem
  await quadro(page, 'axial').getByRole('button', { name: 'Aproximar (zoom +)' }).click()
  // pelo layout, e nao pela janela: o visualizador abre em tela cheia, e ai o Chrome do GitHub nao a redimensiona
  const antesDoLayout = (await quadro(page, 'axial').boundingBox())!
  await quadro(page, 'axial').getByRole('button', { name: /^Ampliar/ }).click()
  await expect.poll(async () => (await quadro(page, 'axial').boundingBox())!.height).toBeGreaterThan(antesDoLayout.height * 1.8)
  await expect.poll(async () => { const e = await medir(page, 'axial', 'esfera'); return e ? Math.abs(e.largura - e.altura) : 99 }, { timeout: 40_000 }).toBeLessThan(2.1)
  await page.waitForTimeout(1500) // o ajuste do tamanho termina
  const n = guardadas.find((s) => s.plano === 'axial')!.mascara
  await page.getByRole('slider', { name: /Tamanho do pincel/ }).fill('40')
  await pintarNaEsfera(page, 'axial')
  await expect.poll(() => guardadas.find((s) => s.plano === 'axial')!.mascara === n).toBe(false)
  await conferir(page, guardadas, 'axial')
  await foto(page, 'rdx-040-outro-tamanho')

  // Ctrl+Z desfaz o traco, e nao uma medida
  const comTraco = guardadas.find((s) => s.plano === 'axial')!.mascara
  await page.keyboard.press('Control+z')
  await expect.poll(() => guardadas.find((s) => s.plano === 'axial')!.mascara === comTraco).toBe(false)
  expect(guardadas).toHaveLength(3)
})

test('RDX-040: nos cantos do exame, a pintura cai exatamente na marca pintada', async ({ page }) => {
  // as duas marcas ficam em cantos opostos: imagem espelhada ou de cabeca para baixo nao passa
  const guardadas = await abrirEstacao(page)
  await page.locator('[data-modo="segmentar"]').click()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.getByRole('slider', { name: /Tamanho do pincel/ }).fill('14')
  for (const [p, corte, x, y] of [
    ['sagital', 25, 24.5, 75.5], ['sagital', 97, 96.5, 3.5],
    ['coronal', 25, 24.5, 75.5], ['coronal', 97, 96.5, 3.5],
    ['axial', 5, 24.5, 24.5], ['axial', 77, 96.5, 96.5],
  ] as const) {
    await irParaCorte(page, p, corte)
    await pronto(page, p, corte)
    await expect.poll(() => medir(page, p, 'marca')).not.toBeNull()
    await expect(page.getByText('Carregando este corte')).toHaveCount(0)
    const [e, q] = [(await medir(page, p, 'marca'))!, (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!]
    const daqui = () => guardadas.find((s) => s.plano === p && s.corte === corte - 1)
    // o corte pode ainda estar chegando: o clique antes da hora so avisa
    await expect.poll(async () => {
      if (!daqui()) await page.mouse.click(q.x + e.x, q.y + e.y)
      return Boolean(daqui())
    }, { message: `${p} ${corte} chegou ao servidor`, intervals: [500] }).toBe(true)
    const m = await pintado(page, daqui()!.mascara)
    expect(Math.abs(m.x - x), `${p} ${corte}: coluna ${m.x}`).toBeLessThanOrEqual(0.5)
    expect(Math.abs(m.y - y), `${p} ${corte}: linha ${m.y}`).toBeLessThanOrEqual(0.5)
  }
})

test('RDX-040: o clique esquerdo é do pincel; botão direito, linhas e quadro inclinado', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  await irParaCorte(page, 'axial', CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  await pronto(page, 'axial', CORTE_DA_ESFERA)
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  const cortes = () => Promise.all(['axial', 'sagital', 'coronal'].map((p) => page.locator(`[data-barra-cortes="${p}"]`).inputValue()))
  const antes = await cortes()
  const q = (await quadro(page, 'axial').boundingBox())!
  const ponto = (x: number, y: number) => [q.x + q.width * x, q.y + q.height * y] as const
  // pintar por cima das linhas nao as arrasta, e o duplo clique nao amplia o quadro
  await page.mouse.move(...ponto(0.5, 0.5))
  await page.mouse.down()
  await page.mouse.move(...ponto(0.6, 0.6), { steps: 6 })
  await page.mouse.up()
  await page.mouse.dblclick(...ponto(0.4, 0.4))
  await expect.poll(() => guardadas.length).toBe(1)
  expect(await cortes()).toEqual(antes)
  await expect(quadro(page, 'coronal')).toBeVisible()
  // com o botao apertado, a roda nao troca o corte
  await page.mouse.move(...ponto(0.45, 0.6))
  await page.mouse.down()
  await page.mouse.wheel(0, 300)
  await page.mouse.move(...ponto(0.5, 0.65), { steps: 3 })
  await page.mouse.up()
  expect(await cortes()).toEqual(antes)
  // o botao direito muda o brilho, como sempre
  const janela = (await situacao(page, 'axial'))![2]
  await page.mouse.move(...ponto(0.3, 0.3))
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(...ponto(0.5, 0.3), { steps: 5 })
  await page.mouse.up({ button: 'right' })
  await expect.poll(async () => (await situacao(page, 'axial'))?.[2]).not.toBe(janela)
  // uma ferramenta da Estacao larga o pincel: agora o clique move as linhas
  const pintura = guardadas[0].mascara
  await page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: /^Linhas/ }).click()
  await page.mouse.click(...ponto(0.35, 0.35))
  await expect.poll(cortes).not.toEqual(antes)
  expect(guardadas[0].mascara).toBe(pintura)
  // linhas giradas: o quadro inclinado avisa e nao aceita pintura
  await page.keyboard.press('{') // gira 5 graus em volta do axial: o sagital e o coronal inclinam
  await page.locator('[data-painel-pintura]').getByRole('button', { name: /^Pincel B/ }).click()
  const s = (await quadro(page, 'sagital').boundingBox())!
  await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2)
  await expect(quadro(page, 'sagital').getByText(/Este quadro está inclinado/)).toBeVisible()
  await foto(page, 'rdx-040-inclinado')
  await page.getByRole('button', { name: 'Restaurar ângulos' }).first().click()
  await expect(quadro(page, 'sagital').getByText(/Este quadro está inclinado/)).toHaveCount(0)
  expect(guardadas).toHaveLength(1)
})

test('RDX-040: com outra série aberta, oferece a tela da Pintura', async ({ page }) => {
  await abrirEstacao(page, '1.2.3.outra')
  await page.locator('[data-modo="segmentar"]').click()
  await expect(page.getByText(/A pintura deste exame fica em outra série/)).toBeVisible()
  await expect(page.locator('[data-quadro-pintura]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
  await expect(page.getByRole('button', { name: 'Voltar ao 3D' })).toBeVisible()
})

test('RDX-042: semente em 3D — pontos em planos diferentes, prévia nos três e a esfera inteira gravada no lugar certo', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of ['axial', 'sagital', 'coronal'] as const) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of ['axial', 'sagital', 'coronal'] as const) await pronto(page, p, CORTE_DA_ESFERA)
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.locator('[data-painel-pintura]').getByRole('button', { name: /^Sementes/ }).click()
  /** um ponto a (dx, dy) raios do meio da esfera */
  const marcar = async (p: P2d, dx: number, dy: number) => {
    const [e, q] = [(await medir(page, p, 'esfera'))!, (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!]
    await page.mouse.click(q.x + e.x + (dx * e.largura) / 2, q.y + e.y + (dy * e.altura) / 2)
  }
  await marcar('axial', 0.3, 0.2)
  await page.getByRole('button', { name: /Fora \(0\)/ }).click()
  await marcar('axial', 1.4, 0)
  await marcar('sagital', 0, -1.3)
  await marcar('coronal', 0, 1.3)
  await expect(page.getByRole('button', { name: /Fora \(3\)/ })).toBeVisible()
  const inicio = Date.now()
  await page.getByRole('button', { name: 'Crescer em 3D' }).click()
  await expect(page.getByText(/^Prévia de/)).toBeVisible({ timeout: 60_000 })
  console.log(`semente em 3D: ${Date.now() - inicio} ms ate a previa`)
  // a previa aparece sobre a esfera, nos tres quadros, e nada foi gravado
  for (const p of ['axial', 'sagital', 'coronal'] as const) {
    const m = await pintado(page, await page.locator(`[data-previa-3d="${p}"]`).evaluate((c) => {
      // a cor da previa e translucida: aqui so interessa onde ha tinta
      const tela = c as HTMLCanvasElement
      const x = tela.getContext('2d')!
      const img = x.getImageData(0, 0, tela.width, tela.height)
      for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] ? 255 : 0
      const nova = Object.assign(document.createElement('canvas'), { width: tela.width, height: tela.height })
      nova.getContext('2d')!.putImageData(img, 0, 0)
      return nova.toDataURL()
    }))
    expect([m.largura, m.altura]).toEqual(TAMANHO[p])
    expect(m.n, `${p}: pontos na prévia`).toBeGreaterThan(700) // o meio da esfera tem uns 800
    expect(Math.abs(m.x - ESFERA_NA_IMAGEM[p][0]), `${p}: coluna ${m.x}`).toBeLessThanOrEqual(1)
    expect(Math.abs(m.y - ESFERA_NA_IMAGEM[p][1]), `${p}: linha ${m.y}`).toBeLessThanOrEqual(1)
  }
  expect(guardadas).toHaveLength(0)
  await foto(page, 'rdx-042-previa')

  await page.getByRole('button', { name: 'Aceitar' }).click()
  await expect(page.getByText(/gravada em \d+ cortes/)).toBeVisible()
  // confere voxel a voxel com a esfera do exame (raio 8 mm; voxel de 0,5 mm)
  let [comum, minha, dela] = [0, 0, 0]
  const porCorte = await page.evaluate(async (lista) => Promise.all(lista.map(async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    const x = c.getContext('2d')!
    x.drawImage(img, 0, 0)
    const { data } = x.getImageData(0, 0, c.width, c.height)
    return Array.from({ length: c.width * c.height }, (_, i) => (data[i * 4 + 3] > 127 ? 1 : 0))
  })), guardadas.map((s) => s.mascara))
  for (let k = 0; k < CORTES; k += 1) {
    const i = guardadas.findIndex((s) => s.corte === k)
    for (let j = 0; j < LADO * LADO; j += 1) {
      const naEsfera = Math.hypot((j % LADO) - CENTRO, Math.floor(j / LADO) - CENTRO, k - CENTRO) <= 16
      const pintou = i >= 0 && porCorte[i][j] === 1
      dela += naEsfera ? 1 : 0
      minha += pintou ? 1 : 0
      comum += naEsfera && pintou ? 1 : 0
    }
  }
  const dice = (2 * comum) / (dela + minha)
  console.log(`semente em 3D: Dice ${dice.toFixed(3)} em ${guardadas.length} cortes`)
  expect(dice).toBeGreaterThanOrEqual(0.9)
  expect(guardadas.every((s) => s.plano === 'axial')).toBe(true)
  await foto(page, 'rdx-042-aceita')
})
