// RDX-163: os textos e botoes da Curadoria nos dois temas, com a ficha aberta e tudo o que so
// aparece com o mouse. A barra de girar fica sobre a radiografia: e medida sobre a imagem mais
// branca possivel, que e o pior caso dela.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { foto } from './apoio'
import { ilegiveis, ilegiveisNaFoto } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1400, height: 900 } })

const RESPONDIDA = {
  id: 90, motivo: 'Dúvida no tipo do exame.', primeiro_parecer: null, criado_em: '2026-11-10T10:00:00Z',
  curation: { id: 800, achado_principal: 'carie', tipo_radiografia: 'interproximal' }, orthanc_reference: { id: 1800, orthanc_id: 'sintetico-1800' },
}
const FICHA = {
  id: 501, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [],
  achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null,
  anonimizacao_validada: false, texto_na_imagem: 'sem_texto', giro_graus: 90,
}
async function abrirCuradoria(page: Page, tema: 'light' | 'dark', status = 'em_analise') {
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [301, 302].map((n) => ({ orthanc_reference_id: n, orthanc_id: `sintetico-${n}`, resource_type: 'instance', dicomweb_url: null })), total_pendentes: 2, aguardando_recorte: 1 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [RESPONDIDA] }))
  await page.route('**/curation/*/reviews', (r) => responder(r, { itens: [{ id: 90, solicitante_id: 7, criado_em: '2026-11-10T10:00:00Z', motivo: 'Dúvida no tipo do exame.', observacoes: null, concordancia: 'concorda', parecer_revisor: 'Concordo com a lesão.', decisao_final: null }] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA, status }))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.1' }))
  await page.goto('/curadoria')
  await expect(page.getByRole('group', { name: 'Girar a imagem' })).toBeVisible({ timeout: 60_000 })
}

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: avisos, palavras da voz e barra de girar da Curadoria com texto legível`, async ({ page }) => {
    await abrirCuradoria(page, tema)
    expect(await page.evaluate(() => document.documentElement.classList.contains('light'))).toBe(tema === 'light')
    await foto(page, `rdx-163-curadoria-${tema}`)
    for (const [nome, lugar] of [
      ['faixa "Ir para anonimização"', page.getByRole('note').filter({ hasText: 'Ir para anonimização' })],
      ['palavra da voz', page.getByText('ok / anonimizada').first()],
      ['Macros', page.getByRole('button', { name: /Macros/ })],
    ] as const) {
      await lugar.evaluate((e) => { document.querySelector('[data-ensaio]')?.removeAttribute('data-ensaio'); e.setAttribute('data-ensaio', '') })
      expect.soft(await ilegiveis(page, '[data-ensaio]'), nome).toEqual([])
    }

    const barra = page.getByRole('group', { name: 'Girar a imagem' })
    const BARRA = '.tela-estacao:has(> [role="group"])'
    // sobre branco puro: a radiografia mais clara que pode haver
    await barra.evaluate((e) => { for (let p = e.parentElement!.parentElement; p; p = p.parentElement) p.style.setProperty('background', '#fff', 'important') })
    const conferir = async (momento: string) => {
      expect.soft(await ilegiveis(page, BARRA), momento).toEqual([])
      // repete ate 20 s, como no login: no GitHub, a foto "sem as letras" as vezes ainda sai com elas. Defeito de verdade continua la
      await expect.configure({ soft: true }).poll(() => ilegiveisNaFoto(page, BARRA), { message: `${momento}, na foto`, timeout: 20_000 }).toEqual([])
    }
    await page.mouse.move(5, 5)
    await conferir('parada')
    for (const botao of await barra.getByRole('button').all()) {
      await botao.hover()
      await page.waitForTimeout(300) // a cor muda aos poucos
      await conferir(`mouse em ${await botao.getAttribute('aria-label')}`)
    }
    await page.route('**/curation/imagem/*/girar', (r) => responder(r, { giro_graus: 180, mensagem: 'ok' }))
    await barra.getByRole('button').nth(2).click()
    await expect(barra.getByLabel('Posição salva')).toBeVisible()
    await conferir('visto de gravado')
    await page.unroute('**/curation/imagem/*/girar')
    await page.route('**/curation/imagem/*/girar', (r) => r.abort())
    await barra.getByRole('button').nth(2).click()
    const erro = page.locator(BARRA).getByRole('alert')
    await expect(erro).toBeVisible()
    await conferir('aviso de erro')
    // o contorno claro do tema claro borrava as letras claras
    expect(await erro.evaluate((e) => getComputedStyle(e).textShadow)).toBe('none')
  })
}

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: o pedido e o parecer da segunda opinião legíveis`, async ({ page }) => {
    await abrirCuradoria(page, tema, 'segunda_opiniao')
    await page.getByRole('button', { name: 'Aguardando sua decisão (1)' }).click()
    const [pedido, parecer] = [page.getByText('usuário #7'), page.getByText('Concordo com a lesão.')]
    await expect(pedido).toBeVisible()
    await expect(parecer).toBeVisible()
    await foto(page, `rdx-163-segunda-opiniao-${tema}`)
    await pedido.evaluate((e) => e.closest('dl')!.parentElement!.setAttribute('data-pedido', ''))
    await parecer.evaluate((e) => e.parentElement!.setAttribute('data-parecer', ''))
    expect.soft(await ilegiveis(page, '[data-pedido]'), 'pedido').toEqual([])
    expect.soft(await ilegiveis(page, '[data-parecer]'), 'parecer').toEqual([])
  })
}

