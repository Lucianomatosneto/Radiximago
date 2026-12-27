// ALGORITMOS DA PINTURA DE ESTRUTURAS (segmentacao) - 22/10/2026.
//
// Funcoes puras (sem tela): recebem a mascara como um vetor de 0/1, um
// valor por pixel (linha por linha, largura x altura), e a imagem em tons
// de cinza (0-255) no MESMO tamanho. As ferramentas da tela
// (PintorSegmentacao.tsx) so chamam estas funcoes e redesenham.
//
// Referencias de mercado das ferramentas (para a dissertacao):
//   - pincel com limiar ("threshold paint") e varinha / crescimento de
//     regiao ("region growing"): 3D Slicer (Segment Editor), ITK-SNAP;
//   - laco (contorno livre preenchido): ferramentas de anotacao para IA
//     (CVAT, Labelbox) e editores de imagem;
//   - preencher buracos e suavizar (morfologia matematica): 3D Slicer.

export type Mascara = Uint8Array

export interface Caixa {
  x0: number
  y0: number
  x1: number
  y1: number
}

const vazia = (): Caixa => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })

function juntar(a: Caixa, b: Caixa): Caixa {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
}

/** Intensidade media (0-255) numa janelinha em volta do ponto: menos sensivel a ruido. */
export function intensidadeEm(cinza: Uint8Array, w: number, h: number, x: number, y: number, raio = 2): number {
  let soma = 0
  let n = 0
  const cx = Math.round(x)
  const cy = Math.round(y)
  for (let j = Math.max(0, cy - raio); j <= Math.min(h - 1, cy + raio); j++) {
    for (let i = Math.max(0, cx - raio); i <= Math.min(w - 1, cx + raio); i++) {
      soma += cinza[j * w + i]
      n++
    }
  }
  return n ? soma / n : 0
}

/**
 * Carimba um circulo na mascara. `valor` 1 pinta, 0 apaga. Com `limiar`
 * (pincel inteligente), so muda os pixels cuja intensidade esta perto da
 * referencia (|cinza - ref| <= tolerancia). Devolve a caixa alterada.
 */
export function carimbar(
  m: Mascara,
  w: number,
  h: number,
  cx: number,
  cy: number,
  raio: number,
  valor: 0 | 1,
  limiar?: { cinza: Uint8Array; ref: number; tolerancia: number }
): Caixa {
  const r = Math.max(0.5, raio)
  const x0 = Math.max(0, Math.floor(cx - r))
  const x1 = Math.min(w - 1, Math.ceil(cx + r))
  const y0 = Math.max(0, Math.floor(cy - r))
  const y1 = Math.min(h - 1, Math.ceil(cy + r))
  const r2 = r * r
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx
      if (dx * dx + dy * dy > r2) continue
      const i = y * w + x
      if (limiar && Math.abs(limiar.cinza[i] - limiar.ref) > limiar.tolerancia) continue
      m[i] = valor
    }
  }
  return x1 < x0 || y1 < y0 ? vazia() : { x0, y0, x1, y1 }
}

/** Traço continuo entre dois pontos (carimbos a cada meio raio, sem falhas). */
export function tracar(
  m: Mascara,
  w: number,
  h: number,
  de: { x: number; y: number },
  ate: { x: number; y: number },
  raio: number,
  valor: 0 | 1,
  limiar?: { cinza: Uint8Array; ref: number; tolerancia: number }
): Caixa {
  const dist = Math.hypot(ate.x - de.x, ate.y - de.y)
  const passos = Math.max(1, Math.ceil(dist / Math.max(0.5, raio / 2)))
  let caixa = vazia()
  for (let k = 0; k <= passos; k++) {
    const t = k / passos
    caixa = juntar(caixa, carimbar(m, w, h, de.x + (ate.x - de.x) * t, de.y + (ate.y - de.y) * t, raio, valor, limiar))
  }
  return caixa
}

/**
 * VARINHA MAGICA (crescimento de regiao): a partir do ponto clicado, junta
 * os pixels VIZINHOS com intensidade parecida (|cinza - ref| <= tolerancia).
 * `limite` (fracao da imagem) impede que um clique no fundo pinte tudo.
 * Devolve a regiao (0/1) ou null se passou do limite.
 */
