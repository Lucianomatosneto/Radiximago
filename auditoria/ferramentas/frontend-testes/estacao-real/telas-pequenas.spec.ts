// RDX-201, RDX-204 e RDX-257: em tela pequena, nada pode ficar fora do alcance.
// Navegador de verdade: o jsdom nao calcula posicoes.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const IMAGENS = Array.from({ length: 24 }, (_, i) => ({
  id: i + 1, orthanc_reference_id: i + 1, curation_id: 100 + i, numero: 100 + i, tipo_radiografia: 'periapical', achado_principal: 'carie',
  descricao_didatica: `Imagem sintética ${i + 1}.`, salvo_em: '2026-11-01T10:00:00Z',
  study_instance_uid: '1.2.3', marcacoes: [], dentes: [36],
}))

for (const [width, height] of [[600, 360], [320, 568], [1278, 808]]) {
  test(`RDX-201: em ${width} x ${height}, todas as opções do menu Enviar ficam ao alcance`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.route('**/saved-images/', (r) => responder(r, { itens: IMAGENS }))
    await page.goto('/minhas-imagens')
    await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
    await page.locator('[data-teste="botao-enviar"]').first().click()
    const menu = page.getByRole('menu', { name: 'Enviar' })
    await expect(menu).toBeVisible()
    const opcoes = menu.getByRole('menuitem')
    expect(await opcoes.count()).toBeGreaterThan(1)
    await expect.poll(async () => {
      const m = (await menu.boundingBox())!
      return [m.x, m.y, width - m.x - m.width, height - m.y - m.height].every((folga) => folga >= 0)
    }, { message: 'o menu cabe na tela' }).toBe(true)
    for (const opcao of await opcoes.all()) {
      await opcao.scrollIntoViewIfNeeded()
      await expect(opcao).toBeInViewport({ ratio: 1 })
    }
    await foto(page, `rdx-201-enviar-${width}x${height}`)
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
  })
}

for (const width of [320, 360, 390, 414, 820]) {
  test(`RDX-204: em ${width} de largura, o nome RADIX IMAGO aparece inteiro no login`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/login')
    const nome = page.locator('h1 .titulo-login-animado')
    await expect(nome).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    // o texto, e nao a caixa: a palavra passava da caixa e da tela
    const direita = await nome.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      return Math.max(...[...r.getClientRects()].map((c) => c.right))
    })
    expect(direita).toBeLessThanOrEqual(width - 8)
    await foto(page, `rdx-204-login-${width}`)
  })
}

for (const width of [390, 320]) {
  test(`RDX-257: em ${width} de largura, a Triagem cabe na tela`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 24, por_tipo: { periapical: 24 } }))
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
    await page.getByRole('button', { name: 'Selecionar todas' }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const fora = await page.getByRole('main').locator('button, select, h1, p').evaluateAll((els) => els
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 0.5 })
      .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40)))
    expect(fora).toEqual([])
    await foto(page, `rdx-257-triagem-${width}`)
  })
}

const COM_TUDO = IMAGENS.map((x) => ({ ...x, total_segmentacoes: 128, marcacoes: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, tipo: 'circulo', x: 0.5, y: 0.5, raio: 0.1 })) }))
const GRADES: Array<[string, string, string, object]> = [
  ['Minhas imagens', '**/saved-images/', '/minhas-imagens', { itens: COM_TUDO }],
  ['Compartilhadas comigo', '**/shares/recebidas', '/compartilhadas-comigo', { itens: COM_TUDO.map((x) => ({
    ...x, remetente_nome: 'Pessoa Teste', mensagem: null, compartilhado_em: '2026-11-01T10:00:00Z', novo: false, quantidade_anotacoes: 3 })) }],
]
for (const [tela, rota, endereco, corpo] of GRADES) {
  for (const width of [1278, 800, 500]) {
    test(`RDX-270: ${tela}, ${width} de largura: os botões de uma miniatura não invadem a vizinha`, async ({ page }) => {
      await page.setViewportSize({ width, height: 808 })
      await page.route(rota, (r) => responder(r, corpo))
      await page.goto(endereco)
      const cartao = page.locator('[data-cartao-imagem]').first()
      await expect(cartao).toBeVisible()
      await cartao.getByRole('button', { name: /^12$/ }).click() // mostra as marcacoes, e com elas o holofote
      await expect(cartao.getByRole('button', { name: /holofote/i })).toBeVisible()
      const fora = await cartao.evaluate((el) => {
        const c = el.getBoundingClientRect()
        return [...el.querySelectorAll('button')].filter((b) => {
          const r = b.getBoundingClientRect()
          return r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5
        }).map((b) => b.getAttribute('aria-label') ?? b.textContent)
      })
      await foto(page, `rdx-270-${endereco.slice(1)}-${width}`)
      expect(fora).toEqual([])
      // nenhuma miniatura fica atras do menu nem sai da tela
      const escondidos = await page.locator('[data-cartao-imagem]').evaluateAll((els) => {
        const area = document.querySelector('main')!.getBoundingClientRect()
        return els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < area.left || r.right > area.right }).length
      })
      expect(escondidos).toBe(0)
    })
  }
}

