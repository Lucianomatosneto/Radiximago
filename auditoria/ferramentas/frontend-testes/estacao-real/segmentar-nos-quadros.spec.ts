// RDX-040: no modo Segmentar da nova tela, pinta-se nos proprios quadros. Com o
// motor real e o exame sintetico: o que a pessoa pinta sobre a esfera tem de chegar
// ao servidor no lugar da esfera, nos tres planos, em qualquer zoom e tamanho.
import { expect, test, type Page } from '@playwright/test'
import { abrir, CALIBRADO, foto, irParaCorte, medir, pontosClaros, type Plano } from './apoio'
import { abrirEstacao, CENTRO, CORTES, CORTE_DA_ESFERA, ESFERA_NA_IMAGEM, LADO, png, TAMANHO, type Guardada, type P2d } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })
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
          const caixas = Array.from(q.querySelectorAll('[role="toolbar"], [data-letra], [data-nome-do-plano], [data-cine], [data-barra-cortes]')).map((e) => ({ e, r: e.getBoundingClientRect() })).filter((c) => c.r.width > 0)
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

test('RDX-133: a linha de referência não aparece na frente de nenhuma letra', async ({ page }) => {
  await abrir(page)
  for (const layout of ['1', '2', '3', '4']) {
    await page.keyboard.press(layout)
    await page.waitForTimeout(700)
    // uma foto so por layout: com uma por letra (48), o teste passou dos 4 minutos no GitHub (RDX-077)
    const png = (await page.screenshot()).toString('base64')
    // letra branca em fundo escuro: ponto de cor viva e a linha (ou a bolinha dela) passando na frente
    const letras = await page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
      c.drawImage(img, 0, 0)
      return Array.from(document.querySelectorAll<HTMLElement>('[data-plano]:not([data-plano="tresD"]) [data-letra]')).flatMap((letra) => {
        const r = letra.getBoundingClientRect()
        if (!r.width || !r.height) return []
        // so o que esta inteiro dentro da letra: a borda dela se mistura com a linha que passa atras
        const [x, y] = [Math.ceil(r.left), Math.ceil(r.top)]
        const { data } = c.getImageData(x, y, Math.floor(r.right) - x, Math.floor(r.bottom) - y)
        let coloridos = 0
        for (let k = 0; k < data.length; k += 4) if (Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]) > 110) coloridos += 1
        return [{ qual: `${letra.closest('[data-plano]')!.getAttribute('data-plano')} ${letra.dataset.letra}`, coloridos }]
      })
    }, png)
    expect(letras, `layout ${layout}`).toHaveLength(12)
    expect(letras.filter((l) => l.coloridos > 2), `layout ${layout}`).toEqual([])
  }
})

test('RDX-138: um quadro ampliado, com cada plano no lugar: os outros mostram as letras, sem o texto de informações; e abrir não avisa nada no console', async ({ page }) => {
  const avisos: string[] = []
  page.on('console', (m) => { if (/not registered with this toolGroup/.test(m.text())) avisos.push(m.text()) })
  await abrir(page)
  for (const p of ['axial', 'sagital', 'coronal'] as const) {
    await quadro(page, p).getByRole('button', { name: /^Ampliar/ }).click()
    await page.waitForTimeout(800)
    await expect(quadro(page, p).getByText(/^\d+\/\d+ · \d+%/)).toHaveCount(1) // no quadro grande, continua
    for (const outro of (['axial', 'sagital', 'coronal'] as const).filter((q) => q !== p)) {
      await expect(quadro(page, outro).locator('[data-letra]')).toHaveCount(4)
      await expect(quadro(page, outro).getByText(/^\d+\/\d+ · \d+%/)).toHaveCount(0)
    }
    await foto(page, `rdx-138-${p}`)
    await quadro(page, p).getByRole('button', { name: 'Voltar ao layout' }).click()
  }
  expect(avisos).toEqual([])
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
  // RDX-138: o convite para escolher a estrutura nao cobre letra nem botao
  const convite = page.getByText(/^(Crie|Escolha) .*estrutura/).first()
  await expect(convite).toBeVisible()
  expect(await convite.evaluate((c) => {
    const a = c.getBoundingClientRect()
    return Array.from(c.closest('main')!.querySelectorAll('[role="toolbar"], [data-letra], [data-cine], [data-barra-cortes]')).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom }).length
  })).toBe(0)
  await foto(page, 'rdx-138-convite')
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

