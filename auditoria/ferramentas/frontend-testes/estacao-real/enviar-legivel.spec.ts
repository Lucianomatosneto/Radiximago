// RDX-265: o envio para outra pessoa e a prancha por e-mail, lidos nos dois temas e inteiros na tela.
// Navegador de verdade: o jsdom nao calcula cores nem posicoes.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { ilegiveis } from './legivel'
import { responder } from './simular'

const IMAGEM = {
  curation_id: 100, numero: 100, tipo_radiografia: 'tomografia', achado_principal: 'carie', descricao_didatica: 'Imagem sintética.',
  salvo_em: '2026-11-01T10:00:00Z', viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.2.3', marcacoes: [], dentes: [36],
}
async function abrir(page: Page, tema: 'light' | 'dark' = 'light') {
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.route('**/saved-images/', (r) => responder(r, { itens: [IMAGEM] }))
  await page.route('**/prancha/pessoas*', (r) => responder(r, { pessoas: [{ id: 1, nome: 'Ana Exemplo', email: 'a***@exemplo.test' }, { id: 2, nome: 'Ana Teste', email: 'an***@exemplo.test' }] }))
  await page.route('**/shares/enviadas?*', (r) => responder(r, { itens: [{ id: 5, destinatario_nome: 'Bia Exemplo', destinatario_email: 'b***@exemplo.test' }] }))
  await page.route('**/shares/100', (r) => responder(r, { mensagem: 'Se houver uma conta, a imagem foi enviada.', aviso_cadastro: 'Se a pessoa não tem conta, envie este link.', link_cadastro: 'https://exemplo.test/solicitar-acesso' }))
  await page.goto('/minhas-imagens')
  await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
}

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: a lista de pessoas e o formulário de compartilhar são legíveis`, async ({ page }) => {
    await page.setViewportSize({ width: 1278, height: 808 })
    await abrir(page, tema)
    await page.getByRole('button', { name: /Ver 1 selecionada/ }).click()
    await page.getByRole('button', { name: 'Image Studio' }).click()
    await page.locator('[data-teste="botao-enviar"]').last().click()
    await page.getByRole('menuitem', { name: /Escolher/ }).click()
    const formulario = page.getByRole('group', { name: 'Enviar a outra pessoa do Rádix' })
    await formulario.evaluate((e) => e.setAttribute('data-ensaio', ''))
    await formulario.getByRole('button', { name: 'Compartilhar' }).click() // sem ninguem escolhido: o erro
    expect.soft(await ilegiveis(page, '[data-ensaio]'), 'vazio, com o erro').toEqual([])
    await formulario.getByRole('combobox').fill('Ana')
    await expect(formulario.getByRole('option')).toHaveCount(2)
    await foto(page, `rdx-265-pessoas-${tema}`)
    expect.soft(await ilegiveis(page, '[data-ensaio]'), 'com a lista').toEqual([])
    await formulario.getByRole('option').first().hover()
    expect.soft(await ilegiveis(page, '[data-ensaio]'), 'com o mouse na lista').toEqual([])
    await formulario.getByRole('option').first().click()
    await formulario.getByRole('button', { name: 'Compartilhar' }).click()
    await expect(formulario.getByText('Se houver uma conta')).toBeVisible()
    await foto(page, `rdx-265-enviado-${tema}`)
    expect.soft(await ilegiveis(page, '[data-ensaio]'), 'enviado').toEqual([])
  })

  test(`tema ${tema}: a janela da prancha é legível`, async ({ page }) => {
    await page.setViewportSize({ width: 1278, height: 808 })
    await abrir(page, tema)
    await page.locator('[data-teste="botao-enviar"]').first().click()
    await page.getByRole('menuitem', { name: /[Pp]rancha/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await foto(page, `rdx-265-prancha-${tema}`)
    expect(await ilegiveis(page, '[role="dialog"]')).toEqual([])
  })
}

for (const [width, height] of [[740, 320], [390, 740]]) {
  test(`em ${width} x ${height}, a janela da prancha cabe na tela e rola até o fim`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await abrir(page)
    await page.locator('[data-teste="botao-enviar"]').first().click()
    await page.getByRole('menuitem', { name: /[Pp]rancha/ }).click()
    const janela = page.getByRole('dialog')
    await expect(janela).toBeVisible()
    await foto(page, `rdx-265-prancha-${width}x${height}`)
    const c = (await janela.boundingBox())!
    expect(c.y).toBeGreaterThanOrEqual(0)
    expect(c.y + c.height).toBeLessThanOrEqual(height)
    await expect(janela.getByRole('heading').first()).toBeInViewport({ ratio: 1 })
    for (const alvo of [janela.getByRole('button').last(), janela.locator('p').last(), janela.getByRole('button', { name: 'Fechar' }).first()]) {
      await alvo.scrollIntoViewIfNeeded()
      await expect(alvo).toBeInViewport({ ratio: 1 })
    }
  })
}