for (const width of [360, 390, 640, 700]) {
  test(`RDX-270: em ${width} de largura, o nome Rádix Imago aparece inteiro no topo`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.route('**/saved-images/', (r) => responder(r, { itens: IMAGENS }))
    await page.goto('/minhas-imagens')
    const nome = page.locator('.barra-topo').getByText('Rádix Imago', { exact: true })
    await expect(nome).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await foto(page, `rdx-270-topo-${width}`)
    const sobra = await nome.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      const barra = el.closest('.barra-topo')!
      const vizinho = barra.lastElementChild!.getBoundingClientRect()
      const texto = r.getBoundingClientRect()
      const caixa = barra.getBoundingClientRect()
      return { cortado: el.scrollWidth - el.clientWidth, ateOsBotoes: vizinho.left - texto.right, naAltura: texto.top >= caixa.top && texto.bottom <= caixa.bottom, pagina: document.documentElement.scrollWidth }
    })
    expect(sobra.cortado).toBeLessThanOrEqual(0)
    expect(sobra.ateOsBotoes).toBeGreaterThanOrEqual(0)
    expect(sobra.naAltura).toBe(true)
    expect(sobra.pagina).toBeLessThanOrEqual(width)
  })
}

test('RDX-270: em 320 de largura o nome não cabe; fica só o símbolo, sem encostar nos botões', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: IMAGENS }))
  await page.goto('/minhas-imagens')
  const marca = page.locator('.barra-topo').getByRole('link', { name: /Rádix Imago/ })
  await expect(marca.locator('img')).toBeVisible()
  await expect(page.locator('.barra-topo').getByText('Rádix Imago', { exact: true })).toBeHidden()
  const [simbolo, botao] = [(await marca.locator('img').boundingBox())!, (await page.locator('.barra-topo button').first().boundingBox())!]
  expect(botao.x).toBeGreaterThanOrEqual(simbolo.x + simbolo.width)
  await foto(page, 'rdx-270-topo-320')
})

const PESQUISA: (typeof GRADES)[number] = ['Pesquisa', '', '/pesquisa', { total: 24, itens: COM_TUDO, resultados: COM_TUDO }]
for (const [tela, rota, endereco, corpo] of [...GRADES, PESQUISA]) {
  for (const [width, height, colunas] of [[1278, 808, 5], [1278, 1100, 5], [1920, 1080, 5], [800, 808, 3]]) {
    test(`RDX-270: ${tela}, ${width} x ${height}: ${colunas} miniaturas por linha, nenhuma atrás do menu`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.route(tela === 'Pesquisa' ? /\/search\/?(\?.*)?$/ : rota, (r) => responder(r, corpo))
      await page.goto(endereco)
      if (tela === 'Pesquisa') await page.getByRole('button', { name: /Pesquisar$/ }).click()
      const cartoes = page.locator('[data-cartao-imagem]')
      await expect(cartoes).toHaveCount(24)
      const medir = () => cartoes.evaluateAll((els) => {
        const area = document.querySelector('main')!.getBoundingClientRect()
        const r = els.map((e) => e.getBoundingClientRect())
        return { colunas: r.filter((c) => Math.abs(c.top - r[0].top) < 1).length, fora: r.filter((c) => c.left < area.left || c.right > area.right).length }
      })
      await expect.poll(medir).toEqual({ colunas, fora: 0 })
    })
  }
}