test('RDX-156: a estrutura que já existe é anunciada; apagar de todos os cortes tira dos três planos, e recuperar traz de volta', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of ['axial', 'sagital', 'coronal'] as const) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of ['axial', 'sagital', 'coronal'] as const) await pronto(page, p, CORTE_DA_ESFERA)
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  for (const p of ['axial', 'sagital', 'coronal'] as const) await pintarNaEsfera(page, p)
  await expect.poll(() => guardadas.length).toBe(3)
  const nome = guardadas[0].nome
  await expect(page.getByText(`"${nome}" já existe neste exame, pintada em 3 cortes`, { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: `Continuar "${nome}"` })).toBeVisible()

  const folhas = page.locator('[data-camada-pintura] canvas')
  await expect(folhas.first()).toBeAttached()
  await page.getByRole('button', { name: `Apagar ${nome} de todos os cortes` }).click()
  const confirmar = page.getByRole('button', { name: 'Apagar 3 cortes' })
  await confirmar.scrollIntoViewIfNeeded()
  await foto(page, 'rdx-156-confirmar')
  await confirmar.click()
  await expect(page.getByText(`"${nome}" apagada de 3 cortes.`)).toBeVisible()
  expect(guardadas).toHaveLength(0)
  await expect(folhas).toHaveCount(0)
  const recuperar = page.getByRole('button', { name: `Recuperar ${nome}: 3 cortes` })
  await recuperar.scrollIntoViewIfNeeded()
  await foto(page, 'rdx-156-apagada')
  await recuperar.click()
  await expect.poll(() => guardadas.length).toBe(3)
  await expect(folhas).toHaveCount(3)
})

// RDX-222, teste do Luciano na v214: o painel rolava para o lado e cortava o comeco dos textos.
// O navegador da bancada esconde a barra de rolagem; no Windows ela tira 15 pontos do painel.
const BARRA_DO_WINDOWS = '[data-estacao] > aside { padding-right: 15px }'
for (const [idioma, width, height] of [['pt', 1278, 987], ['en', 1278, 987], ['es', 1278, 987], ['fr', 1278, 987], ['pt', 600, 360], ['fr', 600, 360]] as const) {
  test(`RDX-222: o painel Segmentar não rola para o lado (${idioma}, ${width} x ${height})`, async ({ page }) => {
    await page.context().addCookies([{ name: 'idioma', value: idioma, url: 'http://127.0.0.1:3790' }])
    await abrirEstacao(page)
    await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined)) // em tela cheia, a janela nao muda de tamanho
    await page.setViewportSize({ width, height })
    if (width > 1000) await page.addStyleTag({ content: BARRA_DO_WINDOWS })
    await page.locator('[data-modo="segmentar"]').click()
    const painel = page.locator('[data-painel-pintura]')
    await painel.getByRole('textbox').first().fill('Canalmandibulardireitosemespacosnonome') // o pior caso: nada onde quebrar a linha
    await painel.getByRole('button', { name: /^\+/ }).click()
    await expect(painel.locator('[data-estrutura-ativa]')).toContainText('Canalmandibular')
    for (const tecla of ['p', 's', 'g', 'n']) {
      await page.keyboard.press(tecla)
      await page.waitForTimeout(400)
      const sobra = await page.evaluate(() => {
        const aside = document.querySelector('[data-estacao] > aside')!
        const direita = (e: Element) => e.getBoundingClientRect().left + e.clientLeft + e.clientWidth
        const rolam = [aside, ...aside.querySelectorAll('*')].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX))
          // quem passa da borda, para o relatorio da falha
          .map((e) => [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > direita(e) + 1 && !x.children.length).map((x) => `${x.tagName} "${x.textContent}" passa`).join('; ') || 'rola')
        // e nada sai do proprio botao
        const saem = [...aside.querySelectorAll('[data-painel-pintura] button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => `sai: ${b.textContent}`)
        return [...rolam, ...saem]
      })
      expect(sobra, `tecla ${tecla}`).toEqual([])
    }
    await foto(page, `rdx-222-${idioma}-${width}`)
  })
}
