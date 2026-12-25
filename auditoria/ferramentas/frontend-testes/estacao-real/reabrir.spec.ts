// N2-01 (RDX-025): sair da tomografia e voltar SEM recarregar a pagina deixava
// os quadros pretos ja na 2a vez (a imagem 3D guardada era de uma area de
// desenho que nao existia mais). N2-02: desfazer com a seta pela metade.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, abrir, foto, irParaCorte, pontosClaros } from './apoio'
import { abrirImagemSalva, responder } from './simular'

const irPara = (page: Page, endereco: string) =>
  page.evaluate((e) => (window as unknown as { next: { router: { push: (e: string) => void } } }).next.router.push(e), endereco)
/**
 * Sai da Estacao e devolve quanto a tela levou para sair (ms). Aqui leva menos de
 * 1 s; no GitHub passou varias vezes dos 5 s que o Playwright espera por padrao.
 * Tela presa de verdade continua reprovando, aos 60 s.
 */
const sair = async (page: Page) => {
  const inicio = Date.now()
  await irPara(page, '/banco-imagens')
  await expect(page.locator('[data-estacao]'), 'a Estação não saiu da tela').toHaveCount(0, { timeout: 60_000 })
  return Date.now() - inicio
}
const temImagem = async (page: Page) => {
  await expect.poll(() => pontosClaros(page, 'axial'), { timeout: 60_000, message: 'axial preto' }).toBeGreaterThan(500)
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 60_000, message: '3D preto' }).toBeGreaterThan(500)
}

/** guarda as areas de desenho (WebGL) que a pagina abre, para conta-las e derruba-las */
const anotarAreas = (page: Page) =>
  page.addInitScript(() => {
    const areas: WebGL2RenderingContext[] = []
    Object.assign(window, { areas })
    const original = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      const c = original.apply(this, a)
      if (a[0] === 'webgl2' && c && !areas.includes(c as WebGL2RenderingContext)) areas.push(c as WebGL2RenderingContext)
      return c
    } as never
  })
/**
 * Quantas estao abertas. Fora a de 4 x 4 pontos que a biblioteca (vtk.js, supportsNorm16Linear) abre
 * uma unica vez por pagina, para testar a placa, e nao solta se faltar o recurso (caso do GitHub).
 */
const areasVivas = (page: Page) => page.evaluate(() =>
  (window as unknown as { areas: WebGL2RenderingContext[] }).areas.filter((c) => !c.isContextLost()).filter((c, i, l) => c.canvas.width !== 4 || c.canvas.height !== 4 || l.findIndex((o) => o.canvas.width === 4 && o.canvas.height === 4) !== i).length)

/** todas as que a pagina ja pediu, contando as perdidas */
const areasPedidas = (page: Page) => page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.length)

test('sair e reabrir 10 vezes sem recarregar a página: nenhum quadro preto', async ({ page }) => {
  const avisos: string[] = []
  page.on('console', (m) => { if (/context lost|Too many active WebGL|INVALID_OPERATION/i.test(m.text())) avisos.push(m.text()) })
  await anotarAreas(page)
  await abrir(page)
  const aoAbrir = await areasVivas(page)
  await page.evaluate(() => { (window as unknown as { mesmaPagina: boolean }).mesmaPagina = true })
  avisos.length = 0 // o motor testa a placa ao ligar
  const saidas: number[] = []
  for (let vez = 1; vez <= 10; vez++) { // as 20 vezes sao no teste seguinte, pelo caminho completo
    saidas.push(await sair(page))
    await irPara(page, `/estacao?estudo=${CALIBRADO}`)
    await temImagem(page)
    expect(await areasVivas(page), `áreas abertas na vez ${vez}`).toBeLessThanOrEqual(aoAbrir) // RDX-131: a mesma area e usada de novo
  }
  console.log(`tempo para sair da Estação (ms): ${saidas.join(' ')}`)
  expect(await page.evaluate(() => (window as unknown as { mesmaPagina?: boolean }).mesmaPagina)).toBe(true)
  expect(avisos).toEqual([]) // RDX-111: nem a liberacao de proposito escreve "context lost"
})

