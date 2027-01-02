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
/** RDX-350: onde estao os botoes do primeiro quadro, que nao podem mudar de lugar com a lixeira */
const lugares = (page: Page) => visores(page).first().getByRole('button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return `${b.getAttribute('aria-label')} ${Math.round(r.x)},${Math.round(r.y)}` }).filter((l) => /^(Desfazer|Refazer|Zoom|Régua) /.test(l)))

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
  await expect.poll(() => reguas(page)).toEqual([1, 0])
  await expect.poll(async () => (await lugares(page)).length).toBe(4) // Desfazer e Refazer surgem um instante depois da regua
  const comMedida = await lugares(page)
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
  expect(await lugares(page)).toEqual(comMedida) // sem nenhuma medida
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
  expect(await lugares(page)).toEqual(comMedida)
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

test('o outro quadro ajustou a régua: desfazer no primeiro não a apaga', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, TOMOGRAFIA])
  await medir(page, 0, 120, 0)
  await expect.poll(() => reguas(page)).toEqual([1, 1])
  const q = (await visores(page).nth(1).boundingBox())!
  const [x, y] = [q.x + q.width / 2 + 20, q.y + q.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => comprimentos(page, 0)).toEqual([180])
  await visores(page).first().getByRole('button', { name: 'Desfazer' }).click()
  await page.waitForTimeout(400)
  expect(await comprimentos(page, 0)).toEqual([180])
  await visores(page).nth(1).getByRole('button', { name: 'Desfazer' }).click()
  await expect.poll(() => comprimentos(page, 1)).toEqual([120])
})

test('medida pela metade: Ctrl+Z, o botão e Delete desistem só dela; a pronta fica, e a próxima funciona', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA], false)
  await medir(page, 0, 150, 0)
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
  const q = (await visores(page).boundingBox())!
  const clicar = async (dx: number, dy: number) => { await page.mouse.move(q.x + q.width / 2 + dx, q.y + q.height / 2 + dy, { steps: 3 }); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(500) }
  const desfazer = visores(page).getByRole('button', { name: 'Desfazer' })
  const desistir = { 'Ctrl+Z': () => page.keyboard.press('Control+z'), botão: () => desfazer.click(), Delete: () => page.keyboard.press('Delete') }
  for (const [como, fazer] of Object.entries(desistir)) {
    await visores(page).getByRole('button', { name: 'Ângulo' }).click()
    await clicar(-90, 90)
    await clicar(0, 130) // faltam pontos
    const linhas = () => visores(page).evaluate((v) => v.querySelectorAll('[data-area-visor] svg line').length)
    await expect.poll(linhas, como).toBeGreaterThan(1)
    await fazer()
    await expect.poll(linhas, como).toBeLessThanOrEqual(2) // a regua pronta e a ligacao com o texto dela
    await expect.poll(() => comprimentos(page, 0), como).toEqual([150])
    await visores(page).getByRole('button', { name: 'Régua' }).click()
  }
  await medir(page, 0, 110, 70)
  await expect.poll(() => comprimentos(page, 0)).toEqual([150, 110])
  await page.keyboard.press('Control+z')
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
})

test('quadro estreito de celular: nenhum botão sai do quadro; pelo teclado, o foco fica nele', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, SEM_ESCALA])
  await medir(page, 0, 120, 0)
  await expect.poll(() => reguas(page)).toEqual([1, 0])
  const visor = visores(page).first()
  await visor.getByRole('button', { name: 'Desfazer' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => reguas(page)).toEqual([0, 0])
  await expect.poll(() => visor.evaluate((v) => v.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Control+y')
  await expect.poll(() => reguas(page)).toEqual([1, 0])
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  await page.setViewportSize({ width: 320, height: 568 })
  await expect.poll(() => visor.evaluate((v) => { const r = v.getBoundingClientRect(); return [...v.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 0 && (b.getBoundingClientRect().left < r.left - 1 || b.getBoundingClientRect().right > r.right + 1)).map((b) => b.title) })).toEqual([])
  await foto(page, 'rdx-339-320')
})

test('Imagens selecionadas: o botão Desfazer acende com a régua e faz o mesmo que o Ctrl+Z; mover também volta', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA], false)
  const desfazer = visores(page).getByRole('button', { name: 'Desfazer' })
  await expect(desfazer).toBeDisabled()
  const semMedida = await lugares(page)
  expect(semMedida).toHaveLength(4)
  await medir(page, 0, 150, 0)
  await expect(desfazer).toBeEnabled()
  expect(await lugares(page)).toEqual(semMedida)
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
  await expect(visores(page).getByText('41/80', { exact: true })).toBeVisible()
  expect(await reguas(page)).toEqual([0])
  await expect(desfazer).toBeDisabled()
  await visores(page).getByRole('button', { name: 'Refazer' }).click()
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
})

