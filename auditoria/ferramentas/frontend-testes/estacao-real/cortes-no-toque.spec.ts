// RDX-317: em quadro baixo de celular a barra de cortes encolhia ate sumir, e no toque nao ha outro
// jeito de passar os cortes; em quadro estreito ela cobria "Inverter cores". Aqui o dedo leva o
// puxador do primeiro ao ultimo corte, e a barra nao fica sobre nenhum botao.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { responder } from './simular'

test.use({ hasTouch: true })

const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: '1.2.826.0.1.3680043.10.1338.1', marcacoes: [], dentes: [36],
})

async function selecionadas(page: Page, quantas: number, extra: object = {}) {
  await page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: quantas }, (_, i) => ({ ...imagem(i + 1), ...extra })) }))
  await page.goto('/minhas-imagens')
  for (let n = 1; n <= quantas; n += 1) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: new RegExp(`Ver ${quantas}( |$)`) }).click()
}
async function estudio(page: Page, quantas: number) {
  await selecionadas(page, quantas)
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider').first()).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: /Sair da tela cheia/ }).click() // em tela cheia a janela nao muda de tamanho
}
async function curadoria(page: Page) {
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [{ orthanc_reference_id: 301, orthanc_id: 'sintetico-301', resource_type: 'instance', dicomweb_url: null }], total_pendentes: 1, aguardando_recorte: 0 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  await page.route('**/curation/501', (r) => responder(r, {
    id: 501, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [],
    achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null,
    anonimizacao_validada: true, texto_na_imagem: 'sem_texto', giro_graus: 0,
  }))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, study_instance_uid: CALIBRADO, giro_graus: 0 }))
  await page.goto('/curadoria')
}
const TELAS = {
  'Curadoria': curadoria,
  'Imagens selecionadas, 1 imagem': (p: Page) => selecionadas(p, 1),
  'Imagens selecionadas, 4 imagens': (p: Page) => selecionadas(p, 4),
  'Imagens selecionadas, 4 imagens, marcação em outro corte': (p: Page) => selecionadas(p, 4, { marcacoes: [{ tipo: 'oval', x: 0.2, y: 0.2, largura: 0.2, altura: 0.2, plano: 'axial', corte: 40 }] }),
  'Image Studio': (p: Page) => estudio(p, 2),
}