// RDX-103: o caminho do teste do Luciano na 196. O visualizador fica no meio (ele tem os
// proprios motores), e a pessoa sai antes de a carga terminar.
const naoRecarregou = (page: Page) => page.evaluate(() => (window as unknown as { mesmaPagina?: boolean }).mesmaPagina)
async function abrirVisualizador(page: Page) {
  await page.getByRole('checkbox', { name: 'Selecionar imagem #1' }).press('Space')
  await page.getByRole('button', { name: /▶/ }).click()
  await page.locator('[data-celula="0"]').dblclick()
}
async function comTomografiaSalva(page: Page) {
  await anotarAreas(page)
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.route('**/search/101/series', (r) => responder(r, { series: [{ series_instance_uid: `${CALIBRADO}.1`, modalidade: 'CT', total_instancias: 80, descricao: 'Exame sintetico' }] }))
  await page.route('**/search/101/serie-info', (r) => responder(r, { eh_serie: true, total_cortes: 80, orthanc_reference_id: 55 }))
  await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: 80 })
  await page.locator('[data-celula="0"]').dblclick()
}

test('visualizador, Estação, visualizador e sair, 20 vezes, metade antes do fim da carga: sem quadro preto e sem área presa', async ({ page }) => {
  test.setTimeout(900_000)
  await page.setViewportSize({ width: 1278, height: 808 })
  const avisos: string[] = []
  page.on('console', (m) => { if (/context lost|Too many active WebGL|INVALID_OPERATION|shader program/i.test(m.text())) avisos.push(m.text()) })
  let areasNaMetade = 0
  let atraso = 500 // cortes lentos nas primeiras voltas: depois eles ja estao na memoria
  await page.route('**/frames/**', async (r) => { await new Promise((ok) => setTimeout(ok, atraso)); await r.continue().catch(() => undefined) })
  await comTomografiaSalva(page)
  await page.evaluate(() => { (window as unknown as { mesmaPagina: boolean }).mesmaPagina = true })
  for (let vez = 1; vez <= 20; vez++) {
    if (vez > 1) await abrirVisualizador(page)
    if (vez > 6) atraso = 0
    await page.locator('[data-abrir-estacao]').click()
    await expect(page.locator('[data-estacao]')).toBeVisible()
    if (vez % 2) await page.waitForTimeout(100 * (vez % 8)) // sai cedo, cada vez num momento
    else await temImagem(page)
    await expect(page.getByRole('button', { name: 'Recarregar imagem' }), `aviso na vez ${vez}`).toHaveCount(0)
    await page.getByRole('button', { name: 'Visualizador' }).first().click()
    await expect(page.locator('[data-abrir-estacao]')).toBeVisible()
    await irPara(page, '/sugestoes')
    await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
    // RDX-131: as areas esperam a proxima tela, e o numero delas nao cresce
    expect(await areasVivas(page), `áreas na vez ${vez}`).toBeLessThanOrEqual(4)
    if (vez === 10) areasNaMetade = await areasPedidas(page)
    await irPara(page, '/minhas-imagens')
  }
  expect(await areasPedidas(page), 'áreas novas pedidas da 11ª à 20ª volta').toBe(areasNaMetade)
  expect(await naoRecarregou(page)).toBe(true)
  expect(avisos).toEqual([])
})

test('sair com a primeira imagem ainda na fila deixa a área livre na hora para a próxima tela', async ({ page }) => {
  // nenhum corte chega: num exame grande, a imagem do visualizador espera minutos atras do volume
  await page.route('**/frames/**', () => undefined)
  await comTomografiaSalva(page)
  await expect.poll(() => areasVivas(page)).toBeGreaterThan(0)
  await page.locator('[data-abrir-estacao]').click()
  await expect(page.locator('[data-estacao]')).toBeVisible()
  await page.waitForTimeout(3000) // a previa do corte tambem pede a area dela
  await irPara(page, '/sugestoes')
  await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
  const pedidas = await areasPedidas(page)
  for (let vez = 1; vez <= 3; vez++) {
    await irPara(page, '/minhas-imagens')
    await abrirVisualizador(page)
    await expect(page.locator('[data-abrir-estacao]')).toBeVisible()
    await page.waitForTimeout(1500)
    await irPara(page, '/sugestoes')
    await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
  }
  expect(await areasPedidas(page), 'a área continuou presa à imagem que não chegou').toBe(pedidas)
})

