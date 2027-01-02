// RDX-322: a marcacao feita num corte da tomografia aparece so naquele corte, sobre o objeto em
// que foi feita, e a tela leva ate ela. Antes, aparecia em todos os cortes. Com o motor de verdade.
// O 2o exame tem os cortes gravados de cabeca para baixo: o corte N tem de ser o mesmo do servidor.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

// a marca da base do exame sintetico: um cubo de 6 mm em (12, 12), dos cortes 3 a 7 (ver numeracao.spec.ts)
const BASE = { id: 'b', tipo: 'retangulo', x: 9 / 60, y: 9 / 60, largura: 6 / 60, altura: 6 / 60, achado: 'carie', plano: 'axial', corte: 4 }
const TOPO = { ...BASE, id: 't', x: 45 / 60, y: 45 / 60, corte: 76 }
const SAGITAL = { ...BASE, id: 's', plano: 'sagital', corte: 30 }
const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: `1.2.826.0.1.3680043.10.1338.${n}`, marcacoes: [BASE, TOPO, SAGITAL], dentes: [36],
})

/** numeros das marcacoes desenhadas no quadro, e se cada uma esta sobre o objeto claro */
const marcas = (page: Page, k: number) => page.evaluate((qual) => {
  const c = document.querySelector(`[data-celula="${qual}"]`)!
  const tela = c.querySelector('canvas')!
  const r = tela.getBoundingClientRect()
  const tom = (x: number, y: number) => {
    const antes = performance.now()
    const valor = tela.getContext('2d')!.getImageData(Math.round((x - r.left) * tela.width / r.width), Math.round((y - r.top) * tela.height / r.height), 1, 1).data[0]
    ;(window as unknown as { leituras?: number[][] }).leituras?.push([Math.round(antes), Math.round(performance.now() - antes)])
    return valor
  }
  return [...c.querySelectorAll(':scope svg > g')].map((g) => {
    const q = g.querySelector('path')!.getBoundingClientRect()
    return { n: g.querySelector('text')!.textContent, noObjeto: tom(q.left + q.width / 2, q.top + q.height / 2) > 200 && tom(q.left - 6, q.bottom + 6) < 120 }
  })
}, k)

test('a marcação aparece só no corte dela, no lugar certo, e a tela leva até ela', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { longas: number[][]; leituras: number[][] }
    w.longas = []
    w.leituras = []
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.longas.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ entryTypes: ['longtask'] })
  })
  await page.route('**/studies/1.2.826.0.1.3680043.10.1338.2/series/*/metadata', async (r) => {
    const resposta = await r.fetch()
    const cortes = await resposta.json()
    for (const c of cortes) c['00200037'].Value = [1, 0, 0, 0, -1, 0]
    await r.fulfill({ response: resposta, json: cortes })
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2].map(imagem) }))
  await page.goto('/minhas-imagens')
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toBeVisible({ timeout: 90_000 })
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '2 imagens', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toHaveCount(2, { timeout: 90_000 })

  // RDX-336: em algumas maquinas do GitHub esta conferencia leva mais de 15 s logo depois de um salto de
  // corte, com o corte ja recebido. Espera mais e, se demorar ou falhar, anota onde o tempo foi: tarefas
  // longas da pagina, ou a leitura dos pontos do canvas
  const chegar = async (k: number, mensagem: string, certo: object[]) => {
    const inicio = Date.now()
    let falhou: unknown
    await expect.poll(() => marcas(page, k), { message: mensagem, timeout: 90_000 }).toEqual(certo).catch((e) => { falhou = e })
    const levou = Date.now() - inicio
    if (falhou || levou > 5_000) {
      const onde = await page.evaluate(() => {
        const w = window as unknown as { longas: number[][]; leituras: number[][] }
        return { agora: Math.round(performance.now()), longas: w.longas.filter(([, d]) => d > 300).slice(-8), leituras: w.leituras.slice(-6) }
      }).catch(() => 'a pagina nao respondeu')
      console.log(`RDX-336: ${mensagem}: ${levou} ms${falhou ? ', falhou' : ''}; [inicio, duracao] ${JSON.stringify(onde)}`)
    }
    if (falhou) throw falhou
  }
  for (const k of [0, 1]) {
    const q = page.locator(`[data-celula="${k}"]`)
    const barra = q.getByRole('slider')
    await barra.fill('40')
    await expect(q.getByText('41/80')).toBeVisible()
    await expect.poll(() => marcas(page, k), { message: `quadro ${k}: nenhuma no corte 41` }).toEqual([])
    await expect(q.getByText('1 marcação é do plano sagital ou coronal, ou de outra série, e não aparece aqui')).toBeVisible()
    if (k === 0) await foto(page, 'rdx-322-fora-do-corte')
    // leva a seguinte (77) e, depois da ultima, volta a primeira (5)
    await q.getByRole('button', { name: '2 marcações em outros cortes · ir ao corte 77' }).click()
    await expect(barra).toHaveValue('76')
    await chegar(k, `quadro ${k}: a marcação 2 no corte 77`, [{ n: '2', noObjeto: true }])
    await q.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 5' }).click()
    await expect(barra).toHaveValue('4')
    await chegar(k, `quadro ${k}: a marcação 1 no corte 5`, [{ n: '1', noObjeto: true }])
  }
  await foto(page, 'rdx-322-no-corte')
})

test('em 20 quadros, o aviso do quadro escolhido não cobre nenhum botão dele', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: 20 }, (_, k) => ({ ...imagem(1), curation_id: 101 + k, numero: 101 + k })) }))
  await page.goto('/minhas-imagens')
  for (let n = 1; n <= 20; n += 1) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: /Ver 20( |$)/ }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toBeVisible({ timeout: 90_000 })
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '4 linhas por 5 colunas' }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toHaveCount(20, { timeout: 120_000 })
  const q = page.locator('[data-ativa]')
  // abre no corte do meio, o 41, que e o da outra marcacao (RDX-343)
  await expect(q.getByRole('slider')).toHaveValue('40')
  await q.getByRole('slider').fill('0')
  const aviso = q.getByRole('button', { name: '2 marcações em outros cortes · ir ao corte 5' })
  await expect(aviso).toBeVisible()
  // RDX-331: a forma curta a vista, e nao so no texto; a marcacao de outro plano tambem e avisada
  await expect(aviso.getByText('Marcação: corte 5')).toBeVisible()
  await expect(q.getByText('Marcação: outro plano')).toBeVisible()
  await foto(page, 'rdx-322-em-20')
  for (const b of await q.getByRole('button').all()) await b.click({ trial: true, timeout: 5_000 }) // nada por cima
  await aviso.click()
  await expect(q.getByRole('slider')).toHaveValue('4')
  // quadro alto e estreito: a forma curta vale tambem pela largura
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '10 imagens', exact: true }).click()
  await page.getByRole('button', { name: /Sair da tela cheia/ }).click()
  await page.setViewportSize({ width: 1200, height: 900 })
  await page.waitForTimeout(800)
  await foto(page, 'rdx-331-estreito')
  const q10 = (await q.boundingBox())!
  expect(q10.width).toBeLessThan(242)
  expect(q10.height).toBeGreaterThan(270)
  await expect(q.getByRole('button', { name: /ir ao corte/ }).getByText(/^Marcação: corte/)).toBeVisible()
  await expect(q.getByText(/em outros cortes/)).toBeHidden()
})
