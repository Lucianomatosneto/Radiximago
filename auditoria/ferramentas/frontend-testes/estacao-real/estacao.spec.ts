// BANCADA DA ESTACAO: o que so se ve com a imagem desenhada de verdade.
// Os objetos do exame sintetico estao em backend/tests/exame_sintetico.py.
import { expect, test } from '@playwright/test'
import { abrir, foto, irParaCorte, medir, pontosClaros, type Caixa } from './apoio'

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
  // barra ao centro da esfera (20 mm), ela aparece redonda. O sagital conta a
  // partir da direita (corte 41); o coronal conta de tras para a frente (corte
  // 80), ao contrario do servidor: a RDX-024 decide a numeracao
  for (const [plano, corte] of [['sagital', 41], ['coronal', 80]] as const) {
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
  await page.locator('[data-plano="axial"] canvas').evaluate((tela) => { tela.style.height = `${tela.clientHeight / 2}px` })
  expect(proporcao(await medir(page, 'axial', 'esfera'))).toBeCloseTo(2, 0)
})