test('a placa para com o visualizador 2D aberto: mostra o erro, em vez de congelar com o número do corte mudando', async ({ page }) => {
  await comTomografiaSalva(page)
  const erro = page.getByRole('button', { name: 'Tentar de novo' })
  await expect.poll(() => areasVivas(page)).toBeGreaterThan(0)
  await expect(page.locator('[data-abrir-estacao]')).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(erro).toHaveCount(0)
  await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await expect(page.getByText(/A placa de vídeo parou de desenhar/).first()).toBeVisible()
  await foto(page, 'rdx-103-2d')
  await erro.first().click()
  await expect(erro).toHaveCount(0)
  await expect.poll(() => areasVivas(page)).toBeGreaterThan(0)
})

test('com o erro na tela, os botões em volta da imagem continuam recebendo o clique', async ({ page }) => {
  await anotarAreas(page)
  const item = (id: number) => ({
    curation_id: id, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: 'Imagem sintética.', salvo_em: '2026-11-01T10:00:00Z',
    viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${CALIBRADO}`, marcacoes: [], dentes: [36],
  })
  await page.route('**/saved-images/', (r) => responder(r, { itens: [item(101), item(102)] }))
  await page.goto('/minhas-imagens')
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: `Selecionar imagem #${n}` }).press('Space')
  await page.getByRole('button', { name: /▶/ }).click()
  /** derruba a placa e devolve os botoes que ficaram embaixo do quadro de erro */
  const cobertos = async () => {
    await page.waitForTimeout(1500)
    const livres = () => page.evaluate(() => Array.from(document.querySelectorAll('button')).filter((b) => {
      const r = b.getBoundingClientRect()
      return r.width > 0 && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }).map((b) => b.getAttribute('aria-label') ?? b.title ?? b.textContent ?? ''))
    const antes = await livres()
    await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
    await expect(page.getByRole('button', { name: 'Tentar de novo' }).first()).toBeVisible()
    const depois = await livres()
    return antes.filter((b) => !depois.includes(b))
  }
  expect(await cobertos(), 'no mosaico').toEqual([])
  await page.getByRole('button', { name: 'Tentar de novo' }).first().click()
  await page.locator('[data-celula="0"]').dblclick()
  expect(await cobertos(), 'no visualizador de uma imagem').toEqual([])
})

test('a placa para durante a carga: avisa, volta sozinha uma vez e termina de carregar; na segunda queda, espera a pessoa', async ({ page }) => {
  await anotarAreas(page)
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.route('**/frames/**', async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue().catch(() => undefined) })
  await page.goto(`/estacao?estudo=${CALIBRADO}`)
  await expect.poll(() => areasVivas(page), { timeout: 60_000 }).toBeGreaterThan(0)
  await page.waitForTimeout(1500)
  const derrubar = () => page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await derrubar()
  const botao = page.getByRole('button', { name: 'Recarregar imagem' })
  await expect(botao).toBeVisible({ timeout: 30_000 })
  await temImagem(page)
  await expect(page.locator('[data-queda="voltou"]')).toBeVisible({ timeout: 30_000 })
  await derrubar()
  await expect(botao).toBeVisible()
  await page.waitForTimeout(12_000) // passam 2 conferencias da volta automatica
  await expect(botao).toBeVisible()
  await expect(page.getByText(/volta sozinha/)).toHaveCount(0)
})

// RDX-081: o Inicio e uma tela "de leitura" (conteudo com no maximo 1200 px). A
// marca dela ficava na pagina e encolhia a area dos quadros para 2 px. O teste
// acima nao pegava: o Banco de imagens usa a largura toda, e o Inicio manda o
// curador (o usuario da bancada) para ele. Quem fica no Inicio e o administrador.
for (const tela of ['/dashboard', '/sugestoes'])
  test(`voltar por ${tela} e reabrir 5 vezes: os quadros têm tamanho e imagem`, async ({ page }) => {
    await page.route('**/auth/me', async (r) => {
      const resposta = await r.fetch()
      return r.fulfill({ response: resposta, json: { ...(await resposta.json()), perfil: 'administrador' } })
    })
    await page.route('**/admin/stats', (r) => responder(r, {
      total_imagens_orthanc: 0, total_fichas_curadoria: 0, usuarios_ativos: 1, usuarios_bloqueados: 0, alunos_ativos: 0, aguardando_laudo: 0,
      divergencias_abertas: 0, atividade_recente: [], por_status: {}, imagens: { total: 0, aguardando_curadoria: 0, por_situacao: {}, desativadas: 0 },
    }))
    await abrir(page)
    const quadros = () => page.locator('[data-plano]').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] }))
    const aoAbrir = await quadros()
    expect(aoAbrir).toHaveLength(4)
    for (let vez = 1; vez <= 5; vez++) {
      await irPara(page, tela)
      await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
      expect(new URL(page.url()).pathname).toBe(tela)
      await irPara(page, `/estacao?estudo=${CALIBRADO}`)
      await temImagem(page)
      expect(await quadros(), `vez ${vez}`).toEqual(aoAbrir)
    }
  })