export function crescerRegiao(
  cinza: Uint8Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  tolerancia: number,
  limite = 0.6
): Mascara | null {
  const x = Math.round(sx)
  const y = Math.round(sy)
  if (x < 0 || y < 0 || x >= w || y >= h) return null
  const ref = intensidadeEm(cinza, w, h, x, y)
  const regiao = new Uint8Array(w * h)
  const fila = new Int32Array(w * h)
  const maximo = Math.floor(w * h * limite)
  let ini = 0
  let fim = 0
  const inicio = y * w + x
  regiao[inicio] = 1
  fila[fim++] = inicio
  while (ini < fim) {
    const i = fila[ini++]
    const px = i % w
    const py = (i - px) / w
    const vizinhos = [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1]
    for (const v of vizinhos) {
      if (v < 0 || regiao[v]) continue
      if (Math.abs(cinza[v] - ref) > tolerancia) continue
      regiao[v] = 1
      fila[fim++] = v
      if (fim > maximo) return null
    }
  }
  return regiao
}

/** LACO: preenche o interior de um contorno livre (regra par-impar, linha a linha). */
export function preencherPoligono(w: number, h: number, pontos: { x: number; y: number }[]): Mascara {
  const m = new Uint8Array(w * h)
  if (pontos.length < 3) return m
  const n = pontos.length
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5
    const cortes: number[] = []
    for (let k = 0; k < n; k++) {
      const a = pontos[k]
      const b = pontos[(k + 1) % n]
      if ((a.y <= yc && b.y > yc) || (b.y <= yc && a.y > yc)) {
        cortes.push(a.x + ((yc - a.y) / (b.y - a.y)) * (b.x - a.x))
      }
    }
    cortes.sort((p, q) => p - q)
    for (let k = 0; k + 1 < cortes.length; k += 2) {
      const xa = Math.max(0, Math.ceil(cortes[k] - 0.5))
      const xb = Math.min(w - 1, Math.floor(cortes[k + 1] - 0.5))
      for (let x = xa; x <= xb; x++) m[y * w + x] = 1
    }
  }
  return m
}

/** Junta (valor 1) ou tira (valor 0) uma regiao da mascara. Devolve a caixa alterada. */
export function aplicarRegiao(m: Mascara, regiao: Mascara, w: number, valor: 0 | 1): Caixa {
  let caixa = vazia()
  for (let i = 0; i < regiao.length; i++) {
    if (!regiao[i] || m[i] === valor) continue
    m[i] = valor
    const x = i % w
    const y = (i - x) / w
    caixa = juntar(caixa, { x0: x, y0: y, x1: x, y1: y })
  }
  return caixa
}

/** PREENCHER BURACOS: o que esta cercado pela pintura (sem saida para a borda) passa a ser pintado. */
export function preencherBuracos(m: Mascara, w: number, h: number): Mascara {
  const fora = new Uint8Array(w * h)
  const fila = new Int32Array(w * h)
  let ini = 0
  let fim = 0
  const semear = (i: number) => {
    if (!m[i] && !fora[i]) {
      fora[i] = 1
      fila[fim++] = i
    }
  }
  for (let x = 0; x < w; x++) {
    semear(x)
    semear((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    semear(y * w)
    semear(y * w + w - 1)
  }
  while (ini < fim) {
    const i = fila[ini++]
    const x = i % w
    if (x > 0) semear(i - 1)
    if (x < w - 1) semear(i + 1)
    if (i >= w) semear(i - w)
    if (i < w * (h - 1)) semear(i + w)
  }
  const saida = new Uint8Array(w * h)
  for (let i = 0; i < saida.length; i++) saida[i] = m[i] || !fora[i] ? 1 : 0
  return saida
}

/** SUAVIZAR BORDAS: "maioria" numa janela 3x3 (tira serrilhado e pontinhos soltos), duas passadas. */
export function suavizar(m: Mascara, w: number, h: number, passadas = 2): Mascara {
  let atual = m
  for (let p = 0; p < passadas; p++) {
    const prox = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let soma = 0
        let n = 0
        for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) {
          for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) {
            soma += atual[j * w + i]
            n++
          }
        }
        prox[y * w + x] = soma * 2 > n ? 1 : 0
      }
    }
    atual = prox
  }
  return atual
}

/** Pixel da BORDA da pintura (pintado com algum vizinho nao pintado) - modo "contorno". */
export function ehBorda(m: Mascara, w: number, h: number, i: number): boolean {
  if (!m[i]) return false
  const x = i % w
  const y = (i - x) / w
  return x === 0 || y === 0 || x === w - 1 || y === h - 1 || !m[i - 1] || !m[i + 1] || !m[i - w] || !m[i + w]
}

