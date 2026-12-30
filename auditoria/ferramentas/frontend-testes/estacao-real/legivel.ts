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
  /** a cor depois do saturate() do elemento e dos que o contem: tirar a cor muda o contraste (RDX-259) */
  const filtrar = (c: Cor, e: Element | null): Cor => {
    for (; e; e = e.parentElement) {
      const m = /saturate\(([\d.]+)(%?)\)/.exec(getComputedStyle(e).filter)
      if (!m) continue
      const n = Number(m[1]) / (m[2] ? 100 : 1)
      const cinza = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2]
      c = [...[0, 1, 2].map((i) => Math.min(255, Math.max(0, cinza + n * (c[i] - cinza)))), c[3]] as Cor
    }
    return c
  }
  const sobre = (c: Cor, f: Cor): Cor => [0, 1, 2].map((i) => c[i] * c[3] + f[i] * (1 - c[3])).concat(1) as Cor
  const luz = (c: Cor) => { const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const razao = (a: Cor, b: Cor) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  /** as cores que o fundo pode ter ali: uma, ou as de um degrade */
  const fundos = (e: Element | null): Cor[] => {
    if (!e) return [[0, 0, 0, 1]]
    const s = getComputedStyle(e)
    const cor = filtrar(ler(s.backgroundColor), e)
    const degrade = [...s.backgroundImage.matchAll(/(?:rgba?|oklab|oklch|color)\([^)]*\)/g)].map((m) => filtrar(ler(m[0]), e))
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
    if (s.webkitTextFillColor === 'rgba(0, 0, 0, 0)' && s.backgroundClip === 'text') continue // titulo em degrade: a cor vem do fundo
    let opaco = 1
    for (let e: Element | null = pai; e; e = e.parentElement) opaco *= Number(getComputedStyle(e).opacity)
    const cor = filtrar(ler(s.color), pai)
    const pior = Math.min(...fundos(pai).map((f) => razao(sobre([cor[0], cor[1], cor[2], cor[3] * opaco], f), f)))
    const grande = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700)
    if (pior < (grande ? 3 : 4.5)) ruins.push(`${texto.slice(0, 40)}: ${pior.toFixed(1)} (${pai.className.toString().slice(0, 80)})`)
  }
  // icones que dizem o que o botao faz: 3 (WCAG 1.4.11)
  for (const icone of el.querySelectorAll('button:not(:disabled) svg')) {
    if (!icone.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const s = getComputedStyle(icone)
    const cor = filtrar(ler(s.stroke !== 'none' ? s.stroke : s.color), icone)
    const pior = Math.min(...fundos(icone.parentElement).map((f) => razao(sobre(cor, f), f)))
    if (pior < 3) ruins.push(`icone de ${icone.closest('button')!.getAttribute('aria-label') ?? icone.closest('button')!.title}: ${pior.toFixed(1)}`)
  }
  return [...new Set(ruins)]
})

/**
 * O contraste medido nos pontos da tela, para texto sobre degrade ou imagem (RDX-162): tira a foto
 * sem as letras e compara a cor de cada texto com o que fica atras dele: vale o pior
 * ponto, fora 5% (as estrelas do fundo do login sao pontos soltos). So conta o que
 * esta na janela: em tela pequena, rolar e medir de novo.
 */
export async function ilegiveisNaFoto(page: Page, raiz: string) {
  const textos = await page.locator(raiz).first().evaluate((el) => {
    const lista: { texto: string; cor: string; opaco: number; x: number; y: number; l: number; a: number; minimo: number }[] = []
    const por = (e: Element, texto: string, s: CSSStyleDeclaration, r: DOMRect) => {
      if (!texto || r.width < 1 || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || s.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || s.color === 'rgba(0, 0, 0, 0)') return
      // so o que esta inteiro a vista, sem nada por cima
      const naFrente = [r.y + 3, r.bottom - 3].every((y) => { const f = document.elementFromPoint(r.x + r.width / 2, y); return !!f && (f === e || e.contains(f) || f.contains(e)) })
      if (!naFrente) return
      let opaco = 1
      for (let p: Element | null = e; p; p = p.parentElement) opaco *= Number(getComputedStyle(p).opacity)
      const grande = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700)
      lista.push({ texto: texto.slice(0, 40), cor: s.color, opaco, x: r.x, y: r.y, l: r.width, a: r.height, minimo: grande ? 3 : 4.5 })
    }
    const andar = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let no = andar.nextNode(); no; no = andar.nextNode()) {
      const pai = no.parentElement!
      if (pai.closest('svg, style, option, :disabled')) continue
      const faixa = document.createRange()
      faixa.selectNodeContents(no)
      for (const r of faixa.getClientRects()) por(pai, no.textContent!.trim(), getComputedStyle(pai), r)
    }
    for (const c of el.querySelectorAll('input')) por(c, c.value ? `${c.id} preenchido` : `${c.id} vazio`, getComputedStyle(c, c.value ? null : '::placeholder'), c.getBoundingClientRect())
    return lista
  })
  if (textos.length === 0) return ['nenhum texto a vista: nada foi medido']
  const semLetras = await page.addStyleTag({ content: '*, *::placeholder { color: transparent !important; text-shadow: none !important; caret-color: transparent !important } * { animation: none !important; transition: none !important } section { transform: translateZ(0) }' }) // camada nova: o navegador desenha de novo, sem as letras
  // no GitHub, a tela grande demora a ser redesenhada, e a foto ainda saia com as letras
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
  await page.screenshot()
  await page.waitForTimeout(300)
  const foto = (await page.screenshot()).toString('base64')
  await semLetras.evaluate((e) => (e as Element).remove())
  return page.evaluate(async ({ textos, foto }) => {
    const img = new Image()
    img.src = `data:image/png;base64,${foto}`
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d', { willReadFrequently: true })!
    c.drawImage(img, 0, 0)
    const p = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const luz = (v: number[]) => { const [r, g, b] = v.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const escala = img.width / document.documentElement.clientWidth
    const ruins: string[] = []
    for (const t of textos) {
      p.clearRect(0, 0, 1, 1); p.fillStyle = t.cor; p.fillRect(0, 0, 1, 1)
      const [r, g, b, alfa] = p.getImageData(0, 0, 1, 1).data
      const a = alfa * t.opaco
      const { data } = c.getImageData(Math.round((t.x + 2) * escala), Math.round((t.y + 2) * escala), Math.max(1, Math.round((t.l - 4) * escala)), Math.max(1, Math.round((t.a - 4) * escala)))
      const razoes: number[] = []
      for (let i = 0; i < data.length; i += 4) {
        const f = [data[i], data[i + 1], data[i + 2]]
        const [x, y] = [luz([r, g, b].map((v, k) => (v * a) / 255 + f[k] * (1 - a / 255))), luz(f)].sort((m, n) => n - m)
        razoes.push((x + 0.05) / (y + 0.05))
      }
      const pior = razoes.sort((m, n) => m - n)[Math.floor(razoes.length * 0.05)]
      if (pior < t.minimo) ruins.push(`${t.texto}: ${pior.toFixed(2)}`)
    }
    return ruins
  }, { textos, foto })
}
