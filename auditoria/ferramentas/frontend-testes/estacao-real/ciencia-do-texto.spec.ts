// RDX-338: com o aviso "Confira a imagem antes de validar" aberto, o teclado continuava na ficha por baixo:
// um Enter marcava "Anonimizacao validada", e Tab ate "Salvar" e Enter trocavam de imagem, e o aviso sumia.
import { expect, test } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { responder } from './simular'
const ficha = (id: number, t: string | null, extra = {}) => ({ id, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [], achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null, anonimizacao_validada: false, texto_na_imagem: t, texto_regioes: 2, giro_graus: 0, ...extra })
// nenhum guia foi visto: "Como laudar" e o da Estacao abrem sozinhos no primeiro uso, e soltavam as teclas
for (const [tipo, cortes] of [['periapical', 1], ['panoramica', 1], ['tomografia', 80]] as const) {
  test(`${tipo}: o aviso só sai com a ciência e Continuar; nenhuma tecla ou clique chega à ficha`, async ({ page }) => {
    await page.setViewportSize({ width: 1046, height: 661 })
    await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
    await page.route('**/curation/pending*', (r) => responder(r, { itens: [301, 302].map((i) => ({ orthanc_reference_id: i, orthanc_id: `sintetico-${i}`, resource_type: 'instance', dicomweb_url: null })), total_pendentes: 2, aguardando_recorte: 0 }))
    await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [] }))
    await page.route('**/macros', (r) => responder(r, { macros: [] }))
    await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
    await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: CALIBRADO, giro_graus: 0 }))
    const gravou: string[] = []
    for (const [i, texto] of [[1, 'tarjado'], [2, 'sem_texto']] as const) {
      await page.route(`**/curation/30${i}`, (r) => responder(r, { curation_id: 500 + i }))
      await page.route(`**/curation/50${i}`, (r) => {
        if (r.request().method() !== 'GET') gravou.push(r.request().postData() ?? '')
        return responder(r, ficha(500 + i, texto, { tipo_radiografia: tipo, cortes }))
      })
    }
    await page.goto('/curadoria')
    const aviso = page.getByRole('dialog', { name: 'Confira a imagem antes de validar.' })
    const ciente = aviso.getByRole('checkbox')
    await expect(aviso).toBeVisible({ timeout: 60_000 })
    await expect(ciente).toBeFocused()
    if (cortes > 1) await expect(page.getByRole('dialog', { name: /Estação de trabalho/ }).locator('canvas').first().or(page.locator('[data-estacao] canvas').first())).toBeAttached({ timeout: 60_000 })
    else await expect(page.getByTestId('visor-nativo-2d').locator('canvas').first()).toBeVisible()

    if (cortes > 1) await expect(page.locator('[aria-labelledby="estacao-guia-titulo"]')).toBeVisible() // atras do aviso

    // o caminho do defeito: Enter valida por baixo; Tab ate o fim da ficha, seta ate "Salvar" e Enter
    for (const tecla of ['Enter', ...Array(24).fill('Tab'), 'ArrowLeft', 'Enter', 'Escape', 'm', 'r', 'ArrowDown', '5']) await page.keyboard.press(tecla)
    await page.waitForTimeout(1500)
    await expect(aviso).toBeVisible()
    await expect(ciente).toBeFocused()
    await expect(ciente).not.toBeChecked()
    await expect(page.getByText('Imagem 1 de 2')).toBeVisible()
    expect(gravou).toEqual([])
    // nenhum ponto da tela clica no que esta por baixo
    expect(await aviso.evaluate((d) => {
      const furos: string[] = []
      for (let x = 5; x < innerWidth; x += 15) for (let y = 5; y < innerHeight; y += 15) if (!d.parentElement!.contains(document.elementFromPoint(x, y))) furos.push(`${x},${y}`)
      return furos
    })).toEqual([])
    await foto(page, `rdx-338-${tipo}`)

    // so com o teclado: marca, vai a Continuar e segue; a ficha esta como veio e recebe o Enter de novo
    await page.keyboard.press('Space')
    await expect(ciente).toBeChecked()
    await page.keyboard.press('Tab')
    await expect(aviso.getByRole('button', { name: 'Continuar' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(aviso).toHaveCount(0)
    expect(gravou).toEqual([])
    const guia = page.getByRole('dialog', { name: /Como laudar/ })
    await expect(guia).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(guia).toHaveCount(0)
    if (cortes > 1) return // o guia da Estacao esta aberto, e a ficha espera
    const validada = page.locator('[data-etapa="anonimizacao"]').getByRole('checkbox')
    await expect(validada).not.toBeChecked()
    await page.keyboard.press('Enter')
    await expect(validada).toBeChecked()
  })
}