const clicar = async (page: Page, plano: string, x: number, y: number) => {
  const r = (await page.locator(`[data-plano="${plano}"]`).boundingBox())!
  await page.mouse.move(r.x + r.width * x, r.y + r.height * y, { steps: 4 })
  await page.mouse.click(r.x + r.width * x, r.y + r.height * y, { delay: 40 })
  await page.waitForTimeout(600) // antes disso o motor le dois cliques como clique duplo
}
const medidas = (page: Page) => page.getByRole('textbox', { name: /^Nome da medida/ })
const painelMedidas = (page: Page) => page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()

test('a placa de vídeo para: avisa, e "Recarregar imagem" traz a imagem e as medidas', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(e.message))
  await anotarAreas(page)
  await abrir(page)
  await painelMedidas(page)
  await page.keyboard.press('d')
  await clicar(page, 'axial', 0.3, 0.3)
  await clicar(page, 'axial', 0.6, 0.3)
  await expect(medidas(page)).toHaveCount(1)
  await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await page.getByRole('button', { name: 'Copiar diagnóstico' }).click()
  const diagnostico = await page.evaluate(() => navigator.clipboard.readText())
  expect(diagnostico).toMatch(/Placa: (ANGLE|.*SwiftShader|.*llvmpipe)/)
  expect(diagnostico).toMatch(/a placa parou \(motor radix-estacao-1\)/)
  expect(diagnostico).not.toContain(CALIBRADO)
  await foto(page, 'rdx-135-aviso')
  await page.getByRole('button', { name: 'Recarregar imagem' }).click()
  await temImagem(page)
  await expect(page.getByRole('button', { name: 'Recarregar imagem' })).toHaveCount(0)
  await expect(medidas(page)).toHaveCount(1)
  expect(erros, 'a ferramenta Linhas ficou escutando os quadros da cena fechada').toEqual([])
})

// RDX-135: foi o que aconteceu no notebook do Luciano em 25/12: o driver deu erro, o Chrome
// reiniciou a parte grafica em 2 s, e "Recarregar imagem" trouxe tudo de volta
test('RDX-135: a placa para com o exame aberto: a imagem volta sozinha, no mesmo corte, e deixa copiar o diagnóstico', async ({ page }) => {
  await anotarAreas(page)
  await abrir(page)
  await irParaCorte(page, 'sagital', 41)
  await irParaCorte(page, 'coronal', 41)
  await irParaCorte(page, 'axial', 33)
  await page.waitForTimeout(500)
  await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await expect(page.locator('[data-queda="voltaSozinha"]')).toBeVisible()
  await expect(page.locator('[data-queda="voltou"]')).toBeVisible({ timeout: 60_000 }) // sem clicar em nada
  await temImagem(page)
  await expect(page.locator('[data-barra-cortes="axial"]')).toHaveValue('33')
  await foto(page, 'rdx-135-voltou')
  await page.locator('[data-queda="voltou"]').getByRole('button', { name: 'Fechar' }).click()
  await expect(page.locator('[data-queda]')).toHaveCount(0)
  // caiu de novo: nao insiste
  await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await expect(page.locator('[data-queda="texto"]')).toBeVisible()
  await page.waitForTimeout(12_000)
  await expect(page.locator('[data-queda="texto"]')).toBeVisible()
})