async function abrirSegundaOpiniao(page: Page, tema: 'light' | 'dark', anotacoes: object[] = [], estudo = '1.1') {
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.route('**/auth/me', (r) => responder(r, { id: 3, nome: 'Curadora Teste', email: 'curadora@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  const PEDIDO = { id: 31, motivo: 'Dúvida no tipo.', primeiro_parecer: null, criado_em: '2026-11-10T10:00:00Z', solicitante: { id: 7, nome: 'Curador Um' }, curation: { id: 501, achado_principal: null, tipo_radiografia: 'panoramica' }, orthanc_reference: { id: 301, orthanc_id: 'sintetico-301' } }
  await page.route('**/curation/reviews/pending', (r) => responder(r, { itens: [PEDIDO] }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: anotacoes.length ? [PEDIDO] : [] }))
  await page.route('**/curation/reviews/31/detalhe', (r) => responder(r, { ...PEDIDO, curation_id: 501, orthanc_reference_id: 301, status: 'solicitada', status_ficha: 'segunda_opiniao', respondido_em: null, curador_da_ficha: PEDIDO.solicitante, revisor: null, classificacao: null, concordancia: null, parecer_revisor: null, anotacoes, pode_responder: true, pode_incorporar: anotacoes.length > 0 }))
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA, erros_tecnicos: [] }))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${estudo}` }))
  await page.goto('/segunda-opiniao')
}

// RDX-259, teste do Luciano na v218: fora do item aceso, a ficha ficava com 18% da cor e nao dava para ler
for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: os itens da ficha que ainda não são a vez também se leem`, async ({ page }) => {
    await abrirCuradoria(page, tema)
    const aceso = page.locator('[data-etapa][aria-current="step"]').first()
    await expect(aceso).toBeVisible()
    await foto(page, `rdx-259-ficha-${tema}`)
    const apagados = page.locator('[data-etapa]:not([aria-current="step"])')
    expect(await apagados.count()).toBeGreaterThan(5)
    for (const item of await apagados.all()) {
      const nome = await item.getAttribute('data-etapa')
      if (!(await item.isVisible())) continue
      await item.evaluate((e) => { document.querySelector('[data-ensaio]')?.removeAttribute('data-ensaio'); e.setAttribute('data-ensaio', '') })
      expect.soft(await ilegiveis(page, '[data-ensaio]'), nome!).toEqual([])
    }
  })

  test(`tema ${tema}: "O curador não fez marcações" legível na Segunda opinião`, async ({ page }) => {
    await abrirSegundaOpiniao(page, tema)
    const aviso = page.getByText('O curador não fez marcações nesta imagem')
    await expect(aviso).toBeVisible({ timeout: 60_000 })
    await foto(page, `rdx-259-segunda-opiniao-${tema}`)
    await aviso.evaluate((e) => e.setAttribute('data-ensaio', ''))
    expect.soft(await ilegiveis(page, '[data-ensaio]')).toEqual([])
    // os itens do parecer que ainda nao sao a vez tambem ficavam desbotados
    const itens = page.locator('li:has([role="radiogroup"])')
    expect(await itens.count()).toBeGreaterThan(5)
    await itens.first().evaluate((e) => { document.querySelector('[data-ensaio]')!.removeAttribute('data-ensaio'); e.closest('section')!.parentElement!.setAttribute('data-ensaio', '') })
    expect(await ilegiveis(page, '[data-ensaio]')).toEqual([])
  })
}

