// RDX-324: com o mesmo exame em dois quadros do mosaico, a regua aparece nos dois. O outro quadro
// parava no meio do arrasto: a linha mais curta e o valor errado, ate alguem mexer nele.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const ESTUDO = '1.2.826.0.1.3680043.10.1338.1'
const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: ESTUDO, marcacoes: [], dentes: [36],
})

test('o mesmo exame em dois quadros: a régua tem o mesmo valor nos dois, e certo na imagem', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2].map(imagem) }))
  await page.goto('/minhas-imagens')
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '2 imagens', exact: true }).click()
  const visores = page.getByTestId('visor-nativo-2d')
  await expect(visores.getByRole('slider')).toHaveCount(2, { timeout: 90_000 })
  // o corte do exame sintetico tem 60 x 60 mm e cabe inteiro no quadro
  const q0 = (await visores.first().boundingBox())!
  const mm = (px: number) => px * 60 / Math.min(q0.width, q0.height)
  const reguas = () => visores.evaluateAll((vs) => vs.map((v) => [...v.querySelectorAll('svg text')]
    .map((t) => t.textContent ?? '').filter((x) => / mm/.test(x)).map((x) => Number(x.replace(',', '.').match(/[\d.]+/)![0])).sort((a, b) => b - a)))
  const linhas = () => visores.evaluateAll((vs) => vs.map((v) => [...v.querySelectorAll('svg line')]
    .map((l) => Math.round(Math.abs(Number(l.getAttribute('x2')) - Number(l.getAttribute('x1'))))).filter((x) => x > 40).sort((a, b) => b - a)))
  const medir = async (k: number, dx: number, dy: number, passos = 12) => {
    const q = (await visores.nth(k).boundingBox())!
    const [x, y] = [q.x + q.width / 2 - 100, q.y + q.height / 2 + dy]
    const regua = visores.nth(k).getByRole('button', { name: 'Régua' })
    if ((await regua.getAttribute('aria-pressed')) !== 'true') await regua.click() // clicar de novo desliga
    await expect(regua).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y, { steps: passos })
    await page.mouse.up()
    if (passos > 2) await page.mouse.move(5, 5)
  }
  const conferir = async (pixels: number[]) => {
    await expect.poll(async () => (await reguas()).map((v) => v.length)).toEqual([pixels.length, pixels.length])
    await expect.poll(linhas).toEqual([pixels, pixels])
    // a ultima conta do motor sai ate 0,1 s depois do ultimo movimento
    await expect.poll(async () => Math.max(...(await reguas()).flatMap((quadro) => quadro.map((v, i) => Math.abs(v - mm(pixels[i])))))).toBeLessThan(0.15)
  }
  await medir(0, 160, 0)
  await foto(page, 'rdx-324-dois-quadros')
  await conferir([160])
  await medir(1, 90, 80)
  await conferir([160, 90])
  // arrasto rapido e mouse parado ali: a ultima conta sai depois do ultimo desenho, e o motor redesenha
  await medir(0, 130, -80, 2)
  await conferir([160, 130, 90])
})