// RDX-103: depois de a placa parar de verdade, o Chrome recusa novas areas de desenho
// por uns 2 minutos ("Web page caused context loss and was blocked"). Os quadros
// ficavam pretos, sem aviso nenhum.
test('o navegador recusa desenhar: avisa, e a imagem volta sozinha quando ele libera', async ({ page }) => {
  await page.addInitScript(() => {
    const m = Object.assign(window, { bloqueado: false })
    for (const tela of [HTMLCanvasElement, window.OffscreenCanvas]) {
      const original = tela.prototype.getContext as (...a: unknown[]) => unknown
      tela.prototype.getContext = function (this: unknown, ...a: unknown[]) {
        return m.bloqueado && /webgl/.test(String(a[0])) ? null : original.apply(this, a)
      } as never
    }
  })
  await abrir(page)
  await sair(page)
  await page.evaluate(() => { (window as unknown as { bloqueado: boolean }).bloqueado = true })
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await expect(page.getByRole('button', { name: 'Recarregar imagem' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(12_000) // continua bloqueado: o aviso fica
  await expect(page.getByRole('button', { name: 'Recarregar imagem' })).toBeVisible()
  await page.evaluate(() => {
    (window as unknown as { bloqueado: boolean }).bloqueado = false
    // o prazo de 2 min da biblioteca de imagens acaba: aqui, como se outra aba avisasse
    const key = 'cornerstone3D.webglBlockedUntil'
    const oldValue = localStorage.getItem(key)
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null }))
  })
  await temImagem(page) // sem clicar em nada
  await expect(page.getByRole('button', { name: 'Recarregar imagem' })).toHaveCount(0)
})

test('RDX-132: desenho desligado no navegador: a Estação explica o que fazer', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('radix-estacao-guia-visto', '1')
    for (const tela of [HTMLCanvasElement, window.OffscreenCanvas]) {
      const original = tela.prototype.getContext as (...a: unknown[]) => unknown
      tela.prototype.getContext = function (this: unknown, ...a: unknown[]) { return /webgl/.test(String(a[0])) ? null : original.apply(this, a) } as never
    }
  })
  await page.goto(`/estacao?estudo=${CALIBRADO}`)
  await expect(page.locator('[data-queda="demorou"]')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('[data-queda]')).toContainText('feche todas as janelas do navegador')
  await foto(page, 'rdx-132-sem-webgl')
  await expect(page.getByRole('button', { name: 'Recarregar a página' })).toBeVisible()
})

// a bancada nao conhece as medidas de serie nenhuma: elas valem so na pagina
test('RDX-135: medidas que só existem na página: o aviso diz, e recarregar pede o segundo clique', async ({ page }) => {
  await page.addInitScript(() => {
    const m = Object.assign(window, { bloqueado: false })
    for (const tela of [HTMLCanvasElement, window.OffscreenCanvas]) {
      const original = tela.prototype.getContext as (...a: unknown[]) => unknown
      tela.prototype.getContext = function (this: unknown, ...a: unknown[]) { return m.bloqueado && /webgl/.test(String(a[0])) ? null : original.apply(this, a) } as never
    }
  })
  await abrir(page)
  await painelMedidas(page)
  await page.keyboard.press('d')
  await clicar(page, 'axial', 0.3, 0.3)
  await clicar(page, 'axial', 0.6, 0.3)
  await expect(medidas(page)).toHaveCount(1)
  await page.clock.install()
  await sair(page)
  await page.evaluate(() => { (window as unknown as { bloqueado: boolean }).bloqueado = true })
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await expect(page.locator('[data-queda="voltaSozinha"]')).toBeVisible({ timeout: 30_000 })
  await page.clock.fastForward(121_000)
  await expect(page.locator('[data-queda]')).toContainText('há medidas que só existem nesta página')
  await page.getByRole('button', { name: 'Recarregar a página' }).click()
  await expect(page.getByRole('button', { name: 'Recarregar e perder as medidas' })).toBeVisible()
  await foto(page, 'rdx-135-medidas')
})

