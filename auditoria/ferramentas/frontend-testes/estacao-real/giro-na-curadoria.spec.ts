// RDX-323: na Curadoria, depois de gravar um giro, a marcacao continua sobre o mesmo objeto, com
// o motor de verdade. Ela girava duas vezes: na tela, junto com a imagem, e de novo nos numeros.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, CORONAL, foto, INCLINADO } from './apoio'
import { responder } from './simular'

// o oval em volta da esfera do exame sintetico (centro 20, 20 e raio 8, num corte de 60 x 60 mm)
const ESFERA = { id: 'e', tipo: 'oval', x: 12 / 60, y: 12 / 60, largura: 16 / 60, altura: 16 / 60, achado: 'carie' }
const FICHA = {
  id: 501, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [ESFERA],
  achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null,
  anonimizacao_validada: true, texto_na_imagem: 'sem_texto', giro_graus: 0,
}

/** brilho no centro da marcacao e num canto do retangulo dela, e onde ela esta em relacao ao meio da imagem */
const marca = (page: Page) => page.evaluate(() => {
  const visor = document.querySelector('[data-testid="visor-nativo-2d"]')!
  const tela = visor.querySelector('canvas')!
  const oval = visor.querySelector(':scope svg > g path')?.getBoundingClientRect()
  if (!oval || !tela.width) return null
  const r = tela.getBoundingClientRect()
  const [cx, cy] = [oval.left + oval.width / 2, oval.top + oval.height / 2]
  const tom = (x: number, y: number) => tela.getContext('2d')!.getImageData(Math.round((x - r.left) * tela.width / r.width), Math.round((y - r.top) * tela.height / r.height), 1, 1).data[0]
  return { naEsfera: tom(cx, cy) > 90 && tom(oval.left + 1, oval.top + 1) < 40, lado: [Math.sign(cx - (r.left + r.width / 2)), Math.sign(cy - (r.top + r.height / 2))] }
})

/** a Curadoria com uma ficha; `arquivo` diz quanto a imagem do servidor ja foi girada */
async function prepararCuradoria(page: Page) {
  const arquivo = { giros: 0, gravados: 0, soltarResposta: Promise.resolve() }
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [{ orthanc_reference_id: 301, orthanc_id: 'sintetico-301', resource_type: 'instance', dicomweb_url: null }], total_pendentes: 1, aguardando_recorte: 0 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  await page.route('**/curation/501', (r) => responder(r, FICHA))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: CALIBRADO, giro_graus: 0 }))
  await page.route('**/curation/imagem/*/girar', async (r) => {
    arquivo.giros = (arquivo.giros + (r.request().postDataJSON() as { graus: number }).graus / 90) % 4
    arquivo.gravados += 1
    await arquivo.soltarResposta
    return responder(r, { giro_graus: arquivo.giros * 90, mensagem: 'ok' })
  })
  return arquivo
}

test('gravar 90, 180 e 270 graus, e voltar: a marcação continua sobre a esfera', async ({ page }) => {
  const arquivo = await prepararCuradoria(page)
  await page.goto('/curadoria')
  await page.getByTestId('visor-nativo-2d').getByRole('slider').fill('40', { timeout: 90_000 }) // o meio da esfera
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [-1, -1] })

  // o teclado fica com a barra de cortes ate ela perder o foco; R gira para a direita, e Shift+R volta
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  for (const [tecla, lado] of [['r', [1, -1]], ['r', [1, 1]], ['r', [-1, 1]], ['Shift+R', [1, 1]]] as const) {
    const antes = arquivo.gravados
    await page.keyboard.press(tecla)
    await expect.poll(() => arquivo.gravados).toBe(antes + 1)
    await expect(page.getByLabel('Posição salva')).toBeVisible()
    await expect.poll(() => marca(page), { message: `giro ${antes + 1}, com ${tecla}` }).toEqual({ naEsfera: true, lado })
  }
  await foto(page, 'rdx-323-giro-na-curadoria')
})

