// RDX-339: no Image Studio, com reguas em dois quadros, Ctrl+Z tirava a do outro quadro, e nao havia como
// apagar a regua escolhida. Com o motor de imagem de verdade.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO as TOMOGRAFIA, foto, SEM_ESCALA } from './apoio'
import { ilegiveis } from './legivel'
import { responder } from './simular'

const imagem = (n: number, estudo: string) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: estudo, marcacoes: [], dentes: [36],
})
const visores = (page: Page) => page.getByTestId('visor-nativo-2d')
/** quantas reguas cada quadro mostra */
const reguas = (page: Page) => visores(page).evaluateAll((vs) => vs.map((v) => [...v.querySelectorAll('svg text')].filter((t) => / (mm|px)/.test(t.textContent ?? '')).length))
const comprimentos = (page: Page, k: number) => visores(page).nth(k).evaluate((v) => [...v.querySelectorAll('svg line')].map((l) => Math.round(Math.abs(Number(l.getAttribute('x2')) - Number(l.getAttribute('x1'))))).filter((x) => x > 30).sort((a, b) => b - a))

async function abrir(page: Page, estudos: string[], studio = true) {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: estudos.map((e, i) => imagem(i + 1, e)) }))
  await page.goto('/minhas-imagens')
  for (const n of estudos.keys()) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n + 1}$`) }).press('Space')
  await page.getByRole('button', { name: new RegExp(`Ver ${estudos.length}( |$)`) }).click()
  if (studio) {
    await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
    await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
    await page.getByRole('button', { name: '2 imagens', exact: true }).click()
  }
  await expect(visores(page).getByRole('slider')).toHaveCount(studio ? 2 : 1, { timeout: 90_000 })
}
async function medir(page: Page, k: number, dx: number, dy: number) {
  const q = (await visores(page).nth(k).boundingBox())!
  const regua = visores(page).nth(k).getByRole('button', { name: 'Régua' })
  if ((await regua.getAttribute('aria-pressed')) !== 'true') await regua.click()
  if ((await regua.getAttribute('aria-pressed')) !== 'true') await regua.click() // o primeiro clique so escolhe o quadro (RDX-341)
  await expect(regua).toHaveAttribute('aria-pressed', 'true')
  const [x, y] = [q.x + q.width / 2 - 100, q.y + q.height / 2 + dy]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 8 })
  await page.mouse.up()
}

test('réguas em dois exames: Ctrl+Z, botão e Delete agem só no quadro em que a pessoa está', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, SEM_ESCALA])
  await medir(page, 0, 160, 0)
  await medir(page, 0, 110, 70)
  await medir(page, 1, 140, 0)
  await expect.poll(() => reguas(page)).toEqual([2, 1])

  // de volta ao primeiro quadro: o botao dele (sem clicar na imagem) e o Ctrl+Z tiram so as dele
  const botao = (k: number, nome: string | RegExp) => visores(page).nth(k).getByRole('button', { name: nome })
  await botao(0, 'Desfazer').click()
  await expect.poll(() => reguas(page)).toEqual([1, 1])
  await expect.poll(() => comprimentos(page, 0)).toEqual([160])
  await page.keyboard.press('Control+z')
  await expect.poll(() => reguas(page)).toEqual([0, 1])
  await page.keyboard.press('Control+z') // nada mais aqui: o outro quadro nao perde a dele
  await page.waitForTimeout(400)
  expect(await reguas(page)).toEqual([0, 1])
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(() => reguas(page)).toEqual([2, 1])
  expect(await comprimentos(page, 0)).toEqual([160, 110])
  await foto(page, 'rdx-339-dois-quadros')
  expect(await ilegiveis(page, '[data-testid=visor-nativo-2d]')).toEqual([])

  // a escolhida e a clicada: sai com Delete (mesmo logo depois do clique), e volta com o desfazer, com o mesmo tamanho
  const q = (await visores(page).first().boundingBox())!
  await page.mouse.click(q.x + q.width / 2 - 100 + 50, q.y + q.height / 2)
  await expect(botao(0, /^Apagar a medida/)).toBeEnabled()
  await page.keyboard.press('Delete')
  await expect.poll(() => comprimentos(page, 0)).toEqual([110])
  await expect(botao(0, /^Apagar a medida/)).toBeDisabled()
  expect(await reguas(page)).toEqual([1, 1])
  await page.keyboard.press('Control+z')
  await expect.poll(() => comprimentos(page, 0)).toEqual([160, 110])
  await botao(0, /^Apagar a medida/).click()
  await expect.poll(() => comprimentos(page, 0)).toEqual([110])
})

test('o mesmo exame em dois quadros: a régua é uma só, e o passo é do quadro em que foi feito', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, TOMOGRAFIA])
  await medir(page, 0, 160, 0)
  await medir(page, 1, 90, 80)
  await expect.poll(() => reguas(page)).toEqual([2, 2])
  await page.keyboard.press('Control+z') // o segundo quadro
  await expect.poll(async () => [await comprimentos(page, 0), await comprimentos(page, 1)]).toEqual([[160], [160]])
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(400)
  expect(await reguas(page)).toEqual([1, 1])
  await visores(page).first().getByRole('button', { name: 'Desfazer' }).click()
  await expect.poll(() => reguas(page)).toEqual([0, 0])
})

test('Imagens selecionadas: o botão Desfazer acende com a régua e faz o mesmo que o Ctrl+Z; mover também volta', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA], false)
  const desfazer = visores(page).getByRole('button', { name: 'Desfazer' })
  await expect(desfazer).toBeDisabled()
  await medir(page, 0, 150, 0)
  await expect(desfazer).toBeEnabled()
  // arrasta a ponta direita mais 60
  const q = (await visores(page).boundingBox())!
  const [x, y] = [q.x + q.width / 2 + 50, q.y + q.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => comprimentos(page, 0)).toEqual([210])
  await page.keyboard.press('Control+z')
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
  // noutro corte, desfazer volta ao da medida
  await visores(page).getByRole('slider').fill('20')
  await expect.poll(() => reguas(page)).toEqual([0])
  await desfazer.click()
  await expect(visores(page).getByText('1/80', { exact: true })).toBeVisible()
  expect(await reguas(page)).toEqual([0])
  await expect(desfazer).toBeDisabled()
  await visores(page).getByRole('button', { name: 'Refazer' }).click()
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
})
