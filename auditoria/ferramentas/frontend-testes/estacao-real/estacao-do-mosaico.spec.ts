// RDX-348: com 2 quadros no Image Studio, "Estacao de trabalho" nao abria nem dizia por que.
import { expect, test } from '@playwright/test'
import { CALIBRADO, SEM_ESCALA } from './apoio'
import { responder } from './simular'

const imagem = (n: number, estudo: string) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: estudo, marcacoes: [], dentes: [36],
})

test('2 quadros: a Estação abre com a tomografia do quadro ativo, e a volta traz os 2 quadros', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1046, height: 807 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: [imagem(1, CALIBRADO), imagem(2, SEM_ESCALA)] }))
  for (const [n, estudo] of [[101, CALIBRADO], [102, SEM_ESCALA]] as const) {
    await page.route(`**/search/${n}/series`, (r) => responder(r, { series: [{ series_instance_uid: `${estudo}.1`, modalidade: 'CT', total_instancias: 80, descricao: 'Exame sintetico' }] }))
    await page.route(`**/search/${n}/serie-info`, (r) => responder(r, { eh_serie: true, total_cortes: 80, orthanc_reference_id: 55 }))
  }
  // a lista de series do 2o falha nas duas primeiras vezes, e depois demora
  let pedidos = 0
  await page.route('**/search/102/series', async (r) => {
    pedidos += 1
    if (pedidos <= 2) return r.fulfill({ status: 500, body: '' })
    await new Promise((ok) => setTimeout(ok, 2000))
    return r.fallback()
  })
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  await page.goto('/minhas-imagens')
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '2 imagens', exact: true }).click()
  const visores = page.getByTestId('visor-nativo-2d')
  await expect(visores.getByRole('slider')).toHaveCount(2, { timeout: 90_000 })
  for (const k of [1, 0]) {
    const q = (await visores.nth(k).boundingBox())!
    await page.mouse.click(q.x + q.width / 2, q.y + q.height / 2)
    await page.locator('[data-abrir-estacao]').click()
    if (k) {
      // nao abre outro volume: diz, e um novo clique tenta de novo
      await expect(page.getByText('Não foi possível abrir a Estação de trabalho agora.')).toBeVisible()
      await page.locator('[data-abrir-estacao]').click()
      await expect(page.getByRole('button', { name: 'Abrindo a Estação…' })).toBeVisible()
      await expect(page.getByText('Não foi possível abrir a Estação de trabalho agora.')).toHaveCount(0)
    }
    await expect(page.locator('[data-estacao]')).toBeVisible({ timeout: 90_000 })
    await expect(page.getByText(`${k + 1}/2`, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Visualizador' }).first().click()
    await expect(visores.getByRole('slider')).toHaveCount(2, { timeout: 90_000 })
  }
  // de dentro da Estacao, a seta vai a imagem seguinte, e nao a outra pagina do mosaico
  await page.locator('[data-abrir-estacao]').click()
  await expect(page.getByText('1/2', { exact: true })).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: /^(Próxima|Próximo)/ }).first().click()
  await expect(page.getByText(/Imagem #2/)).toBeVisible()
  // o pedido antigo nao vale mais: clicar no quadro 1 so o escolhe
  await expect(visores.getByRole('slider')).toHaveCount(2, { timeout: 90_000 })
  const q = (await visores.first().boundingBox())!
  await page.mouse.click(q.x + q.width / 2, q.y + q.height / 2)
  await expect(page.getByText(/Imagem #1/)).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.locator('[data-estacao]')).toHaveCount(0)
})
