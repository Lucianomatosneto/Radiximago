// PROPAGAR AOS CORTES VIZINHOS (N2-04 / RDX-027, 23/12/2026):
// frontend/src/lib/pinturaAlgoritmos.ts, levarAoVizinho.
// Meta do Luciano: coincidencia (Dice) de 0,90 ou mais em cada corte propagado.
// Imagens artificiais: a esfera e o cilindro do exame sintetico (raio de 8 mm,
// voxel de 0,5 mm) e um "dente" inclinado, com esmalte, polpa, osso e gengiva.
import { describe, expect, it } from 'vitest'
import { contar, levarAoVizinho, type Mascara } from '../../../../frontend/src/lib/pinturaAlgoritmos'

const N = 120
type Corte = { cinza: Uint8Array; certo: Mascara }
let semente = 1
const acaso = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647 }
const ruido = (desvio: number) => desvio * Math.sqrt(-2 * Math.log(acaso() + 1e-9)) * Math.cos(2 * Math.PI * acaso())

function desenhar(tom: (x: number, y: number) => [tom: number, dentro: boolean], desvio = 0, brilho = 1): Corte {
  const cinza = new Uint8Array(N * N)
  const certo = new Uint8Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [t, dentro] = tom(x, y)
    cinza[y * N + x] = Math.max(0, Math.min(255, (t + ruido(desvio)) * brilho))
    certo[y * N + x] = dentro ? 1 : 0
  }
  return { cinza, certo }
}
const dice = (a: Mascara, b: Mascara) => (2 * a.reduce((n, v, i) => n + (v & b[i]), 0)) / (contar(a) + contar(b))
/** leva de um em um, como a tela, e devolve o Dice de cada vizinho */
function propagar(corte: (z: number) => Corte, sentido: number, n = 2): number[] {
  let base = corte(0)
  return Array.from({ length: n }, (_, i) => {
    const v = corte(sentido * (i + 1))
    const levada = levarAoVizinho(base.cinza, base.certo, v.cinza, N, N)
    base = { cinza: v.cinza, certo: levada ?? new Uint8Array(N * N) }
    return dice(base.certo, v.certo)
  })
}
const esfera = (z0: number) => (z: number) => desenhar((x, y) => ((x - 40) ** 2 + (y - 40) ** 2 + (z0 + z) ** 2 <= 16 ** 2 ? [200, true] : [0, false]))
const cilindro = () => desenhar((x, y) => ((x - 88) ** 2 + (y - 84) ** 2 <= 16 ** 2 ? [150, true] : [0, false]))
const dente = (desvio: number, inclinacao: number) => (z: number) =>
  desenhar((x, y) => {
    const [cx, cy] = [60 + inclinacao * z, 60 - 0.3 * z]
    const raio = (11 - 0.25 * z) * (1 + 0.12 * Math.cos(2 * Math.atan2(y - cy, x - cx)))
    const d = Math.hypot(x - cx, y - cy)
    if (d <= raio) return [d < 0.22 * raio ? 90 : d > 0.8 * raio && y < cy ? 235 : 170, true]
    return [y > cy + 2 ? 130 : 70, false]
  }, desvio, 1 + 0.02 * z)

/** Dois dentes (esmalte, dentina, polpa) quase encostados; `anda` = pixels por corte, os dois juntos. */
function vizinhos(z: number, folga: number, anda: number, desvio: number) {
  const distancia = (x: number, y: number, cx: number) => Math.hypot(x - cx, y - 60) - 16 * (1 + 0.08 * Math.cos(4 * Math.atan2(y - 60, x - cx)))
  const [a, b] = [42 + anda * z, 42 + anda * z + 32 + folga]
  const aoLado = new Uint8Array(N * N)
  const corte = desenhar((x, y) => {
    let tom = 0
    // meio ponto para cada lado: a borda fica com tom intermediario, como na tomografia
    for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const d = Math.min(distancia(x + i, y + j, a), distancia(x + i, y + j, b))
      tom += d > 0 ? 70 : d > -4 ? 230 : d < -12 ? 100 : 175
    }
    const [da, db] = [distancia(x, y, a), distancia(x, y, b)]
    aoLado[y * N + x] = db <= 0 && db < da ? 1 : 0
    return [tom / 4, da <= 0 && da <= db]
  }, desvio)
  return { ...corte, aoLado }
}

