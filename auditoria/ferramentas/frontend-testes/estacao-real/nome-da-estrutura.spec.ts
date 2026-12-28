// RDX-086: nome livre para a estrutura, nos quadros da Estacao, com o motor real.
// O que se pinta depois da troca tem de nascer com o nome novo, em outro plano.
import { expect, test } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CORTE_DA_ESFERA, LADO, type Guardada, type P2d } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })

const VAZIA = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
const ESTRUTURA = { curation_id: 101, dente: null, cor: '#e69f00', plano: 'axial', corte: 3, mascara: VAZIA, pixels: 10, largura: LADO, altura: LADO, atualizado_em: '2026-12-27T00:00:00Z' }

test('criar com nome livre, trocar o nome e continuar pintando em outro plano', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  await page.route('**/segmentacoes-pessoais/ficha/101/estrutura-nome', (r) => {
    if (r.request().method() === 'OPTIONS') return responder(r, {})
    const { nome, novo_nome: novo } = r.request().postDataJSON() as { nome: string; novo_nome: string }
    const linhas = guardadas.filter((s) => s.nome === nome)
    linhas.forEach((s) => { s.nome = novo })
    return responder(r, { nome: novo, cortes: linhas.length })
  })
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  for (const p of ['axial', 'sagital'] as const) await irParaCorte(page, p, CORTE_DA_ESFERA)
  const pintar = async (p: P2d) => {
    await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
    const e = (await medir(page, p, 'esfera'))!
    const q = (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!
    await page.mouse.move(q.x + e.x, q.y + e.y)
    await page.mouse.down()
    await page.mouse.up()
  }
  await page.getByRole('textbox', { name: 'Nome (opcional)' }).fill('Teste 194')
  await page.getByRole('button', { name: '+ Criar "Teste 194"' }).click()
  await pintar('axial')
  await expect.poll(() => guardadas.map((s) => s.nome)).toEqual(['Teste 194'])
  await page.getByRole('button', { name: 'Trocar o nome de Teste 194' }).click()
  const campo = page.getByRole('textbox', { name: 'Novo nome de Teste 194' })
  await campo.fill('Raiz mesial')
  // ja saiu branco no branco
  expect(await campo.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgb(255, 255, 255)')
  await foto(page, 'rdx-086-trocando')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Pintando: Raiz mesial').first()).toBeVisible()
  // depois da troca o exame e relido, e ninguem pinta ate a lista chegar: em maquina lenta o 1o clique cai nesse intervalo
  await expect(async () => {
    await pintar('sagital')
    await expect.poll(() => guardadas.map((s) => `${s.plano} ${s.nome}`), { timeout: 5_000 }).toEqual(['axial Raiz mesial', 'sagital Raiz mesial'])
  }).toPass({ timeout: 60_000 })
  await foto(page, 'rdx-086-depois')
})

test('RDX-170: na lista, o nome aparece inteiro ao lado dos botões', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  const nomes = ['Dente 45', 'Canal mandibular direito', 'Raiz mesiovestibular do primeiro molar superior esquerdo']
  for (const nome of nomes) guardadas.push({ ...ESTRUTURA, id: guardadas.length + 1, nome } as Guardada)
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  // em tela cheia, a janela nao aceita mudar de tamanho
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  for (const [width, height] of [[1278, 987], [1278, 808], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    for (const nome of nomes) {
      const linha = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Pintar ${nome}` }) })
      const texto = linha.getByText(nome, { exact: true })
      await texto.scrollIntoViewIfNeeded()
      const sobra = await texto.evaluate((e) => {
        const li = e.closest('li')!.getBoundingClientRect()
        const fora = Array.from(e.closest('li')!.querySelectorAll('button')).filter((b) => b.getBoundingClientRect().right > li.right).length
        return { corte: e.scrollWidth - e.clientWidth, linhas: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), fora }
      })
      expect(sobra.corte, `${nome} em ${width} x ${height}`).toBeLessThanOrEqual(0)
      expect(sobra.fora, `${nome}: botões dentro da linha`).toBe(0)
      if (nome === 'Dente 45') expect(sobra.linhas).toBe(1)
    }
  }
  // RDX-171: com textos mais compridos (outros idiomas), a lixeira desce com o 3D, e nao sozinha
  const juntos = await page.getByRole('button', { name: 'Pintar Dente 45' }).evaluate((pintar) => {
    const li = pintar.closest('li')!
    const [tres, lixeira] = [Array.from(li.querySelectorAll('button')).find((b) => b.textContent!.trim() === '3D')!, Array.from(li.querySelectorAll('button')).find((b) => b.textContent!.includes('🗑'))!]
    const meio = (b: Element) => { const r = b.getBoundingClientRect(); return (r.top + r.bottom) / 2 }
    const texto = pintar.textContent
    const sozinha = ['Pintar', 'Continuar', 'Continuar aqui', 'Continuer sur cette coupe'].filter((t) => { pintar.textContent = t; return Math.abs(meio(tres) - meio(lixeira)) > 8 })
    pintar.textContent = texto
    return sozinha
  })
  expect(juntos).toEqual([])
  // RDX-171: a lista do corte aberto tambem, com os botoes dentro da linha
  await irParaCorte(page, 'axial', ESTRUTURA.corte + 1)
  await page.setViewportSize({ width: 1278, height: 808 })
  for (const nome of nomes) {
    const botao = page.getByTitle('Pintar esta estrutura').filter({ hasText: nome })
    await botao.scrollIntoViewIfNeeded()
    const r = await botao.evaluate((e) => {
      const li = e.closest('li')!
      const fora = Array.from(li.querySelectorAll('button')).filter((b) => b.getBoundingClientRect().right > li.getBoundingClientRect().right).length
      return { corte: e.scrollWidth - e.clientWidth, fora }
    })
    expect(r, nome).toEqual({ corte: 0, fora: 0 })
  }
  await foto(page, 'rdx-171-lista-do-corte')
  await page.setViewportSize({ width: 1278, height: 808 })
  await page.getByText('Dente 45', { exact: true }).scrollIntoViewIfNeeded()
  await foto(page, 'rdx-170-lista')
})
