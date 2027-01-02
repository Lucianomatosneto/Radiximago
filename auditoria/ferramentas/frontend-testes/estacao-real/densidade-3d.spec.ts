// RDX-362: cor pela densidade no 3D da estrutura, leitura no ponto e os tres cortes no mesmo ponto. Com o vtk.js,
// o WebGL e o motor dos cortes reais. A estrutura e artificial: uma bola de 1500 HU com a frente a 900.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })
const E = 0.5
const N = 32
const RAIO = 7
const ORIGEM = [20, 18, 12]
// onde o exame da bancada comeca no paciente (servidor_dicomweb_teste.py)
const GRADE = [0, 0, 0]
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}
function bola(comTons: boolean, tom = (_x: number, y: number, _z: number) => (y < -3.5 ? 900 : 1500)) {
  const bits = Buffer.alloc(Math.ceil(N ** 3 / 8))
  const tons: number[] = []
  const meio = (N - 1) / 2
  for (let z = 0, i = 0; z < N; z += 1) for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1, i += 1) {
    if (Math.hypot(x - meio, y - meio, z - meio) * E > RAIO) continue
    bits[i >> 3] |= 1 << (i & 7)
    tons.push(tom((x - meio) * E, (y - meio) * E, (z - meio) * E))
  }
  return {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 28 }, interpolado: true, dimensoes: [N, N, N], espacamento_mm: [E, E, E], origem_mm: ORIGEM,
    voxels_pintados: tons.length, volume_mm3: tons.length * E ** 3, calibrado: false, dados: bits.toString('base64'), grade_paciente_mm: GRADE,
    ...(comTons ? { tons: Buffer.from(Int16Array.from(tons).buffer).toString('base64'), tons_em_hu: false } : {}),
  }
}
/** a cor no meio da foto baixada, e o tamanho dela */
async function daFoto(page: Page) {
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Foto do 3D (PNG)' }).click()])
  const png = (await readFile((await arquivo.path())!)).toString('base64')
  return page.evaluate(async (dados) => {
    const img = new Image()
    img.src = `data:image/png;base64,${dados}`
    await img.decode()
    const x = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
    x.drawImage(img, 0, 0)
    const em = (a: number, b: number) => [...x.getImageData(Math.round(a), Math.round(b), 1, 1).data.slice(0, 3)]
    const area = document.querySelector('[data-testid="area-3d"]')!.getBoundingClientRect()
    const escala = img.width / area.width
    return { meio: em(img.width / 2 + 12 * escala, (area.height / 2) * escala + 12 * escala), sobra: Math.round(img.height / escala - area.height) }
  }, png)
}