test('desfazer com a seta pela metade tira só a seta, e medir continua funcionando', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(e.message))
  page.on('console', (m) => { if (/grouped memos/.test(m.text())) erros.push(m.text()) })
  await abrir(page)
  await painelMedidas(page)
  await page.keyboard.press('d')
  await clicar(page, 'axial', 0.3, 0.3)
  await clicar(page, 'axial', 0.6, 0.3)
  await expect(medidas(page)).toHaveCount(1)
  await page.getByRole('button', { name: /^Seta/ }).first().click()
  await clicar(page, 'axial', 0.3, 0.6)
  await page.keyboard.press('Control+z')
  await expect(medidas(page)).toHaveCount(1) // a distancia fica; a seta pela metade sai
  await page.keyboard.press('d')
  await clicar(page, 'axial', 0.3, 0.7)
  await clicar(page, 'axial', 0.6, 0.7)
  await expect(medidas(page)).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(medidas(page)).toHaveCount(1)
  expect(erros).toEqual([])
})

test('sair com o campo do texto da seta aberto não estraga o desfazer do exame seguinte', async ({ page }) => {
  await abrir(page)
  await painelMedidas(page)
  await page.getByRole('button', { name: /^Seta/ }).first().click()
  await clicar(page, 'axial', 0.3, 0.6)
  await clicar(page, 'axial', 0.5, 0.6)
  await expect(page.getByRole('dialog', { name: 'Texto da seta' })).toBeVisible()
  await sair(page)
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await temImagem(page)
  await painelMedidas(page)
  await expect(medidas(page)).toHaveCount(0)
  for (const y of [0.3, 0.7]) {
    await page.keyboard.press('d')
    await clicar(page, 'axial', 0.3, y)
    await clicar(page, 'axial', 0.6, y)
  }
  await expect(medidas(page)).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(medidas(page)).toHaveCount(1)
})

// RDX-111: placa lenta simulada (a "bandeira" de fim de desenho demora a responder)
test('placa lenta: o 3D fica leve, avisa em português e não cobre os botões; Usar qualidade total resolve', async ({ page }) => {
  await page.addInitScript(() => {
    const G = WebGL2RenderingContext.prototype
    const criar = G.fenceSync
    const ler = G.getSyncParameter
    const nascidas = new WeakMap<WebGLSync, number>()
    G.fenceSync = function (this: WebGL2RenderingContext, ...a) { const b = criar.apply(this, a); if (b) nascidas.set(b, performance.now()); return b }
    G.getSyncParameter = function (this: WebGL2RenderingContext, b, n) { return performance.now() - (nascidas.get(b) ?? 0) < 1000 ? this.UNSIGNALED : ler.call(this, b, n) }
  })
  await abrir(page)
  await expect(page.locator('[data-3d-simples]')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Low Fidelity')).toBeHidden()
  await foto(page, 'rdx-111-3d-simples')
  await page.locator('[data-plano="tresD"]').getByRole('button', { name: /Ampliar/ }).click()
  await expect(page.locator('[data-3d-simples]')).toBeVisible({ timeout: 60_000 }) // mediu de novo no quadro maior
  await page.getByRole('button', { name: 'Usar qualidade total' }).click()
  await expect(page.locator('[data-3d-simples]')).toHaveCount(0)
  await expect(page.locator('[data-qualidade]')).toHaveText(/Resolução total/)
})

test('RDX-104: sair no meio da carga para os downloads, e reabrir termina de carregar', async ({ page }) => {
  let pedidos = 0
  let atraso = 700
  await page.route('**/frames/**', async (r) => { pedidos++; await new Promise((ok) => setTimeout(ok, atraso)); await r.continue().catch(() => undefined) })
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.goto('/banco-imagens')
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await expect(page.locator('[data-estacao]')).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => pedidos, { timeout: 60_000 }).toBeGreaterThan(16)
  await sair(page)
  const aoSair = pedidos
  expect(aoSair).toBeLessThan(80)
  await page.waitForTimeout(4000) // sem a correcao, sao mais de 60 cortes neste tempo
  expect(pedidos - aoSair, 'cortes pedidos depois de sair').toBeLessThanOrEqual(1)
  atraso = 0
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await temImagem(page)
  await expect(page.locator('[data-qualidade]')).toBeVisible()
  expect(pedidos).toBeGreaterThanOrEqual(80) // os que faltavam vieram
  expect(pedidos).toBeLessThan(80 + 20) // e os que ja tinham chegado nao vieram de novo
})