/** o revisor aponta uma marcacao que falta, na janela de marcar */
async function sugerirMarcacao(page: Page, noMeio?: (janela: Locator) => Promise<void>) {
  await page.route('**/curation/301/preview', (r) => r.fulfill({
    contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': 'http://127.0.0.1:3790', 'access-control-allow-credentials': 'true' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#444"/></svg>',
  }))
  const item = page.locator('li').filter({ has: page.getByRole('radiogroup', { name: 'Marcações na imagem' }) })
  await item.click() // acende
  await item.getByRole('radio', { name: 'Ajustar' }).click()
  await item.getByRole('button', { name: 'Nova marcação' }).click()
  const janela = page.getByRole('dialog')
  const imagem = janela.locator('img')
  await expect(imagem).toBeVisible()
  await noMeio?.(janela)
  const q = (await imagem.boundingBox())!
  await page.mouse.move(q.x + q.width * 0.3, q.y + q.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(q.x + q.width * 0.6, q.y + q.height * 0.6, { steps: 5 })
  await page.mouse.up()
  await janela.getByRole('button', { name: 'Concluir' }).click()
  await expect(janela).toBeHidden()
}

// RDX-266: o botao OHIF ficava por cima do fim da barra de ferramentas da imagem
const TAMANHOS = [[1400, 900], [1024, 700], [390, 844], [320, 568]] as const
const SUGERIDA = [{ id: 1, item: 'marcacoes', tipo_item: 'marcacoes', avaliacao: 'ajustar', nota: 'Falta uma.', situacao: 'pendente', valor_sugerido: [{ id: 's1', tipo: 'oval', x: 0.3, y: 0.3, largura: 0.2, altura: 0.2 }] }]
// com imagem que nao abre (aviso e dois botoes a mais) e com tomografia (barra de cortes a mais)
for (const [caso, estudo] of [['sem imagem', '1.1'], ['tomografia', '1.2.826.0.1.3680043.10.1338.1']]) for (const [width, height] of TAMANHOS) {
  test(`RDX-266: em ${width} x ${height}, ${caso}, nada cobre os botões da imagem na Segunda opinião`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await abrirSegundaOpiniao(page, 'dark', SUGERIDA, estudo)
    const visor = page.getByTestId('visor-nativo-2d')
    const cobertos = async (momento: string) => {
      await (caso === 'tomografia' ? visor.getByRole('slider') : visor.getByRole('button', { name: 'Tentar de novo' })).waitFor({ timeout: 90_000 })
      const controles = visor.locator('xpath=../..').locator('button, input[type="range"]')
      expect(await controles.count()).toBeGreaterThan(8) // recolher, 5 ferramentas, inverter, o OHIF e os do caso
      for (const c of await controles.all()) {
        const nome = (await c.getAttribute('aria-label')) ?? (await c.innerText())
        await c.scrollIntoViewIfNeeded()
        // os quatro cantos e o meio: nada na frente de nenhum pedaco
        expect.soft(await c.evaluate((e) => {
          const r = e.getBoundingClientRect()
          return r.height > 0 && [[0.15, 0.3], [0.85, 0.3], [0.15, 0.7], [0.85, 0.7], [0.5, 0.5]].every(([x, y]) => {
            const f = document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)
            return !!f && (f === e || e.contains(f))
          })
        }), `${momento}: ${nome}`).toBe(true)
      }
      if (caso === 'tomografia') expect((await visor.getByRole('slider').boundingBox())!.height, 'barra de cortes que da para usar').toBeGreaterThan(60)
    }
    await cobertos('para revisar')
    await page.getByRole('button', { name: /(Abrir|Recolher) a fila/ }).click()
    await cobertos('fila trocada')
    await page.getByRole('tab', { name: /Devolvidas para mim/ }).click()
    const legenda = page.getByText('Tracejado rosa: sugestões do revisor (1)')
    await expect(legenda).toBeVisible()
    await cobertos('devolvidas')
    await foto(page, `rdx-266-${caso === 'tomografia' ? 'tomografia' : 'barra'}-${width}x${height}`)
    // a legenda das sugestoes tambem fica fora da barra
    const regua = (await visor.getByRole('button', { name: 'Régua' }).boundingBox())!
    expect((await legenda.boundingBox())!.y).toBeGreaterThan(regua.y + regua.height)
  })
}