/** deixa so a borda de uma imagem colorida com fundo transparente (RGBA, muda no lugar) */
export function soABorda(rgba: Uint8ClampedArray, w: number, h: number): void {
  const m = new Uint8Array(w * h)
  for (let i = 0; i < m.length; i++) m[i] = rgba[i * 4 + 3] > 0 ? 1 : 0
  for (let i = 0; i < m.length; i++) rgba[i * 4 + 3] = ehBorda(m, w, h, i) ? 255 : 0
}

export function contar(m: Mascara): number {
  let n = 0
  for (let i = 0; i < m.length; i++) n += m[i]
  return n
}

// ---------------------------------------------------------------------
// MODO "PONTOS NAS EXTREMIDADES" (pedido de 22/10/2026)
// O curador clica pontos na borda da estrutura (em qualquer ordem) e manda
// preencher: os pontos sao ordenados em volta do centro, ligados por uma
// curva suave (spline de Catmull-Rom fechada) e o interior e pintado.
// Opcional: "ajustar a densidade" - dentro desse limite (com uma pequena
// folga), fica so o que tem a densidade da estrutura (limiar de Otsu),
// e a parte ligada ao interior da curva. Referencia de mercado: anotacao
// por pontos extremos (DEXTR, ferramentas de anotacao para IA) e limiar
// automatico de Otsu (3D Slicer, ImageJ).
// ---------------------------------------------------------------------

export interface Pt {
  x: number
  y: number
}

/** Ordena os pontos em volta do centro (o curador pode clicar em qualquer ordem). */
export function ordenarEmVolta<P extends Pt>(pontos: P[]): P[] {
  if (pontos.length < 3) return [...pontos]
  const cx = pontos.reduce((s, p) => s + p.x, 0) / pontos.length
  const cy = pontos.reduce((s, p) => s + p.y, 0) / pontos.length
  return [...pontos].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
}

const lado = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
/** os segmentos ab e cd se cruzam ou se encostam? */
function seCruzam(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const [l1, l2, l3, l4] = [lado(a, b, c), lado(a, b, d), lado(c, d, a), lado(c, d, b)]
  if (l1 !== l2 && l3 !== l4) return true
  const nele = (p: Pt, q: Pt, r: Pt) => Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y)
  return (l1 === 0 && nele(a, b, c)) || (l2 === 0 && nele(a, b, d)) || (l3 === 0 && nele(c, d, a)) || (l4 === 0 && nele(c, d, b))
}

/** ligar os pontos nesta ordem, e o ultimo no primeiro, da um contorno que nao cruza a si mesmo? */
function semCruzamento(pontos: Pt[]): boolean {
  const n = pontos.length
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue // vizinhos: dividem um ponto
    if (seCruzam(pontos[i], pontos[i + 1], pontos[j], pontos[(j + 1) % n])) return false
  }
  return true
}

/**
 * O contorno dos pontos marcados (RDX-175). Quem contorna em ordem tem a ordem respeitada, tambem
 * com curva para dentro. So quando ela se cruza (pontos clicados fora de ordem) vale a volta em
 * torno do centro, que nao sabe desenhar concavidade.
 */
export const emOrdem = <P extends Pt>(pontos: P[]): P[] => (semCruzamento(pontos) ? pontos : ordenarEmVolta(pontos))
export const contornoDosPontos = (pontos: Pt[]): Pt[] => curvaSuave(emOrdem(pontos))

/** Um ponto a mais num contorno pronto entra no trecho mais perto dele; no fim da fila, cortaria a figura. */
export function inserirNoContorno<P extends Pt>(pontos: P[], novo: P): P[] {
  const lista = [...emOrdem(pontos)]
  const longe = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
  const desvio = (i: number) => { const [a, b] = [lista[i], lista[(i + 1) % lista.length]]; return longe(a, novo) + longe(novo, b) - longe(a, b) }
  let melhor = 0
  for (let i = 1; i < lista.length; i++) if (desvio(i) < desvio(melhor)) melhor = i
  lista.splice(melhor + 1, 0, novo)
  return lista
}

/** Curva fechada e suave passando por todos os pontos (Catmull-Rom). */
export function curvaSuave(pontos: Pt[], porTrecho = 16): Pt[] {
  const n = pontos.length
  if (n < 3) return [...pontos]
  const saida: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p0 = pontos[(i - 1 + n) % n]
    const p1 = pontos[i]
    const p2 = pontos[(i + 1) % n]
    const p3 = pontos[(i + 2) % n]
    for (let k = 0; k < porTrecho; k++) {
      const t = k / porTrecho
      const t2 = t * t
      const t3 = t2 * t
      saida.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      })
    }
  }
  return saida
}

