// RDX-312: exame recebido, tela da imagem aprovada, segunda opiniao e Curadoria abrem no visor do
// Radix, sem moldura nem botao do OHIF, tambem com poucos cortes. Com o motor de verdade.
// (A segunda opiniao e a Curadoria estao em curadoria-legivel.spec.ts e giro-na-curadoria.spec.ts.)
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { responder } from './simular'

/** a imagem do meio do quadro tem tons diferentes: nao e um quadro preto nem de uma cor so */
const desenhou = (page: Page) => page.evaluate(() => {
  const tela = document.querySelector<HTMLCanvasElement>('[data-testid="visor-nativo-2d"] canvas')
  if (!tela?.width) return false
  const d = tela.getContext('2d')!.getImageData(0, 0, tela.width, tela.height).data
  let [menor, maior] = [255, 0]
  for (let i = 0; i < d.length; i += 404) { menor = Math.min(menor, d[i]); maior = Math.max(maior, d[i]) }
  return maior - menor > 60
})
const semOhif = async (page: Page) => {
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByText(/OHIF/i)).toHaveCount(0)
}
const soCortes = (page: Page, n: number) => page.route(`**/studies/${CALIBRADO}/series/*/metadata`, async (r) => {
  const resposta = await r.fetch()
  await r.fulfill({ response: resposta, json: (await resposta.json()).slice(36, 36 + n) })
})
const entrar = (page: Page) => page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Professora Teste', email: 'prof@exemplo.test', perfil: 'professor', foto_perfil_url: null }))

const ENVIO = { id: 41, situacao: 'so_para_mim', enviado_em: '2026-11-10T12:00:00Z', enviado_por: 'Ana Teste', analista: null, analise_nota: null, devolucao_nota: null, curation_id: null, study_instance_uid: CALIBRADO, tipo_radiografia: 'tomografia', em_volume: true }

test('tomografia de 6 cortes recebida de um colega e outra para analisar: folheia no visor, sem outra aba', async ({ page }) => {
  await entrar(page)
  await soCortes(page, 6)
  await page.route('**/envios/recebidas', (r) => responder(r, { itens: [{ ...ENVIO, cortes: 6 }] }))
  await page.route('**/envios/para-analisar', (r) => responder(r, { itens: [{ ...ENVIO, id: 42, situacao: 'em_analise', cortes: 6 }] }))
  await page.route('**/shares/recebidas', (r) => responder(r, { quantidade: 0, itens: [] }))
  await page.goto('/compartilhadas-comigo')
  const abrir = page.getByRole('button', { name: 'Abrir no visualizador' })
  await expect(abrir).toHaveCount(2, { timeout: 60_000 })
  for (const k of [0, 1]) {
    await abrir.nth(k).click()
    const visor = page.getByRole('dialog', { name: 'Imagens enviadas' })
    const barra = visor.getByRole('slider')
    await expect(barra).toBeVisible({ timeout: 90_000 })
    await expect.poll(() => desenhou(page)).toBe(true)
    await barra.fill('5')
    await expect(visor.getByText('6/6')).toBeVisible()
    await semOhif(page)
    if (k === 0) await foto(page, 'rdx-312-recebida')
    await visor.getByRole('button', { name: 'Fechar' }).click()
    await expect(visor).toBeHidden()
  }
  expect(page.context().pages()).toHaveLength(1)
})

// RDX-327: com uma imagem de localizacao antes da tomografia, abria so ela, sem aviso
test('exame com duas séries: abre a da imagem nos envios, em Imagens selecionadas e no mosaico', async ({ page }) => {
  await entrar(page)
  const serie = (uid: string, numero: number, cortes: number) => ({ '0020000E': { vr: 'UI', Value: [uid] }, '00080060': { vr: 'CS', Value: ['CT'] }, '00200011': { vr: 'IS', Value: [numero] }, '00201209': { vr: 'IS', Value: [cortes] } })
  await page.route(`**/dicom-web/studies/${CALIBRADO}/series`, (r) => r.fulfill({ contentType: 'application/dicom+json', body: JSON.stringify([serie(`${CALIBRADO}.9`, 0, 1), serie(`${CALIBRADO}.1`, 1, 80)]) }))
  await page.route(`**/series/${CALIBRADO}.9/metadata`, async (r) => r.fulfill({ contentType: 'application/dicom+json', body: JSON.stringify((await (await r.fetch({ url: r.request().url().replace('.9/metadata', '.1/metadata') })).json()).slice(0, 1)) }))
  await page.route('**/visualizador/serie/*', (r) => responder(r, { series_instance_uid: `${CALIBRADO}.1` }))
  await page.route('**/envios/recebidas', (r) => responder(r, { itens: [{ ...ENVIO, cortes: 80 }] }))
  await page.goto('/compartilhadas-comigo')
  await page.getByRole('button', { name: 'Abrir no visualizador' }).click({ timeout: 60_000 })
  await expect(page.getByTestId('visor-nativo-2d').getByText('1/80')).toBeVisible({ timeout: 90_000 })

  await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2].map((n) => ({ curation_id: 100 + n, orthanc_reference_id: 200 + n, tipo_radiografia: 'tomografia', cortes: 80, descricao_didatica: 'Imagem sintética.', salvo_em: '2026-11-01T10:00:00Z', viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${CALIBRADO}`, marcacoes: [], dentes: [36] })) }))
  await page.goto('/minhas-imagens')
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByText('1/80')).toHaveCount(1, { timeout: 90_000 })
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '2 imagens', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByText('1/80')).toHaveCount(2, { timeout: 90_000 })
})

test('tela da imagem aprovada: abre no visor; se o servidor falha, diz o motivo, e "Tentar de novo" abre', async ({ page }) => {
  await entrar(page)
  let falhar = true
  await page.route(`**/studies/${CALIBRADO}/series/*/metadata`, (r) => (falhar ? r.fulfill({ status: 502, body: '' }) : r.fallback()))
  await page.route('**/search?*', (r) => responder(r, { total: 1, itens: [{ curation_id: 101, tipo_radiografia: 'tomografia', dentes: [36], marcacoes: [], alteracoes_observadas: [], qualidade_tecnica: 'boa', descricao_didatica: 'Imagem sintética.', study_instance_uid: CALIBRADO }] }))
  await page.route('**/search/101/series', (r) => responder(r, { series: [] }))
  await page.goto('/visualizar/101')
  await expect(page.getByText('O servidor não conseguiu entregar esta imagem.')).toBeVisible({ timeout: 90_000 })
  await semOhif(page)
  await foto(page, 'rdx-312-falha')
  falhar = false
  await page.getByRole('button', { name: 'Tentar de novo' }).click()
  await page.getByTestId('visor-nativo-2d').getByRole('slider').fill('40', { timeout: 90_000 }) // o meio do exame: o 1o corte e liso
  await expect.poll(() => desenhou(page)).toBe(true)
  await semOhif(page)
  await foto(page, 'rdx-312-imagem-aprovada')
})