const TAMANHOS = [[844, 390], [740, 360], [667, 375], [390, 844], [360, 640], [320, 700], [320, 568]]
// uma carga so por tela (RDX-335): uma por tamanho levava 15 minutos no GitHub. De quebra, confere a
// passagem de um tamanho ao outro, como quem gira o celular
for (const [nome, abrir] of Object.entries(TELAS)) {
  test(`${nome}: o dedo vai do primeiro ao último corte, e a barra não cobre botão, em ${TAMANHOS.length} tamanhos de celular`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await abrir(page)
    const visor = page.getByTestId('visor-nativo-2d').first()
    const barra = visor.getByRole('slider')
    await expect(barra).toBeVisible({ timeout: 90_000 })
    const dedo = await page.context().newCDPSession(page)
    for (const [width, height] of TAMANHOS) {
      await test.step(`${width} x ${height}`, async () => {
        // a Curadoria entra em tela cheia no primeiro toque, e ai a janela nao muda de tamanho
        await page.evaluate(() => document.fullscreenElement && document.exitFullscreen())
        await page.setViewportSize({ width, height })
        // abre no meio, que e o corte da marcacao (RDX-343): no primeiro, o aviso dela aparece e muda a altura da barra
        await barra.fill('0')
        await page.waitForTimeout(800)
        await visor.evaluate((e) => e.scrollIntoView({ block: 'center' }))
        await page.waitForTimeout(300)
        await foto(page, `rdx-317-${nome.replace(/\W+/g, '-')}-${width}`.toLowerCase())

        // botoes da tela por baixo ou por cima da barra
        const cobertos = await barra.evaluate((b: HTMLElement) => {
          const q = b.getBoundingClientRect()
          return [...document.querySelectorAll('button, a, input')].filter((o) => {
            if (o === b || !(o as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
            const r = o.getBoundingClientRect()
            const [x, y] = [Math.min(q.right, r.right) - Math.max(q.left, r.left), Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top)]
            if (x <= 1 || y <= 1) return false
            // o botao esta a vista ali, com a barra ou sem ela? (fora os de uma tela coberta por esta)
            const aVista = () => o.contains(document.elementFromPoint((Math.max(q.left, r.left) + Math.min(q.right, r.right)) / 2, (Math.max(q.top, r.top) + Math.min(q.bottom, r.bottom)) / 2))
            const emCima = aVista()
            b.style.visibility = 'hidden'
            const embaixo = aVista()
            b.style.visibility = ''
            return emCima || embaixo
          }).map((o) => o.getAttribute('aria-label') || o.textContent)
        })
        expect.soft(cobertos, 'botões debaixo ou em cima da barra').toEqual([])

        const q = (await barra.boundingBox())!
        const deitada = q.width > q.height
        expect(Math.max(q.width, q.height), 'comprimento da barra').toBeGreaterThan(60)
        expect(Math.min(q.width, q.height), 'largura para o dedo').toBeGreaterThanOrEqual(15)
        const [meioX, meioY] = [q.x + q.width / 2, q.y + q.height / 2]
        const primeiro = deitada ? [q.x + 8, meioY] : [meioX, q.y + q.height - 8]
        const ultimo = deitada ? [q.x + q.width - 8, meioY] : [meioX, q.y + 8]
        const arrastar = async (de: number[], ate: number[]) => {
          const ponto = (k: number) => [{ x: de[0] + (ate[0] - de[0]) * k, y: de[1] + (ate[1] - de[1]) * k }]
          await dedo.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: ponto(0) })
          for (let i = 1; i <= 10; i += 1) await dedo.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: ponto(i / 10) })
          await dedo.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        }
        await barra.fill('0')
        const fora = (p: number[], k: number) => (deitada ? [p[0] + k, p[1]] : [p[0], p[1] - k])
        await arrastar(primeiro, fora(ultimo, 8))
        await expect(barra, 'último corte').toHaveValue('79')
        await arrastar(ultimo, fora(primeiro, -8))
        await expect(barra, 'primeiro corte').toHaveValue('0')

        // com as ferramentas fechadas, o dedo no meio do botao as abre
        const mostrar = visor.getByRole('button', { name: 'Mostrar a barra' })
        if (await mostrar.count()) {
          await mostrar.tap({ timeout: 5_000 })
          await expect(visor.getByRole('button', { name: 'Régua' })).toBeVisible()
          await visor.getByRole('button', { name: 'Recolher a barra' }).tap({ timeout: 5_000 })
          await expect(barra).toBeVisible()
        }
      })
    }
  })
}

test('quadro baixo: as ferramentas abrem no botão, a barra de cortes sai da frente e volta; girar o celular devolve as duas', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await selecionadas(page, 4)
  const visor = page.getByTestId('visor-nativo-2d').first()
  const barra = visor.getByRole('slider')
  await expect(barra).toBeVisible({ timeout: 90_000 })
  await expect(visor.getByRole('button', { name: 'Mostrar a barra' })).toHaveCount(0) // em quadro normal, como antes
  await page.setViewportSize({ width: 844, height: 390 })
  const regua = visor.getByRole('button', { name: 'Régua' })
  await expect(regua).toHaveCount(0)
  await visor.getByRole('button', { name: /Mostrar/ }).tap()
  await foto(page, 'rdx-317-ferramentas-abertas')
  await regua.tap()
  await expect(regua).toHaveAttribute('aria-pressed', 'true')
  await expect(barra).toHaveCount(0)
  await visor.getByRole('button', { name: /Recolher/ }).tap()
  await expect(barra).toBeVisible()
  await page.setViewportSize({ width: 1366, height: 768 })
  await expect(regua).toBeVisible()
  await expect(barra).toBeVisible()
})
