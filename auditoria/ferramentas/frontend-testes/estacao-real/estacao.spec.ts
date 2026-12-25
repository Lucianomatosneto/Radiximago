// BANCADA DA ESTACAO: o que so se ve com a imagem desenhada de verdade.
// Os objetos do exame sintetico estao em backend/tests/exame_sintetico.py.
import { expect, test } from '@playwright/test'
import { TOM, abrir, foto, irParaCorte, medir, pontosClaros, type Caixa } from './apoio'

const proporcao = (c: Caixa | null) => (c ? c.largura / c.altura : 0)

test('abre os 3 planos e o 3D, com cada objeto no lugar e sem deformar', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(e.message))
  await abrir(page)

  // axial do meio: a esfera e o cilindro aparecem como discos do mesmo tamanho (raio 8 mm)
  await expect.poll(() => medir(page, 'axial', 'esfera')).not.toBeNull()
  const esfera = (await medir(page, 'axial', 'esfera'))!
  const cilindro = (await medir(page, 'axial', 'cilindro'))!
  expect(proporcao(esfera)).toBeCloseTo(1, 1)
  expect(proporcao(cilindro)).toBeCloseTo(1, 1)
  expect(esfera.largura / cilindro.largura).toBeCloseTo(1, 1)
  // os centros distam 24 mm na horizontal e 22 mm na vertical
  expect((cilindro.x - esfera.x) / (cilindro.y - esfera.y)).toBeCloseTo(24 / 22, 1)

  // o corte do meio do sagital e do coronal passa entre os objetos; levando a
  // barra ao centro da esfera (20 mm = corte 41), ela aparece redonda. A
  // numeracao tem teste proprio (numeracao.spec.ts)
  for (const [plano, corte] of [['sagital', 41], ['coronal', 41]] as const) {
    expect(await medir(page, plano, 'esfera')).toBeNull()
    await irParaCorte(page, plano, corte)
    await expect.poll(() => medir(page, plano, 'esfera'), { message: `a esfera nao apareceu no ${plano}` }).not.toBeNull()
    expect(proporcao(await medir(page, plano, 'esfera'))).toBeCloseTo(1, 1)
  }

  expect(await pontosClaros(page, 'tresD')).toBeGreaterThan(500)
  await foto(page, 'planos-e-3d')
  expect(erros).toEqual([])
})

// Sem isto, os testes de proporcao poderiam passar com qualquer imagem.
test('a bancada percebe uma imagem esticada', async ({ page }) => {
  await abrir(page)
  await expect.poll(async () => proporcao(await medir(page, 'axial', 'esfera'))).toBeCloseTo(1, 1)
  await page.locator('[data-plano="axial"] canvas').evaluate((tela) => { tela.style.height = `${tela.clientHeight / 2}px`; tela.style.objectFit = 'fill' })
  expect(proporcao(await medir(page, 'axial', 'esfera'))).toBeCloseTo(2, 0)
})

// RDX-066: entre o quadro mudar de tamanho e o motor redesenhar, o navegador mostra a
// imagem antiga no quadro novo. Medido na FOTO da tela, que e o que a pessoa ve.
test('RDX-066: com a imagem antiga no quadro novo, a esfera segue redonda e as linhas somem', async ({ page }) => {
  await abrir(page)
  await expect.poll(async () => proporcao(await medir(page, 'axial', 'esfera'))).toBeCloseTo(1, 1)
  const antes = (await medir(page, 'axial', 'esfera'))!
  const q = (await page.locator('[data-plano="axial"] canvas').boundingBox())!
  const linhas = page.locator('[data-plano="axial"] .svg-layer')
  await expect(linhas).toHaveCSS('opacity', '1')
  await page.locator('[data-plano="axial"] canvas').evaluate((tela) => {
    tela.style.height = `${tela.clientHeight / 2}px`
    document.querySelectorAll('[data-plano] > div:first-child').forEach((e) => e.setAttribute('data-ajustando', ''))
  })
  await expect(linhas).toHaveCSS('opacity', '0')
  // inteira e pela metade, no meio do espaco que sobrou
  const [cx, cy, lado] = [q.x + q.width / 2 + (antes.x - q.width / 2) / 2, q.y + antes.y / 2, antes.largura / 2]
  const png = await page.screenshot({ clip: { x: cx - lado, y: cy - lado, width: lado * 2, height: lado * 2 } })
  const esfera = await page.evaluate(async ({ dados, min, max }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${dados}`
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const { data } = g.getImageData(0, 0, c.width, c.height)
    const xs: number[] = [], ys: number[] = []
    for (let i = 0; i < data.length; i += 4) if (data[i] >= min && data[i] <= max && data[i] === data[i + 1]) { xs.push((i / 4) % c.width); ys.push(Math.floor(i / 4 / c.width)) }
    return { largura: Math.max(...xs) - Math.min(...xs) + 1, altura: Math.max(...ys) - Math.min(...ys) + 1 }
  }, { dados: png.toString('base64'), min: TOM.esfera[0], max: TOM.esfera[1] })
  expect(Math.abs(esfera.largura - esfera.altura), JSON.stringify(esfera)).toBeLessThanOrEqual(2)
  expect(Math.abs(esfera.largura - lado), JSON.stringify(esfera)).toBeLessThanOrEqual(3)
})