for (const [width, height] of [[320, 568], [390, 844], [740, 360], [844, 390]]) {
  test(`RDX-264: Triagem em ${width} x ${height}, com imagens selecionadas: a barra presa deixa mais da metade da tela, e mover pede "Aplicar"`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const enviados: unknown[] = []
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 24, por_tipo: { periapical: 24 } }))
    await page.route('**/curation/triagem', (r) => { if (r.request().method() === 'POST') enviados.push(r.request().postDataJSON()); return responder(r, { alteradas: 24 }) })
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
    await page.getByRole('button', { name: 'Selecionar todas' }).click()
    await expect(page.getByRole('button', { name: /Limpar/ }), 'o botão usado some, e o foco vai para o próximo').toBeFocused()
    await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }))
    const barra = page.locator('[data-barra-grade]')
    await expect.poll(async () => { const b = (await barra.boundingBox())!; return height - b.y - b.height }).toBeGreaterThanOrEqual(height / 2)
    await expect(barra.getByText('Mover para:')).toBeInViewport({ ratio: 1 })
    await foto(page, `rdx-264-triagem-${width}`)
    const lista = barra.getByRole('group').getByRole('combobox')
    expect(await lista.locator('option').allTextContents()).toEqual(['Escolha…', 'Interproximal', 'Oclusal', 'Panorâmica', 'Tomografia'])
    const aplicar = barra.getByRole('button', { name: 'Aplicar' })
    await expect(aplicar).toBeDisabled()
    await lista.selectOption({ label: 'Oclusal' })
    expect(enviados, 'escolher na lista ainda não muda nada').toEqual([])
    for (const e of [lista, aplicar, barra.getByRole('button', { name: /Limpar/ })]) await expect(e).toBeInViewport({ ratio: 1 })
    await aplicar.click()
    await expect(page.getByRole('status').filter({ hasText: 'Oclusal' })).toBeVisible()
    expect(enviados).toEqual([{ orthanc_reference_ids: IMAGENS.map((i) => i.orthanc_reference_id), tipo: 'oclusal' }])
  })
}

for (const idioma of ['pt', 'en', 'es', 'fr']) {
  test(`RDX-289: Triagem em 320 de largura (${idioma}): a lista mostra a modalidade mais comprida inteira`, async ({ page, context }) => {
    await context.addCookies([{ name: 'idioma', value: idioma, url: 'http://127.0.0.1:3790' }])
    await page.setViewportSize({ width: 320, height: 568 })
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 24, por_tipo: { periapical: 24 } }))
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
    expect(await page.evaluate(() => document.documentElement.lang)).toMatch(new RegExp(`^${idioma}`))
    await page.getByRole('main').getByRole('listitem').first().getByRole('button').first().click()
    const lista = page.locator('[data-barra-grade]').getByRole('group').getByRole('combobox')
    const falta = await lista.evaluate((el: HTMLSelectElement) => {
      const caixa = el.getBoundingClientRect().width
      const livre = el.cloneNode(true) as HTMLSelectElement // a largura que a lista pede quando nada a aperta
      livre.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none'
      document.body.append(livre)
      const pedida = livre.getBoundingClientRect().width
      livre.remove()
      return pedida - caixa
    })
    await foto(page, `rdx-289-triagem-320-${idioma}`)
    expect(falta).toBeLessThanOrEqual(1)
    await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }))
    const barra = page.locator('[data-barra-grade]')
    await expect.poll(async () => { const b = (await barra.boundingBox())!; return 568 - b.y - b.height }, { message: 'metade da tela para as imagens' }).toBeGreaterThanOrEqual(284)
  })
}