test('densidade: a frente menos densa fica azul, a leitura dá 60%, e os três cortes vão ao ponto', async ({ page }) => {
  test.setTimeout(240_000)
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  const pedidos: string[] = []
  await page.route('**/ficha/101/estrutura3d**', (r) => { pedidos.push(r.request().url()); return responder(r, bola(r.request().url().includes('tons=true'))) })
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  const comum = await daFoto(page)
  expect(Math.max(...comum.meio) - Math.min(...comum.meio)).toBeLessThan(25) // sem cor, como sempre
  expect(Math.abs(comum.sobra)).toBeLessThan(2)
  expect(pedidos.join()).not.toContain('tons')

  await janela.getByRole('button', { name: 'Densidade' }).click()
  await expect(janela.getByRole('img', { name: /Legenda/ })).toBeVisible()
  await expect(janela.getByText(/a profundidade em milímetros é aproximada/)).toBeVisible()
  await expect.poll(async () => { const { meio } = await daFoto(page); return meio[2] - meio[0] }).toBeGreaterThan(60) // azul
  expect((await daFoto(page)).sobra).toBeGreaterThan(40) // a legenda vai embaixo
  expect(await ilegiveis(page, '[role=dialog]')).toEqual([])
  await foto(page, 'rdx-362-frente')

  // toque no meio: 60%
  const area = (await page.getByTestId('area-3d').boundingBox())!
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  const leitura = janela.locator('[data-leitura]')
  await expect(leitura).toHaveText(/^(59|60|61)% do miolo · ≈ (8[89]\d|9[01]\d) HU$/)
  // o valor e o caminho para os cortes estao a vista, sem rolar, em toda largura
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  for (const [width, height] of [[1366, 768], [700, 700], [390, 844], [1278, 808]]) {
    await page.setViewportSize({ width, height })
    for (const alvo of [leitura, janela.getByRole('button', { name: 'Ver nos cortes' })]) {
      const c = (await alvo.boundingBox())!
      expect([c.x >= 0, c.y >= 0, c.x + c.width <= width, c.y + c.height <= height], `${width}x${height}`).toEqual([true, true, true, true])
      expect(await alvo.evaluate((e) => { const b = e.getBoundingClientRect(); e.style.pointerEvents = 'auto'; const em = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); e.style.pointerEvents = ''; return em === e || e.contains(em) }), `coberto em ${width}x${height}`).toBe(true)
    }
    if (width === 390) { expect((await page.getByTestId('area-3d').boundingBox())!.width).toBeGreaterThan(300); await foto(page, 'rdx-362-celular') }
  }
  // fora da estrutura
  Object.assign(area, await page.getByTestId('area-3d').boundingBox())
  await page.mouse.click(area.x + 30, area.y + area.height - 60)
  await expect(leitura).toHaveText('Não há o que ler neste ponto.')
  // de tras: 100%, cor de dente; arrastar gira, sem ler
  await janela.getByRole('button', { name: 'Trás' }).click()
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  await expect(leitura).toHaveText(/^(99|100|101)% do miolo/)
  await foto(page, 'rdx-362-tras')
  const { meio } = await daFoto(page)
  expect(Math.abs(meio[2] - meio[0])).toBeLessThan(40)

  // pelo teclado: o centro, de frente de novo, um pouco girado
  await janela.getByRole('button', { name: 'Frente' }).click()
  await janela.getByRole('group', { name: /Estrutura em 3D/ }).focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(leitura).toHaveText(/^(59|60|61)% do miolo/)

  // os tres cortes no ponto lido: o polo da frente da bola
  await janela.getByRole('button', { name: 'Ver nos cortes' }).click()
  await expect(janela).toHaveCount(0)
  const centro = ORIGEM.map((o) => o + ((N - 1) / 2) * E)
  const esperado = { sagital: centro[0] / E + 1, coronal: (centro[1] - RAIO) / E + 1, axial: centro[2] / E + 1 }
  for (const [plano, n] of Object.entries(esperado)) {
    await expect.poll(async () => Math.abs(Number(await page.locator(`[data-barra-cortes="${plano}"]`).inputValue()) - n), { message: plano }).toBeLessThan(1.6)
  }
  await foto(page, 'rdx-362-cortes')
})