/** Limiar de Otsu: o valor que melhor separa os tons em dois grupos. */
export function limiarOtsu(valores: number[]): number {
  const hist = new Array(256).fill(0)
  for (const v of valores) hist[v]++
  const total = valores.length
  let somaTotal = 0
  for (let i = 0; i < 256; i++) somaTotal += i * hist[i]
  let somaFundo = 0
  let pesoFundo = 0
  let melhor = 0
  let limiar = 127
  for (let i = 0; i < 256; i++) {
    pesoFundo += hist[i]
    if (!pesoFundo) continue
    const pesoFrente = total - pesoFundo
    if (!pesoFrente) break
    somaFundo += i * hist[i]
    const mFundo = somaFundo / pesoFundo
    const mFrente = (somaTotal - somaFundo) / pesoFrente
    const entre = pesoFundo * pesoFrente * (mFundo - mFrente) ** 2
    if (entre > melhor) {
      melhor = entre
      limiar = i
    }
  }
  return limiar
}

/** Dilata (engorda) a mascara em `r` pixels - janela quadrada, em duas passadas. */
export function dilatar(m: Mascara, w: number, h: number, r: number): Mascara {
  if (r <= 0) return new Uint8Array(m)
  const tmp = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r) && !v; i++) v = m[y * w + i]
      tmp[y * w + x] = v
    }
  }
  const saida = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r) && !v; j++) v = tmp[j * w + x]
      saida[y * w + x] = v
    }
  }
  return saida
}

/**
 * Preenche a estrutura limitada pelos pontos. Com `ajustar`, a pintura
 * "gruda" na borda real da estrutura (densidade), sem passar da curva
 * (mais uma folga de ~2% do tamanho da estrutura).
 */
export function preencherPorPontos(cinza: Uint8Array, w: number, h: number, pontos: Pt[], ajustar: boolean): Mascara {
  const curva = contornoDosPontos(pontos)
  const dentro = preencherPoligono(w, h, curva)
  if (!ajustar || contar(dentro) < 20) return dentro
  // ------------------------------------------------------------------
  // "Ajustar à densidade" (reescrito em 22/12/2026).
  // Regras do Luciano, a partir do teste real:
  //  1) NUNCA pintar fora da curva marcada — o resultado é sempre ⊆ `dentro`.
  //  2) Preencher a estrutura INTEIRA (inclusive canal/polpa, que são escuros):
  //     o ajuste só APARA o fundo que encostou na borda (quando um ponto pegou
  //     um pedaço de osso/vizinho), preservando os bolsões internos.
  // Antes, a versão antiga: (a) criava uma folga de 2% PARA FORA e deixava a
  // tinta escapar para o dente vizinho; e (b) pintava só os pixels do tom da
  // estrutura, abrindo "mordidas" no interior escuro. Os dois defeitos sumem
  // aparando apenas o fundo ligado à borda, sem sair da curva.
  // ------------------------------------------------------------------
  // limiar de Otsu só com os tons DENTRO da curva (não olhamos para fora)
  const tons: number[] = []
  for (let i = 0; i < dentro.length; i++) if (dentro[i]) tons.push(cinza[i])
  const limiar = limiarOtsu(tons)
  // a estrutura é o grupo (claro ou escuro) que domina DENTRO da curva
  let claros = 0
  let n = 0
  for (let i = 0; i < dentro.length; i++) {
    if (!dentro[i]) continue
    n++
    if (cinza[i] > limiar) claros++
  }
  const estruturaClara = claros * 2 >= n
  // "fundo" DENTRO da curva: pixels do lado OPOSTO ao da estrutura
  const fundo = new Uint8Array(w * h)
  for (let i = 0; i < dentro.length; i++) if (dentro[i] && (cinza[i] > limiar) !== estruturaClara) fundo[i] = 1
  // flood do fundo a partir da BORDA da curva: só o fundo encostado na borda
  // (rim) é removido; o fundo interno (canal/polpa) fica.
  const rim = new Uint8Array(w * h)
  const fila = new Int32Array(w * h)
  let fim = 0
  for (let i = 0; i < dentro.length; i++) {
    if (fundo[i] && ehBorda(dentro, w, h, i)) {
      rim[i] = 1
      fila[fim++] = i
    }
  }
  let ini = 0
  while (ini < fim) {
    const i = fila[ini++]
    const x = i % w
    const viz = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1]
    for (const v of viz) {
      if (v >= 0 && fundo[v] && !rim[v]) {
        rim[v] = 1
        fila[fim++] = v
      }
    }
  }
  const resultado = new Uint8Array(w * h)
  for (let i = 0; i < dentro.length; i++) resultado[i] = dentro[i] && !rim[i] ? 1 : 0
  const suave = suavizar(preencherBuracos(resultado, w, h), w, h, 1)
  // segurança: se o ajuste "comeu" demais (ex.: dente escuro mal separado do
  // fundo), fica a curva cheia, que é o que o curador marcou.
  return contar(suave) < contar(dentro) * 0.3 ? dentro : suave
}