/** como o servidor: o giro troca o arquivo por outro, com os pontos no lugar novo e outro identificador */
async function girarArquivoDeVerdade(page: Page, arquivo: { giros: number }) {
  await page.route(/\/dicom-web\/.*\/metadata$/, async (r) => {
    const giros = arquivo.giros // o que o servidor tinha quando o pedido chegou
    const cortes = await (await r.fetch()).json()
    for (const c of cortes) c['00080018'].Value = [`${c['00080018'].Value[0]}.9${giros}`]
    await r.fulfill({ json: cortes, contentType: 'application/dicom+json' })
  })
  await page.route(/\.9\d\/frames\/1$/, async (r) => {
    const [, sop, giros] = r.request().url().match(/^(.*)\.9(\d)\/frames\/1$/)!
    const resposta = await r.fetch({ url: `${sop}/frames/1` })
    const corpo = Buffer.from(await resposta.body())
    const inicio = corpo.indexOf('\r\n\r\n') + 4
    const pontos = corpo.subarray(inicio, corpo.lastIndexOf('\r\n--'))
    const n = Math.sqrt(pontos.length / 2)
    expect(Number.isInteger(n)).toBe(true)
    for (let g = 0; g < Number(giros); g += 1) {
      const antes = Buffer.from(pontos)
      for (let l = 0; l < n; l += 1) for (let c = 0; c < n; c += 1) antes.copy(pontos, (l * n + c) * 2, ((n - 1 - c) * n + l) * 2, ((n - 1 - c) * n + l) * 2 + 2)
    }
    await r.fulfill({ response: resposta, body: corpo })
  })
}
const irAoMeio = (page: Page) => page.getByTestId('visor-nativo-2d').getByRole('slider').fill('40', { timeout: 90_000 })

test('RDX-333: girar com a imagem ainda carregando: ela abre girada, com a marcação no lugar', async ({ page }) => {
  const arquivo = await prepararCuradoria(page)
  await girarArquivoDeVerdade(page, arquivo)
  let soltar = () => {}
  const espera = new Promise<void>((r) => { soltar = r })
  let presos = 0
  await page.route(/\/dicom-web\/.*\/frames\/1$/, async (r) => { presos += 1; await espera; await r.fallback() })
  await page.goto('/curadoria')
  await expect.poll(() => presos, { timeout: 90_000 }).toBeGreaterThan(0)
  await page.keyboard.press('r')
  await expect(page.getByLabel('Posição salva')).toBeVisible()
  soltar()
  await irAoMeio(page)
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [1, -1] })
  expect(arquivo.gravados).toBe(1)
  await foto(page, 'rdx-333-girada-durante-a-carga')
})

test('RDX-333: girar com a carga em falha: a imagem é pedida de novo e abre girada', async ({ page }) => {
  const arquivo = await prepararCuradoria(page)
  await girarArquivoDeVerdade(page, arquivo)
  let falhar = true
  await page.route(/\/dicom-web\/.*\/metadata$/, (r) => (falhar ? r.fulfill({ status: 503, body: '' }) : r.fallback()))
  await page.goto('/curadoria')
  await expect(page.getByTestId('visor-nativo-2d').getByRole('button', { name: 'Tentar de novo' })).toBeVisible({ timeout: 90_000 })
  falhar = false
  await page.keyboard.press('r')
  await irAoMeio(page)
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [1, -1] })
})

test('RDX-326: o visor recarrega com o giro já gravado e a resposta a caminho: a marcação fica no lugar', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { areas: WebGL2RenderingContext[] }
    w.areas = []
    const pedir = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      const c = (pedir as (...x: unknown[]) => unknown).apply(this, a)
      if (c instanceof WebGL2RenderingContext && !w.areas.includes(c)) w.areas.push(c)
      return c
    } as typeof pedir
  })
  const arquivo = await prepararCuradoria(page)
  await girarArquivoDeVerdade(page, arquivo)
  let soltar = () => {}
  arquivo.soltarResposta = new Promise<void>((r) => { soltar = r })
  await page.goto('/curadoria')
  await irAoMeio(page)
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [-1, -1] })
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('r')
  await expect.poll(() => arquivo.gravados).toBe(1)
  await page.evaluate(() => (window as unknown as { areas: WebGL2RenderingContext[] }).areas.forEach((c) => c.getExtension('WEBGL_lose_context')?.loseContext()))
  await page.getByTestId('visor-nativo-2d').getByRole('button', { name: 'Tentar de novo' }).click({ timeout: 30_000 })
  // o arquivo lido ja e o girado, e a tela ainda nao sabe: so entao a resposta chega
  await expect.poll(async () => { await irAoMeio(page); return marca(page) }, { timeout: 30_000 }).toEqual({ naEsfera: false, lado: [-1, -1] })
  soltar()
  await expect(page.getByLabel('Posição salva')).toBeVisible()
  await irAoMeio(page)
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [1, -1] })
})