for (const tema of ['light', 'dark'] as const) {
  test(`RDX-266: tema ${tema}, a Segunda opinião inteira legível, com a janela de marcar na tela toda`, async ({ page }) => {
    await abrirSegundaOpiniao(page, tema)
    // a serie sintetica nao abre aqui: entra o aviso com "Tentar de novo"
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible({ timeout: 60_000 })
    expect.soft(await ilegiveis(page, 'main')).toEqual([])
    await sugerirMarcacao(page, async (janela) => {
      // as setas nao podem mudar o item por baixo: ele perdia a cor, e a janela encolhia para dentro dele
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press('ArrowDown')
      await page.waitForTimeout(300)
      const fundo = (await janela.locator('xpath=..').boundingBox())!
      expect([fundo.x, fundo.y, fundo.width, fundo.height]).toEqual([0, 0, 1400, 900])
      await foto(page, `rdx-266-janela-${tema}`)
      expect.soft(await ilegiveis(page, '[role="dialog"]'), 'janela').toEqual([])
    })
    expect.soft(await ilegiveis(page, 'main'), 'com sugestao').toEqual([])
    await foto(page, `rdx-266-${tema}`)
  })
}

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`RDX-266: em ${width} x ${height}, o parecer fica ao alcance sem tirar a imagem da vista`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await abrirSegundaOpiniao(page, 'dark')
    const itens = page.locator('li:has([role="radiogroup"])')
    await expect(itens.first()).toBeVisible()
    await page.waitForTimeout(800) // a rolagem e suave
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await itens.first().getByRole('radio', { name: 'Concordo' }).click()
    await page.waitForTimeout(800)
    const posicao = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(800)
    expect(await page.evaluate(() => window.scrollY)).toBe(posicao)
    await expect(page.getByTestId('visor-nativo-2d')).toBeInViewport({ ratio: height > 800 ? 0.9 : 0.4 }) // em 568 nao cabe tudo
    await foto(page, `rdx-266-celular-${width}`)
    await sugerirMarcacao(page)
    await expect(page.getByText('1 marcação sugerida')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('RDX-266: na janela de marcar, o Tab não sai para a tela de trás, e o foco volta ao fechar', async ({ page }) => {
  await abrirSegundaOpiniao(page, 'dark')
  await sugerirMarcacao(page, async (janela) => {
    await expect(janela).toBeFocused()
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(false)
      if (i === 0) await expect(janela.getByRole('button', { name: 'Oval' })).toBeFocused()
    }
  })
  await expect(page.getByRole('button', { name: 'Fazer nova marcação' })).toBeFocused()
})