test('RDX-289: Triagem, foco do teclado: com erro volta ao botão usado; quem já seguiu trabalhando não é puxado', async ({ page }) => {
  let soltar = () => {}
  let falhar = true
  await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 24, por_tipo: { periapical: 24 } }))
  await page.route('**/curation/triagem', async (r) => {
    if (falhar) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"Falha de ensaio."}' })
    await new Promise<void>((ok) => { soltar = ok })
    return responder(r, { alteradas: 24 })
  })
  await page.goto('/curadoria/triagem?tipo=periapical')
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
  await page.getByRole('button', { name: 'Imagem 1', exact: true }).press('Enter') // so ela sai da lista; a 4 continua
  const oclusal = page.locator('[data-barra-grade]').getByRole('button', { name: 'Oclusal' })
  await oclusal.press('Enter')
  await expect(page.getByRole('alert').filter({ hasText: 'Falha de ensaio.' })).toBeVisible()
  await expect(oclusal).toBeFocused()
  falhar = false
  await oclusal.press('Enter')
  const quarta = page.getByRole('main').getByRole('listitem').nth(3).getByRole('button').first()
  await quarta.focus()
  soltar()
  await expect(page.getByRole('status').filter({ hasText: 'Oclusal' })).toBeVisible()
  await expect(quarta).toBeFocused()
})

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1278, 808]]) {
  test(`RDX-291: Triagem em ${width} x ${height}, com a página rolada: o aviso e o erro aparecem, e a pessoa continua no mesmo lugar`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    let falhar = true
    const muitas = Array.from({ length: 60 }, (_, i) => ({ ...IMAGENS[0], orthanc_reference_id: i + 1 }))
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: falhar ? muitas : muitas.filter((x) => x.orthanc_reference_id !== 40), total_pendentes: 60, por_tipo: { periapical: 60 } }))
    await page.route('**/curation/triagem', (r) => (falhar ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"Falha de ensaio."}' }) : responder(r, { alteradas: 1 })))
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(60)
    const barra = page.locator('[data-barra-grade]')
    const vizinha = page.getByRole('button', { name: 'Imagem 39', exact: true })
    await page.getByRole('button', { name: 'Imagem 40', exact: true }).evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }))
    await page.getByRole('button', { name: 'Imagem 40', exact: true }).click()
    const onde = async () => (await vizinha.boundingBox())!.y
    for (const linha of [page.getByRole('alert').filter({ hasText: 'Falha de ensaio.' }), page.getByRole('status').filter({ hasText: 'Oclusal' })]) {
      const antes = await onde()
      const lista = barra.getByRole('group').getByRole('combobox')
      if (await lista.isVisible()) {
        await lista.selectOption({ label: 'Oclusal' })
        await barra.getByRole('button', { name: 'Aplicar' }).click()
      } else await barra.getByRole('button', { name: 'Oclusal' }).click()
      await expect(linha).toBeInViewport({ ratio: 1 })
      await page.waitForTimeout(400)
      expect(Math.abs((await onde()) - antes), 'a página não saltou').toBeLessThan(120)
      falhar = false
    }
    await foto(page, `rdx-291-triagem-${width}`)
    await page.getByRole('button', { name: 'Imagem 41', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Oclusal' })).toHaveCount(0)
  })
}

for (const idioma of ['pt', 'en', 'es', 'fr']) {
  test(`RDX-291: Triagem em 390 de largura (${idioma}): o nome do grupo aparece inteiro`, async ({ page, context }) => {
    await context.addCookies([{ name: 'idioma', value: idioma, url: 'http://127.0.0.1:3790' }])
    await page.setViewportSize({ width: 390, height: 740 })
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 124, por_tipo: { intraoral: 124 } }))
    await page.goto('/curadoria/triagem')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
    const falta = await page.locator('[data-barra-grade] select').first().evaluate((el: HTMLSelectElement) => {
      const livre = el.cloneNode(true) as HTMLSelectElement
      livre.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none'
      document.body.append(livre)
      const pedida = livre.getBoundingClientRect().width
      livre.remove()
      return pedida - el.getBoundingClientRect().width
    })
    expect(falta).toBeLessThanOrEqual(1)
  })
}