test('RDX-326: com uma forma de desenho ligada, os botões do visor continuam clicáveis', async ({ page }) => {
  await prepararCuradoria(page)
  await page.goto('/curadoria')
  await irAoMeio(page)
  const visor = page.getByTestId('visor-nativo-2d')
  const oval = visor.getByRole('button', { name: 'Oval' })
  await oval.click()
  await visor.getByRole('button', { name: 'Inverter cores' }).click()
  await expect(visor.getByRole('button', { name: 'Inverter cores' })).toHaveAttribute('aria-pressed', 'true')
  await expect(oval).toHaveAttribute('aria-pressed', 'true') // a forma continua ligada, para desenhar
  await oval.click()
  await expect(oval).toHaveAttribute('aria-pressed', 'false')
})

// RDX-353: com pixel que nao e quadrado, a marcacao saia do lugar mesmo sem girar
test('pixel que não é quadrado: a marcação do tamanho da imagem encosta nas bordas dela, e a desenhada fica onde a pessoa desenhou', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await prepararCuradoria(page)
  await page.route('**/curation/501', (r) => (r.request().method() === 'GET' ? responder(r, { ...FICHA, marcacoes: [{ id: 't', tipo: 'retangulo', x: 0, y: 0, largura: 1, altura: 1, achado: 'carie' }] }) : responder(r, {})))
  // o mesmo exame, com as linhas a metade da distancia: 60 mm de largura e 30 de altura
  await page.route(/\/dicom-web\/.*\/metadata$/, async (r) => {
    const cortes = await (await r.fetch()).json()
    for (const c of cortes) c['00280030'].Value = [c['00280030'].Value[0] / 2, c['00280030'].Value[1]]
    await r.fulfill({ json: cortes, contentType: 'application/dicom+json' })
  })
  await page.goto('/curadoria')
  const visor = page.getByTestId('visor-nativo-2d')
  await visor.getByRole('slider').fill('40', { timeout: 90_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  const caixas = () => visor.evaluate((v) => {
    const q = v.querySelector('[data-area-visor]')!.getBoundingClientRect()
    return [...v.querySelectorAll(':scope svg > g > *')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 20).map((r) => ({ x: r.left - q.left, y: r.top - q.top, w: r.width, h: r.height, q: [q.width, q.height] }))
  })
  for (const tecla of ['', 'r', 'r', 'r', 'r']) {
    if (tecla) { await page.keyboard.press(tecla); await expect(page.getByLabel('Posição salva')).toBeVisible() }
    await expect.poll(async () => {
      const r = (await caixas()).sort((a, b) => b.w * b.h - a.w * a.h)[0]
      const [maior, menor] = [Math.max(r.w, r.h), Math.min(r.w, r.h)]
      const dentro = r.x > -4 && r.y > -4 && r.x + r.w < r.q[0] + 4 && r.y + r.h < r.q[1] + 4
      return { dentro, proporcao: Math.round(maior / menor * 10) / 10 }
    }).toEqual({ dentro: true, proporcao: 2 })
  }
  // desenhar em volta de um lugar, e a marcacao fica nele
  const q = (await visor.locator('[data-area-visor]').boundingBox())!
  const [x, y] = [q.x + q.width * 0.3, q.y + q.height / 2 - 30]
  await visor.getByRole('button', { name: 'Retângulo' }).click()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y + 50, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await caixas()).some((r) => [r.x + q.x - x, r.y + q.y - y, r.w - 90, r.h - 50].every((d) => Math.abs(d) < 5))).toBe(true)
  await foto(page, 'rdx-353-pixel')
})