/** Componente ligado (4 vizinhos) de `m` que mais se sobrepoe a `referencia`. */
export function maiorComponenteDentro(m: Mascara, referencia: Mascara, w: number, h: number): Mascara {
  const rotulo = new Int32Array(w * h)
  const fila = new Int32Array(w * h)
  let atual = 0
  let melhor = 0
  let melhorSobreposicao = -1
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || rotulo[s]) continue
    atual++
    let ini = 0
    let fim = 0
    let sobreposicao = 0
    rotulo[s] = atual
    fila[fim++] = s
    while (ini < fim) {
      const i = fila[ini++]
      if (referencia[i]) sobreposicao++
      const x = i % w
      const viz = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1]
      for (const v of viz) {
        if (v >= 0 && m[v] && !rotulo[v]) {
          rotulo[v] = atual
          fila[fim++] = v
        }
      }
    }
    if (sobreposicao > melhorSobreposicao) {
      melhorSobreposicao = sobreposicao
      melhor = atual
    }
  }
  const saida = new Uint8Array(w * h)
  if (!melhor) return saida
  for (let i = 0; i < saida.length; i++) if (rotulo[i] === melhor) saida[i] = 1
  return saida
}

// ---------------------------------------------------------------------------
// SEMENTES (Fatia 3, 21/12/2026): segmentacao assistida por GrowCut 2D.
// O usuario marca pontos DENTRO (verde) e FORA (vermelho) da estrutura; o
// GrowCut cresce a regiao a partir dos pontos de dentro, seguindo os tons de
// cinza, barrado pelos pontos de fora. Autômato celular simples (sem lib
// pesada): cada pixel e "atacado" pelos vizinhos; a forca do ataque cai com a
// diferenca de tom. Roda no navegador, sobre a imagem de cinza do corte (o
// mesmo `cinza` que a varinha e o pincel inteligente ja usam). Funcao pura.
export interface SementeGrowCut {
  x: number
  y: number
  /** true = semente DENTRO da estrutura; false = semente FORA (fundo/barreira) */
  dentro: boolean
}

// rotulos internos do GrowCut
const _DENTRO = 1
const _FORA = 2

/**
 * GrowCut 2D. Devolve a mascara (1 = dentro da estrutura) do tamanho w*h.
 * Para ser rapido, so processa uma CAIXA em volta das sementes (+ margem), e o
 * numero de passadas limita o quanto a regiao cresce (evita vazar sem controle).
 * - raio: tamanho do carimbo de cada semente (px). Padrao 2.
 * - iteracoes: passadas do automato. Padrao: ~ a diagonal da caixa (o bastante
 *   para preencher a caixa), com um teto para o custo.
 */
