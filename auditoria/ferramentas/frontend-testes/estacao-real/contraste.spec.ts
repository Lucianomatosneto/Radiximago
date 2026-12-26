// RDX-126 e RDX-079: a Pintura e as Imagens selecionadas sao escuras nos dois temas. Com o Radix
// no tema claro, parte das cores vinha de la: texto claro sobre fundo claro, e azul-escuro sobre preto.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { abrirImagemSalva } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

/** textos e icones visiveis com contraste abaixo do minimo da WCAG AA (4,5; texto grande e icone, 3) */
const ilegiveis = (page: Page, raiz: string) => page.locator(raiz).first().evaluate((el) => {
  type Cor = [number, number, number, number]
  const pincel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const ler = (css: string): Cor => {
    pincel.clearRect(0, 0, 1, 1)
    pincel.fillStyle = css
    pincel.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = pincel.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const sobre = (c: Cor, f: Cor): Cor => [0, 1, 2].map((i) => c[i] * c[3] + f[i] * (1 - c[3])).concat(1) as Cor
  const luz = (c: Cor) => { const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const razao = (a: Cor, b: Cor) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  /** as cores que o fundo pode ter ali: uma, ou as de um degrade */
  const fundos = (e: Element | null): Cor[] => {
    if (!e) return [[0, 0, 0, 1]]
    const s = getComputedStyle(e)
    const cor = ler(s.backgroundColor)
    const degrade = [...s.backgroundImage.matchAll(/(?:rgba?|oklab|oklch|color)\([^)]*\)/g)].map((m) => ler(m[0]))
    if (cor[3] === 1 && degrade.length === 0) return [cor]
    const atras = fundos(e.parentElement).map((f) => sobre(cor, f))
    // o brilho do botao de vidro fica so na beira de cima: vale a media do degrade
    return degrade.length === 0 ? atras : atras.map((f) => { const c = degrade.map((d) => sobre(d, f)); return [0, 1, 2].map((i) => c.reduce((s, x) => s + x[i], 0) / c.length).concat(1) as Cor })
  }
  const ruins: string[] = []
  const andar = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let no = andar.nextNode(); no; no = andar.nextNode()) {
    const [texto, pai] = [no.textContent!.trim(), no.parentElement!]
    if (!texto || pai.closest('svg, option, :disabled') || !pai.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const s = getComputedStyle(pai)
    let opaco = 1
    for (let e: Element | null = pai; e; e = e.parentElement) opaco *= Number(getComputedStyle(e).opacity)
    const cor = ler(s.color)
    const pior = Math.min(...fundos(pai).map((f) => razao(sobre([cor[0], cor[1], cor[2], cor[3] * opaco], f), f)))
    const grande = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700)
    if (pior < (grande ? 3 : 4.5)) ruins.push(`${texto.slice(0, 40)}: ${pior.toFixed(1)} (${pai.className.toString().slice(0, 80)})`)
  }
  // icones que dizem o que o botao faz: 3 (WCAG 1.4.11)
  for (const icone of el.querySelectorAll('button:not(:disabled) svg')) {
    if (!icone.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const s = getComputedStyle(icone)
    const cor = ler(s.stroke !== 'none' ? s.stroke : s.color)
    const pior = Math.min(...fundos(icone.parentElement).map((f) => razao(sobre(cor, f), f)))
    if (pior < 3) ruins.push(`icone de ${icone.closest('button')!.getAttribute('aria-label') ?? icone.closest('button')!.title}: ${pior.toFixed(1)}`)
  }
  return [...new Set(ruins)]
})

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: Imagens selecionadas, Estação e Pintura com texto legível`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.emulateMedia({ colorScheme: tema })
    await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'periapical', orthanc_reference_id: 55 })
    await expect(page.locator('[data-visualizacao-selecionadas]')).toBeVisible()
    await foto(page, `rdx-079-selecionadas-${tema}`)
    expect.soft(await ilegiveis(page, '[data-visualizacao-selecionadas]'), 'Imagens selecionadas').toEqual([])
    await abrirEstacao(page, `${CALIBRADO}.1`, false)
    expect(await page.evaluate(() => document.documentElement.classList.contains('light'))).toBe(tema === 'light')
    expect.soft(await ilegiveis(page, '[data-estacao]'), 'Estação').toEqual([])
    await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
    await expect(page.locator('[data-pintura]')).toBeVisible()
    await foto(page, `rdx-126-pintura-${tema}`)
    expect.soft(await ilegiveis(page, '[data-estacao]'), 'Pintura').toEqual([])
  })
}

// o login divide parte dessas cores: o cinza mais claro apagava o texto de exemplo dos campos dele
test('o login continua com as cores dele', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/login')
  const cores = await page.locator('.tela-login').first().evaluate((el) => { 
    const amostra = el.appendChild(document.createElement('i'))
    amostra.style.color = 'var(--color-slate-500)'
    return [getComputedStyle(amostra).color, getComputedStyle(el).colorScheme]
  })
  expect(cores).toEqual(['rgb(100, 116, 139)', 'light'])
})

// RDX-161: o visualizador que passa as imagens selecionadas segue o tema; a ficha dele, tambem
for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: a ficha ao lado da imagem, no visualizador em sequência, com texto legível`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: tema })
    await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: 80 })
    await page.locator('[data-celula="0"]').dblclick()
    const ficha = page.getByText(/^Curadoria da imagem #1/i).first()
    await expect(ficha).toBeVisible()
    await foto(page, `rdx-161-ficha-${tema}`)
    await ficha.evaluate((el) => el.closest('.fixed, [role="dialog"], aside')!.setAttribute('data-ficha-ensaio', ''))
    expect(await ilegiveis(page, '[data-ficha-ensaio]')).toEqual([])
  })
}