// RDX-342: o motor ajusta a imagem ao quadro como se ela estivesse em pe. Girada 90 graus, a que nao e
// quadrada passava da borda ate reabrir. Aqui, a marcacao do tamanho da imagem diz onde ela esta na tela.
test('imagem que não é quadrada: depois do giro ela cabe inteira, sem reabrir, também ao mudar o tamanho da janela', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await prepararCuradoria(page)
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA, marcacoes: [{ id: 't', tipo: 'retangulo', x: 0, y: 0, largura: 1, altura: 1, achado: 'carie' }] }))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: CORONAL, giro_graus: 0 }))
  await page.goto('/curadoria')
  const visor = page.getByTestId('visor-nativo-2d')
  await expect(visor.locator('canvas')).toBeVisible({ timeout: 90_000 })
  /** quanto da imagem ha em cada sentido, em partes do quadro, e quanto ela passa da borda */
  const lugar = () => visor.evaluate((v) => {
    const q = v.querySelector('[data-area-visor]')!.getBoundingClientRect()
    const r = [...v.querySelectorAll(':scope svg > g *')].map((e) => e.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0]
    if (!r) return null
    const passa = Math.max(q.left - r.left, q.top - r.top, r.right - q.right, r.bottom - q.bottom)
    return { largura: r.width, altura: r.height, passa: Math.round(passa), encosta: Math.max(r.width / q.width, r.height / q.height) > 0.97 }
  })
  await expect.poll(lugar).toMatchObject({ encosta: true })
  const inicio = (await lugar())!
  expect(Math.abs(inicio.largura / inicio.altura - 1)).toBeGreaterThan(0.1) // nao e quadrada: senao o teste nao prova nada
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  for (const tecla of ['r', 'r', 'r', 'r', 'Shift+R']) {
    await page.keyboard.press(tecla)
    await expect(page.getByLabel('Posição salva')).toBeVisible()
    await expect.poll(async () => { const l = (await lugar())!; return { encosta: l.encosta, passa: l.passa <= 3 } }, { message: tecla }).toEqual({ encosta: true, passa: true })
  }
  await foto(page, 'rdx-342-deitada')
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  for (const [width, height] of [[1046, 661], [1366, 900]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => { const l = (await lugar())!; return { encosta: l.encosta, passa: l.passa <= 3 } }, { message: `${width}` }).toEqual({ encosta: true, passa: true })
  }
})

// RDX-355: exame inclinado e ponto que nao e quadrado: a imagem abria maior, ou menor, que o quadro. Ali o motor diz que ela
// esta girada 359,9999 graus, e a conta a tratava como deitada. O coronal ja cabia, e fica para comparar
for (const [nome, estudo] of [['coronal', CORONAL], ['inclinado', INCLINADO], ['inclinado nos dois sentidos', 'DUPLO']] as const) {
  for (const eixo of [0, 1]) {
    test(`exame ${nome}, com ${eixo ? 'colunas' : 'linhas'} à metade da distância: abre inteiro no quadro, e continua inteiro ao girar e ao mudar a janela`, async ({ page }) => {
      await page.setViewportSize({ width: 1278, height: 808 })
      await prepararCuradoria(page)
      await page.route('**/curation/501', (r) => responder(r, { ...FICHA, marcacoes: [{ id: 't', tipo: 'retangulo', x: 0, y: 0, largura: 1, altura: 1, achado: 'carie' }] }))
      await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: estudo.startsWith('1') ? estudo : CALIBRADO, giro_graus: 0 }))
      await page.route(/\/dicom-web\/.*\/metadata$/, async (r) => {
        const cortes = await (await r.fetch()).json()
        for (const c of cortes) {
          c['00280030'].Value[eixo] /= 2
          if (estudo === 'DUPLO') {
            const [a, b] = [0.5, 0.35]
            const gira = ([x, y, z]: number[]) => { const [y1, z1] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; return [x * Math.cos(b) + z1 * Math.sin(b), y1, -x * Math.sin(b) + z1 * Math.cos(b)] }
            c['00200032'].Value = gira(c['00200032'].Value)
            c['00200037'].Value = [...gira(c['00200037'].Value.slice(0, 3)), ...gira(c['00200037'].Value.slice(3))]
          }
        }
        await r.fulfill({ json: cortes, contentType: 'application/dicom+json' })
      })
      await page.goto('/curadoria')
      const visor = page.getByTestId('visor-nativo-2d')
      await expect(visor.locator('canvas')).toBeVisible({ timeout: 90_000 })
      const lugar = () => visor.evaluate((v) => {
        const q = v.querySelector('[data-area-visor]')!.getBoundingClientRect()
        const r = [...v.querySelectorAll(':scope svg > g *')].map((e) => e.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0]
        if (!r) return null
        return { passa: Math.round(Math.max(q.left - r.left, q.top - r.top, r.right - q.right, r.bottom - q.bottom)) > 4, encosta: Math.max(r.width / q.width, r.height / q.height) > 0.97, medida: [r.width, r.height, q.width, q.height].map(Math.round) }
      })
      const inteira = (quando: string) => expect.poll(lugar, { message: quando }).toMatchObject({ passa: false, encosta: true })
      await inteira('ao abrir')
      await visor.locator('canvas').hover()
      await page.mouse.wheel(0, 100)
      await page.mouse.wheel(0, 100)
      await inteira('noutro corte')
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.keyboard.press('r')
      await expect(page.getByLabel('Posição salva')).toBeVisible()
      await inteira('girada')
      await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
      await page.setViewportSize({ width: 1046, height: 661 })
      await inteira('janela menor')
    })
  }
}
