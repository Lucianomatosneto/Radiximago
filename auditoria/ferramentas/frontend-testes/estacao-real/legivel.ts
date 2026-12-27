// Contraste dos textos e icones na tela, para os testes nos dois temas (RDX-126).
import type { Page } from '@playwright/test'

/** textos e icones visiveis com contraste abaixo do minimo da WCAG AA (4,5; texto grande e icone, 3) */
export const ilegiveis = (page: Page, raiz: string) => page.locator(raiz).first().evaluate((el) => {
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