export function growCut(
  cinza: Uint8Array,
  w: number,
  h: number,
  sementes: SementeGrowCut[],
  opc: { raio?: number; iteracoes?: number } = {},
): Mascara {
  const saida = new Uint8Array(w * h)
  const dentros = sementes.filter((s) => s.dentro)
  if (dentros.length === 0) return saida // sem ponto de dentro nao ha o que crescer

  const raio = Math.max(0, Math.round(opc.raio ?? 2))
  // caixa em volta das sementes + margem (quanto a regiao pode crescer alem delas)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of sementes) {
    x0 = Math.min(x0, s.x)
    y0 = Math.min(y0, s.y)
    x1 = Math.max(x1, s.x)
    y1 = Math.max(y1, s.y)
  }
  const margem = Math.max(24, Math.round(Math.max(x1 - x0, y1 - y0)))
  const cx0 = Math.max(0, Math.floor(x0 - margem))
  const cy0 = Math.max(0, Math.floor(y0 - margem))
  const cx1 = Math.min(w, Math.ceil(x1 + margem) + 1)
  const cy1 = Math.min(h, Math.ceil(y1 + margem) + 1)
  const bw = cx1 - cx0
  const bh = cy1 - cy0
  if (bw < 1 || bh < 1) return saida

  // rotulo (0 = indefinido, 1 = dentro, 2 = fora) e forca (0..1), em coords locais
  const rotulo = new Uint8Array(bw * bh)
  const forca = new Float32Array(bw * bh)
  const carimbarSemente = (s: SementeGrowCut) => {
    const r = s.dentro ? _DENTRO : _FORA
    const cxx = Math.round(s.x) - cx0
    const cyy = Math.round(s.y) - cy0
    for (let j = Math.max(0, cyy - raio); j <= Math.min(bh - 1, cyy + raio); j++) {
      for (let i = Math.max(0, cxx - raio); i <= Math.min(bw - 1, cxx + raio); i++) {
        const k = j * bw + i
        rotulo[k] = r
        forca[k] = 1
      }
    }
  }
  for (const s of sementes) carimbarSemente(s)

  const iteracoes = Math.max(1, Math.min(opc.iteracoes ?? Math.round(Math.hypot(bw, bh)), 600))
  const viz = [-1, 1, -bw, bw, -bw - 1, -bw + 1, bw - 1, bw + 1]
  /** o vizinho n do ponto k, ou -1 fora da caixa */
  const vizinho = (k: number, x: number, n: number) => {
    // evita atravessar a borda da caixa na horizontal
    if ((x === 0 && (n === 0 || n === 4 || n === 6)) || (x === bw - 1 && (n === 1 || n === 5 || n === 7))) return -1
    const kv = k + viz[n]
    return kv < 0 || kv >= bw * bh ? -1 : kv
  }
  const tom = new Uint8Array(bw * bh)
  for (let y = 0; y < bh; y++) tom.set(cinza.subarray((y + cy0) * w + cx0, (y + cy0) * w + cx0 + bw), y * bw)

  // SO A FRENTE (RDX-029): um ponto so pode mudar se um vizinho mudou na passada
  // anterior, entao basta olhar em volta dos que mudaram. O resultado e igual ao
  // de olhar a caixa inteira a cada passada, e muito mais rapido.
  let mudaram: number[] = []
  for (let k = 0; k < rotulo.length; k++) if (rotulo[k]) mudaram.push(k)
  const visto = new Uint16Array(bw * bh) // em qual passada o ponto ja foi olhado
  for (let it = 1; it <= iteracoes && mudaram.length; it++) {
    const pontos: number[] = []
    const rotulos: number[] = []
    const forcas: number[] = []
    for (const m of mudaram) {
      const xm = m % bw
      for (let q = 0; q < 8; q++) {
        const k = vizinho(m, xm, q)
        if (k < 0 || visto[k] === it) continue
        visto[k] = it
        const x = k % bw
        let melhorR = rotulo[k]
        let melhorF = forca[k]
        for (let n = 0; n < 8; n++) {
          const kv = vizinho(k, x, n)
          if (kv < 0 || rotulo[kv] === 0) continue
          const ataque = forca[kv] * (1 - Math.abs(tom[k] - tom[kv]) / 255)
          if (ataque > melhorF) {
            melhorF = ataque
            melhorR = rotulo[kv]
          }
        }
        // a forca e guardada com menos casas: comparar ja arredondada
        if (melhorR !== rotulo[k] || Math.fround(melhorF) !== forca[k]) {
          pontos.push(k)
          rotulos.push(melhorR)
          forcas.push(melhorF)
        }
      }
    }
    // todos mudam juntos, no fim da passada
    for (let i = 0; i < pontos.length; i++) {
      rotulo[pontos[i]] = rotulos[i]
      forca[pontos[i]] = forcas[i]
    }
    mudaram = pontos
  }

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (rotulo[y * bw + x] === _DENTRO) saida[(y + cy0) * w + (x + cx0)] = 1
    }
  }
  return saida
}

/** Quantos pixels a borda pode andar de um corte para o vizinho. */
const PASSO_DA_BORDA = 2
/** Contraste minimo (tons, de 0 a 255) para dizer que a estrutura acabou. */
const CONTRASTE_MINIMO = 15

/** quanto a pintura se destaca do anel em volta dela (positivo = mais clara) */
function contraste(cinza: Uint8Array, m: Mascara, w: number, h: number): number {
  const anel = dilatar(m, w, h, PASSO_DA_BORDA + 1)
  let [dentro, nd, fora, nf] = [0, 0, 0, 0]
  for (let i = 0; i < m.length; i++) {
    if (m[i]) { dentro += cinza[i]; nd++ } else if (anel[i]) { fora += cinza[i]; nf++ }
  }
  return nd && nf ? dentro / nd - fora / nf : 0
}