for (const [width, height] of [[844, 390], [390, 844], [1278, 808]]) {
  test(`RDX-292: Triagem em ${width} x ${height}, só com teclado: depois do aviso, o Tab continua na imagem vizinha, fora da barra`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    let movida = false
    const muitas = Array.from({ length: 60 }, (_, i) => ({ ...IMAGENS[0], orthanc_reference_id: i + 1 }))
    await page.route('**/curation/pending?*', (r) => (r.request().url().includes('skip=0') ? responder(r, { itens: movida ? muitas.filter((x) => x.orthanc_reference_id !== 40) : muitas, total_pendentes: 90, por_tipo: { periapical: 90 } }) : r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"Falha de ensaio."}' })))
    await page.route('**/curation/triagem', (r) => { movida = true; return responder(r, { alteradas: 1 }) })
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(60)
    const barra = page.locator('.barra-presa')
    const imagem = (n: number) => page.getByRole('button', { name: `Imagem ${n}`, exact: true })
    const livreDaBarra = async (n: number) => {
      const [i, b] = [(await imagem(n).boundingBox())!, (await barra.boundingBox())!]
      return i.y - b.y - b.height
    }
    await imagem(40).press('Space')
    const lista = barra.getByRole('group').getByRole('combobox')
    if (await lista.isVisible()) {
      await lista.selectOption({ label: 'Oclusal' })
      await barra.getByRole('button', { name: 'Aplicar' }).press('Enter')
    } else await barra.getByRole('button', { name: 'Oclusal' }).press('Enter')
    const aviso = page.getByRole('status').filter({ hasText: 'Oclusal' })
    await expect(aviso).toBeFocused()
    await expect(imagem(40)).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(imagem(41)).toBeFocused()
    await expect.poll(() => livreDaBarra(41)).toBeGreaterThanOrEqual(0)
    for (let n = 0; n < 12; n++) await page.keyboard.press('Shift+Tab') // seis imagens para tras: cada uma tem dois botoes
    await expect(imagem(34)).toBeFocused()
    await expect.poll(() => livreDaBarra(34)).toBeGreaterThanOrEqual(0)
    await page.getByRole('button', { name: /Carregar mais/ }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Falha de ensaio.' })).toBeInViewport({ ratio: 1 })
    await expect(aviso).toHaveCount(0)
  })
}

// RDX-316, teste do Luciano na v224: ao voltar a um grupo ja visto, as miniaturas eram pedidas outra vez
test('RDX-316: Triagem, voltar a um grupo já visto mostra as miniaturas na hora, sem novo pedido', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  const pedidas: string[] = []
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.route('**/curation/pending?*', (r) => {
    const oclusal = r.request().url().includes('oclusal')
    return responder(r, { itens: IMAGENS.slice(0, 12).map((x) => ({ ...x, orthanc_reference_id: x.orthanc_reference_id + (oclusal ? 500 : 0) })), total_pendentes: 12, por_tipo: { periapical: 12, oclusal: 12 } })
  })
  await page.route('**/curation/*/preview?*', async (r) => { pedidas.push(r.request().url()); await new Promise((ok) => setTimeout(ok, 700)); await responder(r, PNG).catch(() => undefined) })
  await page.goto('/curadoria/triagem?tipo=periapical')
  const imagens = page.getByRole('main').getByRole('listitem').getByRole('img')
  const mostrar = page.getByRole('main').getByRole('combobox').first()
  const ateAparecerem = async (tipo: string) => {
    const t = Date.now()
    await mostrar.selectOption(tipo)
    await expect(imagens).toHaveCount(12, { timeout: 30_000 })
    return Date.now() - t
  }
  await expect(imagens).toHaveCount(12, { timeout: 60_000 })
  const primeira = await ateAparecerem('oclusal')
  const volta = await ateAparecerem('periapical')
  console.log(`RDX-316: grupo novo ${primeira} ms, grupo ja visto ${volta} ms, ${pedidas.length} pedidos`)
  expect(pedidas).toHaveLength(24)
  expect(new Set(pedidas).size).toBe(24)
})