// RDX-345: um clique so, com a Regua ligada, comeca uma medida. Trocar de imagem, de layout ou de quadro nesse
// momento travava a regua na pagina toda, e a de 0 mm ficava na imagem
test('medida pela metade e troca de imagem, de layout ou de quadro: a régua continua funcionando', async ({ page }) => {
  const umClique = async (k: number) => {
    const q = (await visores(page).nth(k).boundingBox())!
    await page.mouse.click(q.x + q.width / 2 - 60, q.y + q.height / 2 - 90)
    await expect.poll(() => visores(page).nth(k).evaluate((v) => v.querySelectorAll('[data-area-visor] svg circle, [data-area-visor] svg line').length)).toBeGreaterThan(0)
  }
  await abrir(page, [TOMOGRAFIA, SEM_ESCALA])
  const regua = (k: number) => visores(page).nth(k).getByRole('button', { name: 'Régua' })
  // outro quadro
  await regua(0).click()
  await umClique(0)
  await medir(page, 1, 140, 0)
  await expect.poll(() => comprimentos(page, 1)).toEqual([140])
  expect(await comprimentos(page, 0)).toEqual([])
  await expect.poll(() => visores(page).first().evaluate((v) => v.querySelectorAll('[data-area-visor] svg line').length)).toBe(0) // a de 0 mm saiu

  // layout. O primeiro clique so leva ao quadro (RDX-347)
  const q0 = (await visores(page).first().boundingBox())!
  await page.mouse.click(q0.x + q0.width / 2, q0.y + q0.height / 2 + 110)
  await page.waitForTimeout(600)
  if ((await regua(0).getAttribute('aria-pressed')) !== 'true') await regua(0).click()
  await umClique(0)
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: /^1 image[mn]s?$/ }).click()
  await expect(visores(page).getByRole('slider')).toHaveCount(1, { timeout: 60_000 })
  await medir(page, 0, 120, 0)
  await expect.poll(() => comprimentos(page, 0)).toEqual([120])

  // imagem, e de volta: fica so a pronta
  await umClique(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText(/Imagem #2/)).toBeVisible()
  await expect(visores(page).getByRole('slider')).toBeVisible({ timeout: 60_000 })
  await medir(page, 0, 110, 70)
  await expect.poll(() => comprimentos(page, 0)).toEqual([expect.any(Number), 110]) // a feita antes, noutro zoom, e a nova
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText(/Imagem #1/)).toBeVisible()
  await expect(visores(page).getByRole('slider')).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => reguas(page)).toEqual([1])
})

// RDX-352: trocar de imagem pela seta sem soltar a ponta de uma regua pronta travava a regua na pagina toda
test('ajuste da régua pronta na hora da troca de imagem: a régua continua funcionando', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, SEM_ESCALA])
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: /^1 image[mn]s?$/ }).click()
  await expect(visores(page).getByRole('slider')).toHaveCount(1, { timeout: 60_000 })
  await medir(page, 0, 150, 0)
  await expect.poll(() => comprimentos(page, 0)).toEqual([150])
  const q = (await visores(page).first().boundingBox())!
  const [x, y] = [q.x + q.width / 2 + 50, q.y + q.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y, { steps: 6 })
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText(/Imagem #2/)).toBeVisible()
  await expect(visores(page).getByRole('slider')).toBeVisible({ timeout: 60_000 })
  await page.mouse.up()
  await medir(page, 0, 120, 60)
  await expect.poll(() => comprimentos(page, 0)).toEqual([120])
})