/** Encolhe a mascara em `r` pixels (fora da imagem nao conta como fora da pintura). */
const encolher = (m: Mascara, w: number, h: number, r: number): Mascara =>
  dilatar(m.map((v) => 1 - v), w, h, r).map((v) => 1 - v)

/**
 * O que certamente continua dentro no corte vizinho, e as partes finas. Encolher
 * a pintura toda faria sumir um canal pintado junto com uma parte larga: onde ela
 * e fina, encolhe menos, ou nada.
 */
function miolo(m: Mascara, w: number, h: number): { dentro: Mascara; finas: Mascara } {
  const dentro = encolher(m, w, h, PASSO_DA_BORDA)
  const finas = new Uint8Array(m.length)
  for (let r = PASSO_DA_BORDA; r > 0; r--) {
    const cobre = dilatar(encolher(m, w, h, r), w, h, r) // o que e largo o bastante para encolher r
    const sobra = semPontinhos(m.map((v, i) => (v && !cobre[i] ? 1 : 0)), w, h, 4 * r)
    const menor = r > 1 ? encolher(m, w, h, r - 1) : m
    for (let i = 0; i < m.length; i++) {
      if (!sobra[i]) continue
      finas[i] = 1
      if (menor[i]) dentro[i] = 1
    }
  }
  return { dentro, finas }
}

/** Tira os pedacos ligados (8 vizinhos) com menos de `minimo` pixels. */
function semPontinhos(m: Mascara, w: number, h: number, minimo: number): Mascara {
  const saida = new Uint8Array(m)
  const visto = new Uint8Array(m.length)
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue
    const pedaco = [s]
    visto[s] = 1
    for (let q = 0; q < pedaco.length; q++) {
      const x = pedaco[q] % w
      const y = (pedaco[q] - x) / w
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) {
        const v = j * w + k
        if (m[v] && !visto[v]) { visto[v] = 1; pedaco.push(v) }
      }
    }
    if (pedaco.length < minimo) for (const i of pedaco) saida[i] = 0
  }
  return saida
}

/** Quantos pixels a estrutura inteira pode andar de um corte para o vizinho. */
const ANDAR_MAXIMO = 3
/** Pontos comparados em cada posicao: o bastante para decidir, sem pesar na estrutura grande. */
const PONTOS_COMPARADOS = 20_000

/**
 * Para que lado a estrutura andou de um corte para o vizinho (RDX-085). Compara o
 * desenho dos dois cortes (correlacao, que nao muda com o brilho nem com o
 * contraste) na pintura e na borda dela, em cada posicao possivel. Mais longe, um
 * osso que anda ao lado levaria junto a estrutura parada. Sem desenho parecido,
 * ou sem ganho claro sobre ficar parado, responde [0, 0].
 */
function andou(origem: Uint8Array, m: Mascara, vizinho: Uint8Array, w: number, h: number): [number, number] {
  const perto = dilatar(m, w, h, 1)
  const pontos: number[] = []
  for (let i = 0; i < perto.length; i++) {
    const x = i % w
    const y = (i - x) / w
    // so os que continuam na imagem em todas as posicoes: a conta e sempre sobre os mesmos
    if (perto[i] && x >= ANDAR_MAXIMO && y >= ANDAR_MAXIMO && x < w - ANDAR_MAXIMO && y < h - ANDAR_MAXIMO) pontos.push(i)
  }
  const salto = Math.max(1, Math.ceil(pontos.length / PONTOS_COMPARADOS))
  const parecido = (dx: number, dy: number): number => {
    let [n, a, b, aa, bb, ab] = [0, 0, 0, 0, 0, 0]
    for (let p = 0; p < pontos.length; p += salto) {
      const u = origem[pontos[p]]
      const v = vizinho[pontos[p] + dy * w + dx]
      n++; a += u; b += v; aa += u * u; bb += v * v; ab += u * v
    }
    const variacao = (n * aa - a * a) * (n * bb - b * b)
    return variacao > 0 ? (n * ab - a * b) / Math.sqrt(variacao) : 0
  }
  const parada = parecido(0, 0)
  let [melhor, onde]: [number, [number, number]] = [Math.max(0.6, parada + 0.01), [0, 0]]
  for (let dy = -ANDAR_MAXIMO; dy <= ANDAR_MAXIMO; dy++) {
    for (let dx = -ANDAR_MAXIMO; dx <= ANDAR_MAXIMO; dx++) {
      const r = parecido(dx, dy)
      if (r > melhor) [melhor, onde] = [r, [dx, dy]]
    }
  }
  return onde
}

