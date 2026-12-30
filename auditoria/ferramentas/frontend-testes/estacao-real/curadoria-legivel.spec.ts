// RDX-163: os textos e botoes da Curadoria nos dois temas, com a ficha aberta e tudo o que so
// aparece com o mouse. A barra de girar fica sobre a radiografia: e medida sobre a imagem mais
// branca possivel, que e o pior caso dela.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { ilegiveis, ilegiveisNaFoto } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1400, height: 900 } })

const FICHA = {
  id: 501, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [],
  achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null,
  anonimizacao_validada: false, texto_na_imagem: 'sem_texto', giro_graus: 90,
}
async function abrirCuradoria(page: Page, tema: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [301, 302].map((n) => ({ orthanc_reference_id: n, orthanc_id: `sintetico-${n}`, resource_type: 'instance', dicomweb_url: null })), total_pendentes: 2, aguardando_recorte: 1 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  await page.route('**/curation/501', (r) => responder(r, FICHA))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.1' }))
  await page.goto('/curadoria')
  await expect(page.getByRole('group', { name: 'Girar a imagem' })).toBeVisible({ timeout: 60_000 })
}

// so o que esta aceso: com o holofote, a ficha apaga de proposito os campos que ainda nao sao a vez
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
      expect.soft(await ilegiveisNaFoto(page, BARRA), `${momento}, na foto`).toEqual([])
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