test('apertar, demorar e tremer não deixa medida quase nula, e a próxima sai certa', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA], false)
  await visores(page).getByRole('button', { name: 'Régua' }).click()
  const q = (await visores(page).boundingBox())!
  await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2 - 60)
  await page.mouse.down()
  await page.waitForTimeout(600) // rapido, o motor toma por clique, e espera o segundo
  await page.mouse.move(q.x + q.width / 2 + 1, q.y + q.height / 2 - 60)
  await page.mouse.up()
  await page.waitForTimeout(600)
  await expect.poll(() => reguas(page)).toEqual([0])
  await expect(visores(page).getByRole('button', { name: 'Desfazer' })).toBeDisabled()
  await medir(page, 0, 120, 60)
  await expect.poll(() => comprimentos(page, 0)).toEqual([120])
})

// RDX-347: o clique que so devia levar a pessoa ao outro quadro comecava uma medida nele
test('régua ligada nos dois quadros: clicar no outro só muda de quadro, e o clique numa régua escolhe a que o Delete apaga', async ({ page }) => {
  await abrir(page, [TOMOGRAFIA, SEM_ESCALA])
  await medir(page, 0, 160, 0)
  await medir(page, 1, 140, 0)
  await medir(page, 1, 90, 70)
  const centro = async (k: number) => { const q = (await visores(page).nth(k).boundingBox())!; return [q.x + q.width / 2, q.y + q.height / 2] }
  // num lugar vazio do primeiro, e o mouse passeia
  let [x, y] = await centro(0)
  await page.mouse.click(x - 40, y - 90)
  await page.waitForTimeout(600)
  await page.mouse.move(x + 60, y - 60, { steps: 5 })
  await page.waitForTimeout(300)
  expect(await reguas(page)).toEqual([1, 2])
  expect(await comprimentos(page, 0)).toEqual([160])
  // ja neste quadro, os dois cliques de sempre fazem uma medida
  await page.mouse.click(x - 60, y - 90)
  await page.waitForTimeout(600)
  await page.mouse.move(x + 50, y - 90, { steps: 6 })
  await page.mouse.click(x + 50, y - 90)
  await page.waitForTimeout(600) // o motor espera, para saber se e clique duplo
  await expect.poll(() => comprimentos(page, 0)).toEqual([160, 110])
  // no segundo, um clique na primeira regua dele: e ela que sai, com o Delete logo depois
  ;[x, y] = await centro(1)
  await page.mouse.click(x - 30, y)
  await page.waitForTimeout(150)
  await page.keyboard.press('Delete')
  await expect.poll(() => comprimentos(page, 1)).toEqual([90])
  expect(await comprimentos(page, 0)).toEqual([160, 110])
  // e um clique no vazio, com o Delete em seguida, nao deixa nada pela metade
  ;[x, y] = await centro(0)
  await page.mouse.click(x - 40, y + 100)
  await page.waitForTimeout(600)
  await page.keyboard.press('Control+z')
  await expect.poll(() => comprimentos(page, 0)).toEqual([160])
})

test.describe('no toque', () => {
  test.use({ hasTouch: true })
  test('um toque só não deixa medida quase nula, e a próxima sai certa', async ({ page }) => {
    await abrir(page, [TOMOGRAFIA], false)
    const q = (await visores(page).boundingBox())!
    const [x, y] = [q.x + q.width / 2, q.y + q.height / 2]
    const dedo = await page.context().newCDPSession(page)
    const arrastar = async (de: number, ate: number, dy: number) => {
      await dedo.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + de, y: y + dy }] })
      for (let i = 1; i <= 8; i += 1) await dedo.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + de + (ate - de) * i / 8, y: y + dy }] })
      await dedo.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const tracos = () => visores(page).evaluate((v) => v.querySelectorAll('[data-area-visor] svg line, [data-area-visor] svg circle').length)
    for (const nome of ['Régua', 'Ângulo']) {
      await visores(page).getByRole('button', { name: nome }).tap()
      await page.touchscreen.tap(x - 80, y - 90)
      await page.waitForTimeout(900) // o clique que o navegador inventa depois do toque tambem passou
      await expect.poll(tracos, nome).toBe(0)
    }
    await visores(page).getByRole('button', { name: 'Régua' }).tap()
    await arrastar(-80, 60, 40)
    await expect.poll(() => comprimentos(page, 0)).toEqual([140])
    await page.waitForTimeout(600)
    expect(await comprimentos(page, 0)).toEqual([140])
  })
})