describe('levarAoVizinho', () => {
  // RDX-085: no teste do Luciano, uma ponta avancou para o dente ao lado. Antes da
  // correcao, a pintura entrava no vizinho um pouco mais a cada corte
  it.each([1, 2, 3].flatMap((folga) => [-1.5, -1, 0, 1, 1.5].map((anda) => [folga, anda])))('dente quase encostado em outro (folga %f, anda %f por corte): não passa para o vizinho', (folga, anda) => {
    for (const desvio of [4, 10, 18]) {
      semente = 5
      let base: Corte = vizinhos(0, folga, anda, desvio)
      for (let z = 1; z <= 4; z++) {
        const v = vizinhos(z, folga, anda, desvio)
        const levada = levarAoVizinho(base.cinza, base.certo, v.cinza, N, N)!
        const invadiu = levada.reduce((n, p, i) => n + (p & v.aoLado[i]), 0)
        expect(invadiu, `corte ${z}, ruído ${desvio}: pixels no dente ao lado`).toBeLessThanOrEqual(0.02 * contar(v.certo))
        expect(dice(levada, v.certo), `corte ${z}, ruído ${desvio}`).toBeGreaterThanOrEqual(0.9)
        base = { cinza: v.cinza, certo: levada }
      }
    }
  })

  // achado da revisao do PR 717: comparando 3 pixels em volta, o osso que se afastava
  // levava a pintura com ele, ou a estrutura era dada como terminada
  it.each([8, 11].flatMap((raio) => [0.5, 1, 2].map((anda) => [raio, anda])))('estrutura parada (raio %i) e osso ao lado que se afasta %f por corte: a pintura não vai atrás do osso', (raio, anda) => {
    const corte = (z: number) => desenhar((x, y) => {
      const doOsso = x - (60 + raio + 2 + anda * z)
      if (Math.hypot(x - 60, y - 60) <= raio) return [105, true]
      return [doOsso >= 0 && doOsso < 6 ? 235 : 80, false]
    }, 10)
    for (let s = 1; s <= 8; s++) {
      semente = s
      let base = corte(0)
      for (let z = 1; z <= 2; z++) {
        const v = corte(z)
        const levada = levarAoVizinho(base.cinza, base.certo, v.cinza, N, N)
        expect(levada && dice(levada, v.certo), `corte ${z}, semente ${s}`).toBeGreaterThanOrEqual(0.9)
        base = { cinza: v.cinza, certo: levada! }
      }
    }
  })

  it('esfera e cilindro do exame sintético: 0,90 ou mais em cada corte, inclusive perto do fim da esfera', () => {
    for (let z0 = -13; z0 <= 13; z0++) for (const sentido of [-1, 1]) {
      const n = Math.abs(z0 + 2 * sentido) <= 14 ? 2 : 1
      for (const d of propagar(esfera(z0), sentido, n)) expect(d, `corte ${z0}, sentido ${sentido}`).toBeGreaterThanOrEqual(0.9)
    }
    for (const d of propagar(cilindro, 1)) expect(d).toBeGreaterThanOrEqual(0.99)
  })

  it.each([[0, 0.6], [6, 0.6], [12, 0.6], [12, 1.2], [20, 0.6]])('dente com polpa, encostado no osso: ruído %i, inclinação %f', (desvio, inclinacao) => {
    semente = 7
    for (const sentido of [-1, 1]) for (const d of propagar(dente(desvio, inclinacao), sentido)) expect(d).toBeGreaterThanOrEqual(0.9)
  })

  it('sem contraste nenhum, fica onde estava', () => {
    const { certo } = cilindro()
    const liso = new Uint8Array(N * N).fill(120)
    expect(dice(levarAoVizinho(liso, certo, liso, N, N)!, certo)).toBeGreaterThanOrEqual(0.95)
  })

  it('a estrutura acabou: não inventa pintura', () => {
    const { cinza, certo } = cilindro()
    expect(levarAoVizinho(cinza, certo, new Uint8Array(N * N), N, N)).toBeNull()
    // sumiu dentro do osso: o lugar tem o mesmo tom de fora, com ruido
    const osso = desenhar(() => [60, false], 8).cinza
    expect(levarAoVizinho(cinza, certo, osso, N, N)).toBeNull()
  })

  // o servidor clareia cada axial pelos proprios tons (percentis 1 e 99,7): sem o
  // dente, o osso passa a ser o mais claro
  it.each([['no osso', 150, 150], ['no osso denso', 180, 180], ['entre osso e gengiva', 150, 70]])('o dente acaba %s e o corte seguinte é mais claro: não inventa pintura', (_onde, deBaixo, deCima) => {
    semente = 11
    const corte = (comDente: boolean) => desenhar((x, y) => (comDente && Math.hypot(x - 60, y - 60) <= 11 ? [215, true] : x < 12 ? [0, false] : [y > 60 ? deBaixo : deCima, false]), 6, comDente ? 1 : 235 / Math.max(deBaixo, deCima))
    const [com, sem] = [corte(true), corte(false)]
    expect(levarAoVizinho(com.cinza, com.certo, sem.cinza, N, N)).toBeNull()
  })

  it('estrutura fina (canal de 3 pixels) não some', () => {
    const canal = (x0: number) => desenhar((x, y) => (Math.abs(x - x0) <= 1 && y > 30 && y < 90 ? [40, true] : [170, false]), 5)
    const [a, b] = [canal(60), canal(60)]
    expect(dice(levarAoVizinho(a.cinza, a.certo, b.cinza, N, N)!, b.certo)).toBeGreaterThanOrEqual(0.9)
  })

  it.each([2, 3, 4])('canal de %i pixels pintado junto com uma parte larga não some, separado ou ligado a ela', (largura) => {
    semente = 3
    const separado = () => desenhar((x, y) => (Math.hypot(x - 40, y - 60) <= 10 || (x >= 80 && x < 80 + largura && y > 30 && y < 90) ? [180, true] : [70, false]), 12)
    const ligado = () => desenhar((x, y) => (Math.hypot(x - 40, y - 60) <= 10 || (y >= 60 && y < 60 + largura && x >= 40 && x < 100) ? [180, true] : [70, false]), 12)
    for (const corte of [separado, ligado]) {
      let base = corte()
      for (let i = 0; i < 2; i++) {
        const v = corte()
        const levada = levarAoVizinho(base.cinza, base.certo, v.cinza, N, N)!
        const soCanal = (m: Mascara) => m.map((p, k) => (k % N >= 54 ? p : 0))
        expect(dice(soCanal(levada), soCanal(v.certo))).toBeGreaterThanOrEqual(0.9)
        base = { cinza: v.cinza, certo: levada }
      }
    }
  })

  it('estrutura que cresce depressa continua sendo levada, e não dada como terminada', () => {
    const disco = (r: number) => desenhar((x, y) => (Math.hypot(x - 60, y - 60) <= r ? [180, true] : [70, false]), 8)
    for (const passo of [3, 4]) {
      const levada = levarAoVizinho(disco(20).cinza, disco(20).certo, disco(20 + passo).cinza, N, N)
      expect(levada && dice(levada, disco(20 + passo).certo), `${passo} pixels por corte`).toBeGreaterThanOrEqual(0.85)
    }
  })

  it('estrutura grande, na borda da imagem, não trava a tela', () => {
    const L = 1024
    const m = new Uint8Array(L * L)
    for (let y = 0; y < 700; y++) m.fill(1, y * L, y * L + 900)
    const cinza = Uint8Array.from(m, (v) => (v ? 180 : 40))
    const inicio = performance.now()
    const levada = levarAoVizinho(cinza, m, cinza, L, L)!
    // o metodo antigo levava de 14 a 39 s; no GitHub este ja levou de 3,2 a 4,5 s (RDX-020)
    expect(performance.now() - inicio).toBeLessThan(8000)
    expect(dice(levada, m)).toBeGreaterThanOrEqual(0.999)
  })
})
