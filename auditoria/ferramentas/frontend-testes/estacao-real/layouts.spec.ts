// N1-02: a imagem nunca aparece esticada, em nenhuma troca de painel, layout ou
// tamanho da janela. Antes, ao voltar da Panoramica para 2 x 2, o sagital e o
// coronal ficavam deformados, com aparencia normal e "100%" de zoom.
import { expect, test, type Page } from '@playwright/test'
import { abrir, foto, irParaCorte, medir } from './apoio'

const LAYOUTS = ['Três planos e 3D (2 × 2) (1)', 'Plano principal grande + três (2)', 'Três planos lado a lado (3)', 'Um quadro (ampliado) (4)']
const DOIS_POR_DOIS = LAYOUTS[0]
const PAINEIS = ['Protocolos', 'Série', 'Janela', 'Espessura', 'Ângulo', '3D', 'Medidas', 'Reformatar', 'Panorâmica', 'Pasta do exame', 'Momentos', 'Aula', 'Vídeo', 'Implante']
const PLANOS = ['axial', 'sagital', 'coronal'] as const

const layout = (page: Page, nome: string) => page.getByRole('button', { name: nome, exact: true }).click()
async function painel(page: Page, nome: string) {
  // a grade de paineis recolhe sozinha depois da escolha: pode sumir entre
  // olhar e clicar, entao abre e tenta de novo
  await expect(async () => {
    const recolhida = page.getByRole('button', { name: 'Acesse os recursos aqui' })
    if (await recolhida.isVisible()) await recolhida.click({ timeout: 1_000 })
    await page.getByRole('button', { name: nome, exact: true }).first().click({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}
/** os dois planos passam pelo centro da esfera */
async function naEsfera(page: Page) {
  await irParaCorte(page, 'sagital', 41)
  await irParaCorte(page, 'coronal', 41)
}

/** O que ha de errado nos quadros visiveis (lista vazia = nada). */
async function deformados(page: Page): Promise<string[]> {
  const problemas: string[] = []
  for (const p of PLANOS) {
    // 1) os pontos da imagem e o espaco dela na tela tem a mesma proporcao (menos de 1%)
    const diferenca = await page.evaluate((plano) => {
      const tela = document.querySelector<HTMLCanvasElement>(`[data-plano="${plano}"] canvas`)!
      const r = tela.getBoundingClientRect()
      return r.width ? Math.abs((r.width / r.height) / (tela.width / tela.height) - 1) : null
    }, p)
    if (diferenca === null) continue // quadro escondido neste layout
    if (diferenca >= 0.01) problemas.push(`${p}: esticado ${(diferenca * 100).toFixed(0)}%`)
    // 2) a esfera continua redonda e inteira (2 pontos de folga na medicao)
    const esfera = await medir(page, p, 'esfera')
    if (!esfera) problemas.push(`${p}: sem a esfera`)
    else if (Math.abs(esfera.largura - esfera.altura) > 2) problemas.push(`${p}: esfera de ${esfera.largura.toFixed(0)} x ${esfera.altura.toFixed(0)}`)
  }
  return problemas
}

// Sem placa de video, um servidor lento pode ficar segundos so desenhando: ai a
// propria medicao espera. O prazo e folgado; a exigencia continua a mesma.
const PRAZO = { timeout: 40_000 }
const conferir = (page: Page, momento: string) =>
  expect.poll(() => deformados(page), { message: momento, ...PRAZO }).toEqual([])

test.beforeEach(async ({ page }) => {
  await abrir(page)
  await naEsfera(page)
  await conferir(page, 'ao abrir')
})

test('N1-02: Panorâmica e volta ao 2 × 2 não deformam o sagital e o coronal', async ({ page }) => {
  const antes = (await medir(page, 'sagital', 'esfera'))!
  await painel(page, 'Panorâmica')
  await conferir(page, 'na Panorâmica')
  await layout(page, DOIS_POR_DOIS)
  await conferir(page, 'de volta ao 2 × 2')
  await foto(page, 'n1-02-volta-da-panoramica')
  // volta do mesmo tamanho, e continua certo depois de restaurar o zoom
  expect(Math.abs((await medir(page, 'sagital', 'esfera'))!.largura - antes.largura)).toBeLessThan(3)
  await page.getByRole('button', { name: 'Restaurar zoom e posição' }).first().click()
  await naEsfera(page) // restaurar tambem volta ao corte do meio
  await conferir(page, 'depois de restaurar o zoom')
})

test('N1-02: nenhuma troca de layout ou de painel deforma a imagem', async ({ page }) => {
  test.setTimeout(480_000)
  for (const de of LAYOUTS) {
    for (const para of LAYOUTS) {
      if (de === para) continue
      await layout(page, de)
      await layout(page, para)
      await conferir(page, `${de} -> ${para}`)
    }
  }
  await layout(page, DOIS_POR_DOIS)
  for (const nome of PAINEIS) {
    await painel(page, nome)
    await conferir(page, `painel ${nome}`)
  }
})

test('N1-02: o zoom escolhido vale em relação ao quadro e volta igual depois da troca', async ({ page }) => {
  const largura = async () => (await medir(page, 'axial', 'esfera'))!.largura
  const zoom = () => page.locator('[data-plano="axial"]').innerText().then((x) => x.match(/(\d+)%/)?.[1])
  const original = await largura()
  // aproxima o axial 1 passo pelo botao do quadro
  await page.locator('[data-plano="axial"]').hover()
  await page.locator('[data-plano="axial"]').getByRole('button', { name: 'Aproximar (zoom +)' }).click()
  await expect.poll(largura, PRAZO).toBeGreaterThan(original + 5)
  const [ampliada, escolhido] = [await largura(), await zoom()]
  expect(Number(escolhido)).toBeGreaterThan(100)
  await layout(page, LAYOUTS[2])
  await conferir(page, 'com zoom, em tres colunas')
  expect(await zoom()).toBe(escolhido)
  await layout(page, DOIS_POR_DOIS)
  await expect.poll(async () => Math.abs((await largura()) - ampliada), PRAZO).toBeLessThan(3)
  expect(await zoom()).toBe(escolhido)
})

test('N1-02: mudar o tamanho da janela ou recolher o painel não deforma a imagem', async ({ page }) => {
  for (const [width, height] of [[1100, 700], [1280, 720], [1400, 850]]) {
    await page.setViewportSize({ width, height })
    await conferir(page, `janela de ${width} x ${height}`)
  }
  await page.getByRole('button', { name: 'Recolher o painel' }).click()
  await conferir(page, 'painel recolhido')
})

// RDX-066: entre o quadro mudar e o motor redesenhar, as medidas e linhas ficariam fora do
// lugar sobre a imagem antiga. Nos layouts 3 e 4 o motor esta livre quando a janela muda.
test('RDX-066: nenhum momento com as linhas à mostra sobre a imagem do tamanho antigo', async ({ page }) => {
  for (const [nome, [width, height]] of [[LAYOUTS[0], [1100, 700]], [LAYOUTS[2], [1400, 850]], [LAYOUTS[3], [1150, 720]]] as const) {
    await layout(page, nome)
    await conferir(page, nome)
    await page.evaluate(() => {
      const w = window as unknown as { vistos: { antigas: number; expostas: number }; parar: boolean }
      w.vistos = { antigas: 0, expostas: 0 }
      w.parar = false
      // O tamanho que foi para a tela: este observador roda depois do da Estacao, no mesmo
      // quadro. Ler o tamanho na hora daria o da janela nova antes de ela ser pintada, e
      // numa maquina lenta o teste acusava o que ninguem viu
      const pintado = new Map<Element, [number, number]>()
      const anotar = new ResizeObserver((l) => l.forEach((e) => pintado.set(e.target, [(e.target as HTMLElement).clientWidth, (e.target as HTMLElement).clientHeight])))
      document.querySelectorAll('[data-plano] canvas.cornerstone-canvas').forEach((c) => anotar.observe(c))
      // o relogio dispara depois da pintura: e o que a pessoa ve
      const olhar = () => requestAnimationFrame(() => setTimeout(() => {
        for (const q of document.querySelectorAll('[data-plano]')) {
          const tela = q.querySelector<HTMLCanvasElement>('canvas.cornerstone-canvas')!
          const linhas = q.querySelector('.svg-layer')
          const [largura, altura] = pintado.get(tela) ?? [0, 0]
          if (!largura || !linhas) continue
          if (Math.abs(tela.width - largura) <= 1 && Math.abs(tela.height - altura) <= 1) continue
          w.vistos.antigas += 1
          if (getComputedStyle(linhas).opacity !== '0') w.vistos.expostas += 1
        }
        if (!w.parar) olhar()
      }))
      olhar()
    })
    await page.setViewportSize({ width, height })
    await conferir(page, `${nome}: janela de ${width} x ${height}`)
    const vistos = await page.evaluate(() => { const w = window as unknown as { vistos: object; parar: boolean }; w.parar = true; return w.vistos })
    expect(vistos, nome).toMatchObject({ expostas: 0 })
    expect((vistos as { antigas: number }).antigas, `${nome}: a troca de tamanho nao foi vista`).toBeGreaterThan(0)
    await expect(page.locator('[data-ajustando]')).toHaveCount(0)
  }
})

// RDX-154 (teste do Luciano de 25/12, 1278 x 808): a tecla 2 levava 2 s, porque os cortes esperavam
// o 3D ser desenhado; e, no quadro ampliado, as bolinhas de girar cobriam as letras das miniaturas.
test('RDX-154: na troca de layout, os planos não esperam o 3D; e nada cobre as letras das miniaturas', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await conferir(page, 'janela de 1278 x 808')
  for (const tecla of ['2', '1']) {
    await page.evaluate(() => {
      const w = window as unknown as { ordem: string[] }
      w.ordem = []
      const contar = () => { w.ordem.push('quadro'); if (w.ordem.length < 400) requestAnimationFrame(contar) }
      requestAnimationFrame(contar)
      for (const q of document.querySelectorAll<HTMLElement>('[data-plano]')) {
        // o motor muda a largura da tela de desenho ao desenhar no tamanho novo
        const tela = q.querySelector('canvas.cornerstone-canvas')!
        const vigia = new MutationObserver(() => { w.ordem.push(q.dataset.plano!); vigia.disconnect() })
        vigia.observe(tela, { attributes: true, attributeFilter: ['width'] })
      }
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    await page.keyboard.press(tecla)
    const ordem = () => page.evaluate(() => (window as unknown as { ordem: string[] }).ordem)
    await expect.poll(async () => (await ordem()).includes('tresD'), PRAZO).toBe(true)
    const vista = await ordem()
    const ultimoPlano = Math.max(...PLANOS.map((p) => vista.indexOf(p)))
    expect(Math.min(...PLANOS.map((p) => vista.indexOf(p))), `tecla ${tecla}: ${vista}`).toBeGreaterThanOrEqual(0)
    // pelo menos um quadro da tela entre eles: os cortes novos ja apareceram
    expect(vista.slice(ultimoPlano, vista.indexOf('tresD')), `tecla ${tecla}`).toContain('quadro')
    await conferir(page, `tecla ${tecla}`)
  }
  // ida e volta rapidas: o 3D termina no tamanho do quadro, e nao no do meio do caminho
  for (const espera of [0, 60, 120]) {
    await page.keyboard.press('2')
    await page.waitForTimeout(espera)
    await page.keyboard.press('1')
    await page.waitForTimeout(1500)
    const tamanhos = () => page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('[data-plano="tresD"] canvas.cornerstone-canvas')!
      return Math.max(Math.abs(c.width - c.clientWidth), Math.abs(c.height - c.clientHeight))
    })
    await expect.poll(tamanhos, { message: `2 e 1 com ${espera} ms`, ...PRAZO }).toBeLessThanOrEqual(1)
  }
  await page.keyboard.press('4')
  await conferir(page, 'tecla 4')
  await expect(page.locator('[data-ajustando]')).toHaveCount(0)
  for (const [p, bolinhas] of [['axial', 4], ['sagital', 0], ['coronal', 0]] as const) {
    await expect.poll(() => page.locator(`[data-plano="${p}"] .svg-layer circle`).count(), { message: p }).toBe(bolinhas)
  }
  // na miniatura, a escala some inteira: nem a barra, nem o texto
  await expect(page.locator('[data-plano="axial"] .svg-layer')).toContainText('mm')
  await expect(page.locator('[data-plano="sagital"] .svg-layer')).not.toContainText('mm')
  await foto(page, 'rdx-154-miniaturas')
})
