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
async function abrirCuradoria(page: Page, tema: 'light' | 'dark', status = 'em_analise', comFicha = true) {
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [301, 302].map((n) => ({ orthanc_reference_id: n, orthanc_id: `sintetico-${n}`, resource_type: 'instance', dicomweb_url: null })), total_pendentes: 2, aguardando_recorte: 1 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [RESPONDIDA] }))
  await page.route('**/curation/*/reviews', (r) => responder(r, { itens: [{ id: 90, solicitante_id: 7, criado_em: '2026-11-10T10:00:00Z', motivo: 'Dúvida no tipo do exame.', observacoes: null, concordancia: 'concorda', parecer_revisor: 'Concordo com a lesão.', decisao_final: null }] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  if (comFicha) await page.route('**/curation/501', (r) => responder(r, { ...FICHA, status }))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: '1.1' }))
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
      ['palavra da voz', page.getByText('anonimização confirmada').first()],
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
      await page.waitForTimeout(300) // a cor muda aos poucos, tambem quando o visto ou o aviso empurra os botoes debaixo do mouse
      expect.soft(await ilegiveis(page, BARRA), momento).toEqual([])
      // repete ate 20 s, como no login: no GitHub, a foto "sem as letras" as vezes ainda sai com elas. Defeito de verdade continua la
      await expect.configure({ soft: true }).poll(() => ilegiveisNaFoto(page, BARRA), { message: `${momento}, na foto`, timeout: 20_000 }).toEqual([])
    }
    await page.mouse.move(5, 5)
    await conferir('parada')
    for (const botao of await barra.getByRole('button').all()) {
      await botao.hover()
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
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: estudo }))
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

// RDX-279, teste da v220: o primeiro clique num item apagado so o acendia; agora ja vale, com o item crescendo
test('ficha: um clique só escolhe a opção de um item apagado, e o campo clicado em Achados fica pronto para escrever', async ({ page }) => {
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA,
    marcacoes: [{ id: 'm1', tipo: 'retangulo', x: 0.3, y: 0.3, largura: 0.2, altura: 0.2 }], achados: [{ tipo: 'lesao_periapical', dentes: [], regiao: '', marcacoes: ['m1'] }] }))
  await abrirCuradoria(page, 'dark', 'em_analise', false)
  const item = (nome: string) => page.locator(`[data-etapa="${nome}"]`).first()
  const tipo = item('tipo').getByRole('button', { name: 'Interproximal' })
  await expect(item('tipo')).not.toHaveAttribute('aria-current', 'step')
  await tipo.click()
  await expect(tipo).toHaveClass(/bg-brand /)
  await expect(item('tipo')).toHaveAttribute('aria-current', 'step')
  const feminino = item('genero').getByRole('button', { name: 'Feminino' })
  await feminino.dblclick()
  await expect(feminino).toHaveClass(/bg-brand /)
  const campo = item('achados').locator('input:not([type=checkbox]):visible, select:visible').last()
  await campo.click()
  await expect(item('achados')).toHaveAttribute('aria-current', 'step')
  await expect(campo).toBeFocused()
  await foto(page, 'rdx-279-um-clique')
})

// RDX-282: na oclusal, panoramica e tomografia a ficha vira cartoes, e Salvar e Aprovar ficam no ultimo
for (const width of [1278, 1024]) {
  test(`cartões, ${width} de largura: um clique leva a Salvar e Aprovar, e tudo cabe no cartão`, async ({ page }) => {
    await page.route('**/curation/501', (r) => responder(r, { ...FICHA, tipo_radiografia: 'oclusal', salvo_em: '2026-12-01T10:00:00Z' }))
    await abrirCuradoria(page, 'light', 'em_analise', false)
    await page.setViewportSize({ width, height: 808 })
    expect(await ilegiveis(page, '[data-teste="identificacao"]')).toEqual([])
    const ir = page.getByRole('button', { name: 'Ir para Salvar e concluir' })
    await ir.evaluate((e) => e.parentElement!.setAttribute('data-ensaio', ''))
    expect(await ilegiveis(page, '[data-ensaio]')).toEqual([])
    await ir.click()
    const cartao = page.locator('[data-cartao="aprovar"]')
    for (const nome of ['Salvar', /Aprovar/, 'Desistir do rascunho']) await expect(cartao.getByRole('button', { name: nome })).toBeVisible()
    await foto(page, `rdx-282-cartoes-${width}`)
    const fora = await cartao.evaluate((el) => {
      const c = el.getBoundingClientRect()
      return [...el.querySelectorAll('button, span')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > c.right + 0.5 || r.bottom > c.bottom + 0.5 }).map((e) => e.textContent)
    })
    expect(fora).toEqual([])
  })
}