/** A mesma pintura, `dx` e `dy` pixels adiante. O que sai da imagem se perde. */
function deslocar(m: Mascara, w: number, h: number, dx: number, dy: number): Mascara {
  if (!dx && !dy) return m
  const saida = new Uint8Array(m.length)
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) {
    for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) saida[(y + dy) * w + x + dx] = m[y * w + x]
  }
  return saida
}

/**
 * LEVAR A PINTURA AO CORTE VIZINHO (N2-04 / RDX-027, 23/12/2026).
 * De um corte para o outro a estrutura quase nao muda. Entao o miolo da pintura
 * continua dentro, o que esta longe dela continua fora, e so uma faixa estreita
 * em volta da borda e decidida pela imagem do vizinho, com a regra do GrowCut:
 * cada pixel fica com o lado de tom mais parecido. Onde nao ha contraste (dente
 * encostado no osso ou na gengiva), a borda fica perto de onde estava.
 * Antes, sementes espalhadas de 8 em 8 pixels deixavam a borda serrilhada e a
 * pintura invadia a gengiva.
 *
 * Primeiro a pintura acompanha a estrutura inteira, se ela andou (dente inclinado).
 * Sem isso, a borda tinha de percorrer a distancia toda, e no dente encostado em
 * outro a diferenca ficava dentro do vizinho, um pouco mais a cada corte (RDX-085).
 *
 * Devolve null quando a estrutura acabou: no vizinho, o lugar dela ja tem o tom
 * de fora. Funcao pura.
 */
export function levarAoVizinho(origem: Uint8Array, m: Mascara, vizinho: Uint8Array, w: number, h: number): Mascara | null {
  const partida = deslocar(m, w, h, ...andou(origem, m, vizinho, w, h))
  const pronta = ajustarBorda(vizinho, partida, w, h)
  const antes = contraste(origem, m, w, h)
  // O contraste e medido dentro de cada corte, nunca de um para o outro: o axial
  // e clareado corte a corte, e o osso fica mais claro onde o dente acaba.
  if (Math.abs(antes) >= CONTRASTE_MINIMO && contraste(vizinho, pronta, w, h) / antes < 0.25) {
    // acabou, ou cresceu mais do que a borda anda? Comecando de fora, so a que
    // cresceu encontra uma borda com o destaque que tinha
    const maior = ajustarBorda(vizinho, dilatar(partida, w, h, 2 * PASSO_DA_BORDA), w, h)
    return contraste(vizinho, maior, w, h) / antes >= 0.6 ? maior : null
  }
  return contar(pronta) > 0 ? pronta : null
}

/** A borda anda ate PASSO_DA_BORDA pixels, para onde o tom muda. */
function ajustarBorda(vizinho: Uint8Array, m: Mascara, w: number, h: number): Mascara {
  const { dentro, finas } = miolo(m, w, h)
  const engordada = dilatar(m, w, h, PASSO_DA_BORDA)

  const lado = new Uint8Array(m.length) // 0 = a decidir
  const forca = new Float32Array(m.length)
  const faixa: number[] = []
  for (let i = 0; i < m.length; i++) {
    if (dentro[i]) lado[i] = _DENTRO
    else if (!engordada[i]) lado[i] = _FORA
    else { faixa.push(i); continue }
    forca[i] = 1
  }
  for (let mudou = true, passadas = 0; mudou && passadas < 100; passadas++) {
    mudou = false
    const novos: [number, number, number][] = []
    for (const i of faixa) {
      const x = i % w
      const y = (i - x) / w
      let [melhorLado, melhorForca] = [lado[i], forca[i]]
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) {
        for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) {
          const v = j * w + k
          const ataque = forca[v] * (1 - Math.abs(vizinho[i] - vizinho[v]) / 255)
          if (lado[v] && ataque > melhorForca) [melhorLado, melhorForca] = [lado[v], ataque]
        }
      }
      if (melhorForca !== forca[i]) novos.push([i, melhorLado, melhorForca])
    }
    // todos mudam juntos: a ordem dos pixels nao puxa a borda para um lado
    for (const [i, l, f] of novos) { lado[i] = l; forca[i] = f; mudou = true }
  }
  const levada = new Uint8Array(m.length)
  for (let i = 0; i < m.length; i++) levada[i] = lado[i] === _DENTRO ? 1 : 0
  // alisar tira pontas, mas comeria as partes finas
  const pertoDasFinas = dilatar(finas, w, h, 1)
  return suavizar(levada, w, h, 1).map((v, i) => (pertoDasFinas[i] ? levada[i] : v))
}