/** cor media em volta de um lugar da foto, em mm a partir do centro (a bola tem 7 mm de raio) */
async function corEm(page: Page, lugares: [number, number][]) {
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Foto do 3D (PNG)' }).click()])
  const png = (await readFile((await arquivo.path())!)).toString('base64')
  return page.evaluate(async ({ dados, pontos }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${dados}`
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
    c.drawImage(img, 0, 0)
    const area = document.querySelector('[data-testid="area-3d"]')!.getBoundingClientRect()
    const escala = img.width / area.width
    // a bola na tela: 205 pontos de raio a 808 de altura (rdx-362-frente)
    const mm = (205 / 7) * (area.height / 730) * escala
    return pontos.map(([x, y]) => {
      const { data } = c.getImageData(Math.round(img.width / 2 + x * mm) - 3, Math.round((area.height * escala) / 2 - y * mm) - 3, 7, 7)
      const soma = [0, 0, 0]
      for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) soma[k] += data[i + k] / 49
      return soma.map(Math.round)
    })
  }, { dados: png, pontos: lugares })
}

// RDX-363: um canal reto, de 1 mm de raio, 2,5 mm para o lado, e uma tampa densa no alto
test('transparente: o canal aparece em azul no lugar dele, a parte densa clara, o miolo quase some; 10 trocas sem perder a placa', async ({ page }) => {
  test.setTimeout(300_000)
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  const tom = (x: number, y: number, z: number) => (Math.hypot(x - 2.5, y) < 1 && z < 3 ? 400 : z > 4.5 ? 2600 : 1500)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, bola(r.request().url().includes('tons=true'), tom)))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  const abrir = () => page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  await abrir()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  const modo = (nome: string) => janela.getByRole('button', { name: nome, exact: true })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  const antes = Date.now()
  await modo('Transparente').click()
  await expect(janela.getByRole('img', { name: /Legenda: azul, bem menos denso/ })).toBeVisible()
  await expect(modo('Transparente')).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(1000)
  console.log('ligar o Transparente:', Date.now() - antes - 1000, 'ms')
  await foto(page, 'rdx-363-transparente')
  // vista de frente: direita da tela = esquerda do paciente = x maior
  const [canal, miolo, tampa, fora] = await corEm(page, [[2.5, 0], [-2.5, 0], [0, 5.5], [-9, 0]])
  console.log('canal', canal, 'miolo', miolo, 'tampa', tampa, 'fora', fora)
  expect(canal[2] - canal[0]).toBeGreaterThan(60)
  expect(canal[2] - miolo[2]).toBeGreaterThan(40)
  expect(Math.min(...tampa)).toBeGreaterThan(Math.max(...miolo) + 40)
  expect(Math.max(...fora)).toBeLessThan(40)
  expect(await ilegiveis(page, '[role=dialog]')).toEqual([])
  // a leitura do ponto vale tambem aqui, e e a da superficie
  const area = (await page.getByTestId('area-3d').boundingBox())!
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  await expect(janela.locator('[data-leitura]')).toHaveText(/^(99|100|101)% do miolo/)
  // de tras, o canal troca de lado
  await modo('Trás').click()
  const [trocou] = await corEm(page, [[-2.5, 0]])
  expect(trocou[2] - trocou[0]).toBeGreaterThan(60)

  const cdp = await page.context().newCDPSession(page)
  const usos: number[] = []
  for (let vez = 0; vez < 10; vez += 1) {
    await modo('Superfície').click()
    await modo('Densidade').click()
    await modo('Transparente').click()
    await expect(modo('Transparente')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(janela).toHaveCount(0)
    await abrir()
    await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
    await cdp.send('HeapProfiler.collectGarbage')
    usos.push(await page.evaluate(() => Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1e6)))
  }
  console.log('memoria (MB):', usos.join(' '))
  expect(usos[9] - usos[1]).toBeLessThan(60)
  await modo('Transparente').click()
  await page.waitForTimeout(500)
  const [aindaCanal] = await corEm(page, [[2.5, 0]])
  expect(aindaCanal[2] - aindaCanal[0]).toBeGreaterThan(60)
  await expect(janela.getByRole('alert')).toHaveCount(0)
})

test('a placa de vídeo para: avisa, desliga os modos, e a Estação continua de pé', async ({ page }) => {
  test.setTimeout(300_000)
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, bola(r.request().url().includes('tons=true'))))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  const modo = (nome: string) => janela.getByRole('button', { name: nome, exact: true })
  for (const em of ['Superfície', 'Densidade', 'Transparente']) {
    await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
    await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
    await modo(em).click()
    if (em !== 'Superfície') await expect(janela.getByRole('img', { name: /Legenda/ })).toBeVisible()
    // o clique no Transparente antes de o navegador avisar que a placa parou: era o que derrubava a tela
    await page.evaluate((nome) => {
      const d = document.querySelector('[role=dialog]')!
      const gl = d.querySelector('canvas')!.getContext('webgl2')!
      gl.getExtension('WEBGL_lose_context')!.loseContext()
      if (nome !== 'Transparente') [...d.querySelectorAll('button')].find((b) => b.textContent === 'Transparente')!.click()
    }, em)
    await expect(janela.getByRole('alert').filter({ hasText: 'A placa de vídeo parou' })).toBeVisible()
    await expect(modo('Superfície')).toHaveAttribute('aria-pressed', 'true')
    await expect(modo('Transparente')).toBeDisabled()
    await janela.getByRole('button', { name: 'Trás' }).click()
    await janela.getByRole('button', { name: 'Fechar', exact: false }).first().click()
    await expect(janela).toHaveCount(0)
    await expect(page.getByText('Erro técnico')).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  await modo('Transparente').click()
  await expect(modo('Transparente')).toHaveAttribute('aria-pressed', 'true')
  await expect(janela.getByRole('alert')).toHaveCount(0)
})