// RDX-285: no celular, a imagem ficava com 100 px de largura ao lado da ficha, e Aprovar saia da tela
for (const [width, height] of [[390, 844], [360, 740]]) {
  test(`periapical em ${width} x ${height}: a imagem em cima, a ficha embaixo, e os botões inteiros`, async ({ page }) => {
    await page.route('**/curation/501', (r) => responder(r, { ...FICHA, salvo_em: '2026-12-01T10:00:00Z' }))
    await abrirCuradoria(page, 'light', 'em_analise', false)
    await page.setViewportSize({ width, height })
    const quadro = (await page.getByTestId('visor-nativo-2d').boundingBox())!
    expect(quadro.width).toBeGreaterThan(width * 0.6)
    expect(quadro.height).toBeGreaterThan(200)
    await foto(page, `rdx-285-curadoria-${width}`)
    // a ficha tem espaco: sobra mais de um terco da tela para os campos, acima dos botoes
    const campos = page.locator('[data-etapa="anonimizacao"]').locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')
    expect((await campos.boundingBox())!.height).toBeGreaterThan(height * 0.35)
    const dente = page.locator('[data-etapa="dentes"]').getByRole('button', { name: '36', exact: true })
    await dente.click()
    await expect(dente).toBeInViewport({ ratio: 1 })
    expect(await page.locator('[data-etapa="qualidade"] button').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), 'texto maior que o botão').toEqual([])
    // os numeros dos dentes nao ficam uns sobre os outros
    const caixas = await page.locator('[data-etapa="dentes"]').getByRole('button', { name: /^[1-4][1-8]$/ }).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: Math.round(r.y), fim: r.right } }).sort((a, b) => a.y - b.y || a.x - b.x))
    expect(caixas.filter((c, i) => i > 0 && caixas[i - 1].y === c.y && caixas[i - 1].fim > c.x + 1)).toEqual([])
    const acoes = page.locator('[data-etapa="aprovar"]')
    for (const nome of ['Salvar', /^✓ Aprovar/, 'Solicitar segunda opinião', 'Desistir do rascunho']) {
      const botao = acoes.getByRole('button', { name: nome })
      await botao.scrollIntoViewIfNeeded()
      await expect(botao).toBeInViewport({ ratio: 0.95 })
      await botao.click({ trial: true })
    }
    await foto(page, `rdx-285-curadoria-fim-${width}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('no celular, a imagem seguinte e a marcação aparecem no alto, e não fora da tela (RDX-285)', async ({ page }) => {
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA, anonimizacao_validada: true, salvo_em: '2026-12-01T10:00:00Z' }))
  await page.route('**/curation/302', (r) => responder(r, { curation_id: 502 }))
  await page.route('**/curation/502', (r) => responder(r, { ...FICHA, id: 502, descricao_didatica: 'A segunda.' }))
  await page.route('**/curation/501/approve', (r) => responder(r, {}))
  await abrirCuradoria(page, 'light', 'em_analise', false)
  await page.setViewportSize({ width: 390, height: 844 })
  const aVista = async () => { const c = (await page.locator('[data-layout]').boundingBox())!; return c.y >= 0 && c.y < 400 }
  const descer = async () => { await page.locator('[data-teste="acao-aprovar"]').scrollIntoViewIfNeeded(); await page.locator('main').evaluate((e) => { e.scrollTop = e.scrollHeight }); await expect.poll(aVista).toBe(false) }
  await descer()
  await page.getByRole('button', { name: /Abrir marcação/ }).first().click()
  await expect.poll(aVista).toBe(true)
  await descer()
  await page.locator('[data-teste="acao-aprovar"]').click()
  await page.getByRole('button', { name: /Aprovar mesmo assim/ }).click()
  await expect(page.getByText('Ficha nº 502 · imagem nº 302')).toBeVisible()
  await expect.poll(aVista).toBe(true)
  await foto(page, 'rdx-285-seguinte')
})

// RDX-286: a ajuda da voz, o aviso do audio e o Tab no celular
for (const [width, height, tema] of [[1400, 900, 'light'], [1400, 900, 'dark'], [390, 844, 'light'], [320, 568, 'light']] as const) {
  test(`"Como falar" em ${width} x ${height}, tema ${tema}: a ajuda e o aviso do áudio cabem na tela e se leem`, async ({ page }) => {
    await abrirCuradoria(page, tema)
    await page.setViewportSize({ width, height })
    await page.getByRole('region', { name: 'Curadoria por voz' }).getByRole('button', { name: 'Como falar', exact: true }).click()
    const aviso = page.getByText(/O áudio é transcrito no próprio Rádix Imago e não é guardado/)
    await expect(aviso).toBeInViewport({ ratio: 1 })
    const caixa = aviso.locator('xpath=ancestor::div[starts-with(@id,"ajuda-voz")]')
    const c = (await caixa.boundingBox())!
    expect([c.x >= 0, c.x + c.width <= width, c.y + c.height <= height], JSON.stringify(c)).toEqual([true, true, true])
    expect(await caixa.evaluate((e) => e.scrollWidth - e.clientWidth), 'texto cortado do lado').toBeLessThanOrEqual(0)
    await caixa.evaluate((e) => e.setAttribute('data-ensaio', ''))
    expect(await ilegiveis(page, '[data-ensaio]')).toEqual([])
    await foto(page, `rdx-286-ajuda-${width}-${tema}`)
    await page.keyboard.press('Escape')
    await expect(aviso).toBeHidden()
  })
}

for (const lentidao of [1, 6]) test(`no celular, cada Tab leva ao item seguinte, desde o primeiro, com o processador ${lentidao}x mais lento (RDX-286)`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await abrirCuradoria(page, 'light')
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: lentidao })
  await page.waitForTimeout(3000)  // so falhava com a tela parada, como a pessoa a encontra
  for (const item of ['tipo', 'idade', 'genero']) {
    await page.keyboard.press('Tab')
    await expect(page.locator(`[data-etapa="${item}"]`).first(), item).toBeInViewport({ ratio: 0.9 })
  }
  await foto(page, 'rdx-286-tab-celular')
})

test('no celular, a tecla M também mostra a marcação no alto (RDX-286)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/curation/501', (r) => responder(r, { ...FICHA, anonimizacao_validada: true }))
  await abrirCuradoria(page, 'light', 'em_analise', false)
  await page.waitForTimeout(1000)
  await page.keyboard.press('m')
  await page.waitForTimeout(1200) // a rolagem suave da ficha termina
  expect(await page.locator('main').evaluate((e) => e.scrollTop)).toBeLessThan(5)
})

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

// RDX-266: um botao ficava por cima do fim da barra de ferramentas da imagem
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
      expect(await controles.count()).toBeGreaterThan(7) // recolher, 5 ferramentas, inverter e os do caso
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

// RDX-315: em 768 a palavra da voz da anonimizacao saia pela borda do cartao
test('a palavra da voz cabe no cartão do item, do celular ao computador', async ({ page }) => {
  await abrirCuradoria(page, 'light')
  const palavra = page.getByText('anonimização confirmada').first()
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1024, 768], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await expect(palavra).toBeVisible()
    const sobra = () => palavra.evaluate((e) => {
      const r = e.getBoundingClientRect()
      const c = e.closest('[data-etapa]')!.getBoundingClientRect()
      return [r.left >= c.left, r.right <= c.right, r.bottom <= c.bottom, r.right <= innerWidth]
    })
    await expect.poll(sobra, { message: `${width} x ${height}` }).toEqual([true, true, true, true])
    if (width === 768) await foto(page, 'rdx-315-palavra-768')
  }
})
