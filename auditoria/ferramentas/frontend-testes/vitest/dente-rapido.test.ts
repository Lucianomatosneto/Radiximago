// DENTE RAPIDO (RDX-177): o dente inteiro a partir de 6 pontos e da linha escudo.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { calcularDente, caixaDoDente, type MarcasDoDente, type PedidoDente, type RegiaoDoDente } from '../../../../frontend/src/lib/denteRapido'
import { calcularDenteEmSegundoPlano } from '../../../../frontend/src/lib/sementesEmSegundoPlano'
import { tuboNoCorte, type Tubo } from '../../../../frontend/src/lib/linhaEscudo'
import type { Caixa3d, Tamanho3d } from '../../../../frontend/src/lib/sementes3d'
import { arcada, DENTES, EXAME, MM, voxel } from './apoio-arcada-sintetica'
import { boca, FORMAS, ladosNoMesmoCorte, TIPOS, type Boca, type Osso, type TipoDeDente } from './apoio-dentes-rapidos'

type Exame = Pick<Boca, 'valores' | 'certo' | 'exame' | 'espacamento' | 'marcas' | 'tubo'>
const copiar = <T extends Float32Array | Uint8Array>(de: T, para: T, exame: Tamanho3d, c: Caixa3d): T => {
  let i = 0
  for (let z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++) para[i++] = de[x + c.coluna + exame.colunas * (y + c.linha + exame.linhas * (z + c.corte))]
  return para
}
function pedidoDe(b: Exame, marcas = b.marcas, tubo = b.tubo): PedidoDente {
  const caixa = caixaDoDente(marcas, tubo, b.exame, b.espacamento)
  if (typeof caixa === 'string') throw new Error(caixa)
  return { valores: copiar(b.valores, new Float32Array(caixa.colunas * caixa.linhas * caixa.cortes), b.exame, caixa), caixa, exame: b.exame, espacamento: b.espacamento, marcas, tubo }
}
/** coincidencia com o gabarito do exame inteiro, e nao so da caixa */
function dice(b: Exame, r: RegiaoDoDente) {
  const certo = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa)
  const comum = certo.reduce((s, v, i) => s + (v & r.mascara[i]), 0)
  return (2 * comum) / (b.certo.reduce((s, v) => s + v, 0) + r.voxels)
}
/** pintados fora da linha escudo ou dos cortes dela */
function foraDaLinha(r: RegiaoDoDente, t: Tubo) {
  const contorno = tuboNoCorte(t, 'axial', t.corte_inicial, t.colunas, t.linhas)
  const { caixa: c } = r
  return r.mascara.reduce((s, v, i) => {
    const corte = c.corte + Math.floor(i / (c.colunas * c.linhas))
    const naLinha = contorno[(c.linha + (Math.floor(i / c.colunas) % c.linhas)) * t.colunas + c.coluna + (i % c.colunas)]
    return s + (v && !(naLinha && corte >= t.corte_inicial && corte <= t.corte_final) ? 1 : 0)
  }, 0)
}
/** quantos pedacos soltos ha entre os voxels com este valor, de face em face */
function pedacos(m: Uint8Array, valor: number, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d) {
  const visto = new Uint8Array(m.length)
  let quantos = 0
  for (let s = 0; s < m.length; s++) {
    if (m[s] !== valor || visto[s]) continue
    quantos++
    const fila = [s]
    visto[s] = 1
    for (let i = fila.pop(); i !== undefined; i = fila.pop()) {
      const [x, y, z] = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
      for (const [k, ok] of [[i - 1, x > 0], [i + 1, x < nx - 1], [i - nx, y > 0], [i + nx, y < ny - 1], [i - nx * ny, z > 0], [i + nx * ny, z < nz - 1]] as [number, boolean][]) {
        if (ok && m[k] === valor && !visto[k]) { visto[k] = 1; fila.push(k) }
      }
    }
  }
  return quantos
}

// Menor Dice aceito com erro de 1 e de 2 voxels em cada ponto: 0,005 a 0,01 abaixo do pior de 30 tremores de mao
const MINIMO: Record<Osso, Record<TipoDeDente, [number, number]>> = {
  comum: { incisivoSuperior: [0.975, 0.96], preMolarInferior: [0.975, 0.95], molarInferior: [0.98, 0.975], molarSuperior: [0.97, 0.925] },
  parecido: { incisivoSuperior: [0.9, 0.87], preMolarInferior: [0.92, 0.885], molarInferior: [0.935, 0.91], molarSuperior: [0.91, 0.865] },
  casca: { incisivoSuperior: [0.935, 0.92], preMolarInferior: [0.94, 0.925], molarInferior: [0.945, 0.945], molarSuperior: [0.94, 0.895] },
}
const TREMORES = [1, 2, 3, 4, 5, 6]
const estimados = (r: RegiaoDoDente) => r.estimados.reduce((s, [de, ate]) => s + ate - de + 1, 0)
/** primeiro e ultimo corte com algo */
const pontas = (m: Uint8Array, porCorte: number, primeiro = 0) => [m.indexOf(1), m.lastIndexOf(1)].map((i) => primeiro + Math.floor(i / porCorte))

describe('dente rápido na boca sintética', () => {
  it.each(TIPOS.flatMap((tipo) => (['comum', 'parecido', 'casca'] as const).map((osso) => [tipo, osso] as const)))('%s, osso %s: sai inteiro, sólido e dentro da linha escudo', (tipo, osso) => {
    const b = boca(tipo, { osso })
    const certo = pontas(b.certo, b.exame.colunas * b.exame.linhas)
    for (const erro of [1, 2]) for (const mao of TREMORES) {
      const caso = `erro de ${erro}, mão ${mao}`
      const r = calcularDente(pedidoDe(b, b.marcar(mao, erro)))
      expect(dice(b, r), caso).toBeGreaterThanOrEqual(MINIMO[osso][tipo][erro - 1])
      expect(foraDaLinha(r, b.tubo), caso).toBe(0)
      expect(r.voxels).toBe(r.mascara.reduce((s, v) => s + v, 0))
      expect([pedacos(r.mascara, 1, r.caixa), pedacos(r.mascara, 0, r.caixa)], `${caso}: um pedaço só, sem buraco dentro`).toEqual([1, 1])
      // da coroa a ponta da raiz: falta no maximo 1 mm (mais o erro da mao) em cada ponta
      const feito = pontas(r.mascara, r.caixa.colunas * r.caixa.linhas, r.caixa.corte)
      for (const ponta of [0, 1]) expect(Math.abs(feito[ponta] - certo[ponta]), caso).toBeLessThanOrEqual(3 + erro)
      // sem borda entre raiz e osso, ela diz que estimou a raiz inteira; com borda, no maximo um trecho curto
      if (osso !== 'parecido') { expect(estimados(r), caso).toBeLessThanOrEqual(osso === 'comum' && erro === 1 ? 0 : 10); continue }
      const f = FORMAS[tipo]
      const crista = f.superior ? certo[0] + (f.altura - f.colo + 1.5) / 0.3 : certo[1] - (f.altura - f.colo + 1.5) / 0.3
      const [de, ate] = [r.estimados[0][0], r.estimados.at(-1)![1]]
      expect(Math.abs((f.superior ? de : ate) - crista), `${caso}: começa onde o osso começa`).toBeLessThanOrEqual(5)
      expect(estimados(r), caso).toBeGreaterThan(25)
    }
  }, 120_000)

  // Revisao do PR 762: medida no eixo do dente, a altura do ponto marcado cortava as outras
  // cuspides do molar inclinado, sem aviso (Dice de 0,92; no corte da ponta, 17% do dente)
  it.each(['molarInferior', 'molarSuperior'] as const)('%s inclinado: a coroa sai inteira', (tipo) => {
    for (const inclina of [[0.12, -0.15], [0.25, -0.2], [0.35, -0.3]] as [number, number][]) {
      const b = boca(tipo, { inclina })
      const porCorte = b.exame.colunas * b.exame.linhas
      const [z0, z1] = pontas(b.certo, porCorte)
      for (const mao of [...TREMORES, 104, 101]) {
        const r = calcularDente(pedidoDe(b, b.marcar(mao, 1)))
        expect(dice(b, r), `inclinado ${inclina}, mão ${mao}`).toBeGreaterThanOrEqual(0.965)
        // o terceiro corte a partir da ponta da coroa
        const k = tipo === 'molarSuperior' ? z0 + 2 : z1 - 2
        const area = b.certo.subarray(k * porCorte, (k + 1) * porCorte).reduce((s, v) => s + v, 0)
        const daCaixa = r.caixa.colunas * r.caixa.linhas
        const feita = r.mascara.subarray((k - r.caixa.corte) * daCaixa, (k - r.caixa.corte + 1) * daCaixa).reduce((s, v) => s + v, 0)
        expect(feita / area, `ponta da coroa, inclinado ${inclina}, mão ${mao}`).toBeGreaterThan(0.8)
      }
    }
  }, 120_000)

  // a arcada da semente em 3D, feita antes desta conta e sem ela em vista
  it('na arcada da semente em 3D, nos três tipos de osso', () => {
    for (const [opcoes, minimo] of [[{}, 0.96], [{ ossoParecido: true }, 0.93], [{ casca: true }, 0.94]] as const) {
      const { valores, dente } = arcada(150, opcoes)
      for (let d = 0; d < DENTES.length; d++) {
        const x = DENTES[d]
        const marcas: MarcasDoDente = { coroa: voxel(x, 9, 22.7), apices: [voxel(x, 9, 4.3)], mesial: voxel(x - 3.4, 9, 19), distal: voxel(x + 3.4, 9, 19), vestibular: voxel(x, 5.1, 19), lingual: voxel(x, 12.9, 19) }
        const tubo: Tubo = { pontos: [[x - 5, 3.5], [x + 5, 3.5], [x + 5, 14.5], [x - 5, 14.5]].map(([a, b]) => [a / MM / EXAME.colunas, b / MM / EXAME.linhas]), corte_inicial: 7, corte_final: 83, cortes: EXAME.cortes, linhas: EXAME.linhas, colunas: EXAME.colunas }
        const b = { valores, certo: dente.map((v) => (v === d + 1 ? 1 : 0)), exame: EXAME, espacamento: [MM, MM, MM] as [number, number, number], marcas, tubo }
        expect(dice(b, calcularDente(pedidoDe(b))), `${JSON.stringify(opcoes)}, dente ${d + 1}`).toBeGreaterThanOrEqual(minimo)
      }
    }
  }, 120_000)

  it('sem calibração (o arquivo diz 1 mm): o mesmo dente, voxel por voxel', () => {
    const b = boca('incisivoSuperior', { osso: 'casca' })
    const [certa, errada] = [calcularDente(pedidoDe(b)), calcularDente(pedidoDe({ ...b, espacamento: [1, 1, 1] }))]
    expect(errada.caixa).toEqual(certa.caixa)
    // o arredondamento de 0,3 pode mudar um ou outro
    expect(errada.mascara.reduce((s, v, i) => s + (v !== certa.mascara[i] ? 1 : 0), 0)).toBeLessThanOrEqual(certa.voxels * 0.001)
  })

  it('linha escudo apertada, passando por dentro do dente: nada sai dela', () => {
    const b = boca('molarInferior')
    const meio = [0, 1].map((e) => b.tubo.pontos.reduce((s, p) => s + p[e], 0) / b.tubo.pontos.length)
    const tubo: Tubo = { ...b.tubo, pontos: b.tubo.pontos.map(([x, y]) => [meio[0] + (x - meio[0]) * 0.6, meio[1] + (y - meio[1]) * 0.95]), corte_inicial: b.tubo.corte_inicial + 8 }
    const larga = { ...tubo, pontos: b.tubo.pontos }
    const marcas = { ...b.marcas, apices: b.marcas.apices.map((p) => ({ ...p, corte: Math.max(p.corte, tubo.corte_inicial) })) }
    const inteiro = calcularDente(pedidoDe(b, marcas, larga))
    expect(foraDaLinha(inteiro, tubo), 'a linha precisa cortar o dente').toBeGreaterThan(100)
    const pedido = { ...pedidoDe(b, marcas, larga), tubo }
    const r = calcularDente(pedido)
    expect(foraDaLinha(r, tubo)).toBe(0)
    expect(r.voxels).toBeGreaterThan(inteiro.voxels / 2)
  })

  it('um ponto a mais corrige o lugar em que a forma esperada errou', () => {
    // raiz bem curva, sem borda para seguir: a forma esperada passa ao lado
    const b = boca('incisivoSuperior', { osso: 'parecido', curva: 3, erro: 0 })
    const antes = calcularDente(pedidoDe(b))
    const { caixa: c } = antes
    const certo = copiar(b.certo, new Uint8Array(antes.mascara.length), b.exame, c)
    // no meio da raiz, o voxel do dente que ficou de fora e o de fora que entrou
    const k = Math.round((b.marcas.apices[0].corte * 0.55 + b.marcas.mesial.corte * 0.45) - c.corte)
    const noCorte = [...Array(c.colunas * c.linhas).keys()].map((i) => i + k * c.colunas * c.linhas)
    const ponto = (i: number, dentro: boolean) => ({ coluna: c.coluna + (i % c.colunas), linha: c.linha + (Math.floor(i / c.colunas) % c.linhas), corte: c.corte + k, dentro })
    const [faltou, sobrou] = [noCorte.filter((i) => certo[i] && !antes.mascara[i]), noCorte.filter((i) => !certo[i] && antes.mascara[i])]
    expect(Math.min(faltou.length, sobrou.length)).toBeGreaterThan(3)
    const extras = [ponto(faltou[Math.floor(faltou.length / 2)], true), ponto(sobrou[Math.floor(sobrou.length / 2)], false)]
    const depois = calcularDente(pedidoDe(b, { ...b.marcas, extras }))
    const lugar = (p: { coluna: number; linha: number; corte: number }) => p.coluna - depois.caixa.coluna + depois.caixa.colunas * (p.linha - depois.caixa.linha + depois.caixa.linhas * (p.corte - depois.caixa.corte))
    expect(extras.map((p) => depois.mascara[lugar(p)])).toEqual([1, 0])
    expect(dice(b, depois)).toBeGreaterThan(dice(b, antes))
  })

  // RDX-199, teste do Luciano de 28/12/2026 (dente 11): a tela leva o axial para um corte so, e
  // ali o incisivo e fino da frente para tras. Essa medida ia para a raiz e faltava ate 70% dela.
  // Os exames daqui marcavam cada par de lados na altura mais larga, e escondiam o defeito.
  /** parte do dente pintada, e o que sobrou em volta, num corte do exame */
  const noCorte = (b: Boca, r: RegiaoDoDente, corte: number) => {
    const n = r.caixa.colunas * r.caixa.linhas
    const certo = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa)
    let [area, dentro, sobra] = [0, 0, 0]
    for (let i = (corte - r.caixa.corte) * n; i < (corte - r.caixa.corte + 1) * n; i++) {
      area += certo[i]; dentro += certo[i] & r.mascara[i]; sobra += r.mascara[i] & (1 - certo[i])
    }
    return { pintado: dentro / area, sobra: sobra / area }
  }
  it.each(TIPOS)('%s com os quatro lados marcados no mesmo corte: a raiz sai inteira', (tipo) => {
    for (const [osso, minimo] of [['comum', 0.96], ['parecido', 0.9], ['casca', 0.93]] as const) for (const inclina of [[0.1, -0.15], [0.1, -0.53]] as [number, number][]) {
      const b = boca(tipo, { osso, grao: 150, inclina })
      const marcas = ladosNoMesmoCorte(b, b.marcas)
      const r = calcularDente(pedidoDe(b, marcas))
      expect(dice(b, r), `osso ${osso}, inclinado ${inclina}`).toBeGreaterThanOrEqual(minimo)
      if (osso !== 'comum') continue
      const alturas = [0.3, 0.45, 0.6, 0.75].map((v) => Math.round(marcas.mesial.corte + v * (marcas.apices[0].corte - marcas.mesial.corte)))
      for (const corte of alturas) expect(noCorte(b, r, corte).pintado, `corte ${corte}, inclinado ${inclina}`).toBeGreaterThan(0.75)
    }
  }, 120_000)

  // no mesmo teste, tres pontos "Dentro" so mudaram o corte deles, e viraram um caroco
  it.each(['incisivoSuperior', 'preMolarInferior'] as const)('%s: um ponto a mais corrige também os cortes vizinhos, cada vez menos', (tipo) => {
    const b = boca(tipo, { osso: 'parecido', grao: 150, inclina: [0.1, -0.53] })
    const marcas = ladosNoMesmoCorte(b, b.marcas)
    const antes = calcularDente(pedidoDe(b, marcas))
    const corte = Math.round((marcas.mesial.corte + marcas.apices[0].corte) / 2)
    const { caixa: c } = antes
    const certo = copiar(b.certo, new Uint8Array(antes.mascara.length), b.exame, c)
    const n = c.colunas * c.linhas
    const faltou = [...Array(n).keys()].filter((i) => certo[i + (corte - c.corte) * n] && !antes.mascara[i + (corte - c.corte) * n])
    const i = faltou[Math.floor(faltou.length / 2)]
    const extras = [{ coluna: c.coluna + (i % c.colunas), linha: c.linha + Math.floor(i / c.colunas), corte, dentro: true }]
    const depois = calcularDente(pedidoDe(b, { ...marcas, extras }))
    expect(depois.ignorados).toEqual([])
    const ganho = (d: number) => [-d, d].map((k) => noCorte(b, depois, corte + k).pintado - noCorte(b, antes, corte + k).pintado)
    expect(Math.min(...ganho(0)), 'no corte do ponto').toBeGreaterThan(0.05)
    // 5 cortes = 1,5 mm: fora do raio em que so o ponto mandava
    expect(Math.min(...ganho(5)), 'a 5 cortes').toBeGreaterThan(0.03)
    expect(Math.max(...ganho(9)), 'a 9 cortes').toBeGreaterThan(0.01)
    expect(Math.max(...ganho(30).filter(Number.isFinite).map(Math.abs)), 'a 30 cortes').toBeLessThan(0.02)
    expect(dice(b, depois)).toBeGreaterThan(dice(b, antes) + 0.01)
  })

  // RDX-206, teste do Luciano de 28/12/2026 na versao 212
  /** os quatro lados no corte a que a tela leva: 1/4 do caminho da coroa a raiz */
  const comoNaTela = (b: Boca) => {
    const { coroa, apices, mesial } = b.marcas
    const ponta = apices.reduce((s, p) => s + p.corte, 0) / apices.length
    return { marcas: ladosNoMesmoCorte(b, b.marcas, Math.round(coroa.corte + (ponta - coroa.corte) / 4) - mesial.corte), ponta }
  }
  it.each(TIPOS)('%s: um lado marcado 4 voxels fora do lugar muda pouco o dente', (tipo) => {
    for (const osso of ['comum', 'parecido', 'casca'] as const) {
      const b = boca(tipo, { osso, grao: 150, inclina: [0.1, -0.4] })
      const { marcas, ponta } = comoNaTela(b)
      const area = (r: RegiaoDoDente, corte: number) => { const n = r.caixa.colunas * r.caixa.linhas; return r.mascara.subarray((corte - r.caixa.corte) * n, (corte - r.caixa.corte + 1) * n).reduce((s, v) => s + v, 0) }
      const certo = calcularDente(pedidoDe(b, marcas))
      const alturas = [0, 0.1, 0.3, 0.5, 0.7].map((v) => Math.round(marcas.mesial.corte + v * (ponta - marcas.mesial.corte)))
      for (const [lado, eixo, sinal] of [['mesial', 'coluna', 1], ['distal', 'coluna', -1], ['vestibular', 'linha', -1], ['lingual', 'linha', 1]] as const) for (const erro of [4, -4]) {
        const r = calcularDente(pedidoDe(b, { ...marcas, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * erro } }))
        for (const corte of alturas) expect(Math.abs(area(r, corte) / area(certo, corte) - 1), `osso ${osso}, ${lado} ${erro > 0 ? 'para dentro' : 'para fora'}, corte ${corte}`).toBeLessThanOrEqual(0.15)
      }
    }
  }, 120_000)

  // Revisao do PR 788: o ponto certo ia para o canal, 7 voxels para dentro (Dice de 0,84 para 0,41)
  it.each(TIPOS)('%s com os lados marcados certos, mas na raiz: o canal não é tomado como borda', (tipo) => {
    for (const osso of ['comum', 'parecido', 'casca'] as const) for (const inclina of [[0.1, -0.15], [0.1, -0.4]] as [number, number][]) {
      const b = boca(tipo, { osso, grao: 150, inclina })
      const { coroa, mesial } = b.marcas
      const { ponta } = comoNaTela(b)
      for (const v of [0.45, 0.5, 0.55, 0.6]) {
        const marcas = ladosNoMesmoCorte(b, b.marcas, Math.round(coroa.corte + (ponta - coroa.corte) * v) - mesial.corte)
        // um pouco abaixo do pior medido
        expect(dice(b, calcularDente(pedidoDe(b, marcas))), `osso ${osso}, inclinado ${inclina}, altura ${v}`).toBeGreaterThan(tipo === 'preMolarInferior' ? 0.76 : 0.85)
      }
    }
  }, 120_000)

  // 2a revisao do PR 788: a borda de um pino de metal, ou da polpa larga do dente jovem, tambem e de
  // dentro do dente. O pior caso caia de 0,89 para 0,15
  it.each([['pino de metal', { pino: true }, 0.7], ['polpa larga', { polpa: 0.55 }, 0.74]] as const)('dente com %s: o ponto não é levado para dentro', (_, mais, minimo) => {
    for (const tipo of ['incisivoSuperior', 'preMolarInferior', 'molarInferior'] as const) for (const osso of ['comum', 'parecido'] as const) {
      const b = boca(tipo, { osso, grao: 150, semente: 31, inclina: [0.2, -0.3], ...mais })
      const { coroa, mesial } = b.marcas
      const { ponta } = comoNaTela(b)
      for (const v of [0.25, 0.4, 0.5]) {
        const marcas = ladosNoMesmoCorte(b, b.marcas, Math.round(coroa.corte + (ponta - coroa.corte) * v) - mesial.corte)
        const caso = `${tipo}, osso ${osso}, altura ${v}`
        const certo = dice(b, calcularDente(pedidoDe(b, marcas)))
        expect(certo, caso).toBeGreaterThan(v === 0.25 ? 0.85 : minimo)
        if (v !== 0.25) continue
        // 2 voxels errado, para dentro e para fora
        for (const erro of [2, -2]) for (const [lado, eixo, sinal] of [['mesial', 'coluna', 1], ['distal', 'coluna', -1], ['vestibular', 'linha', -1]] as const) {
          const r = calcularDente(pedidoDe(b, { ...marcas, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * erro } }))
          expect(Math.abs(dice(b, r) - certo), `${caso}, ${lado} ${erro}`).toBeLessThan(0.05)
        }
      }
    }
  }, 120_000)

  // o esmalte continua no do dente vizinho, sem borda, e ia para ele: faltavam ate 19% da coroa
  it.each(TIPOS)('%s encostado nos vizinhos: a coroa sai com o esmalte dos lados, e sem o do vizinho', (tipo) => {
    for (const inclina of [[0.1, -0.15], [0.1, -0.4], [0.1, 0.4]] as [number, number][]) {
      const b = boca(tipo, { grao: 150, inclina })
      const { marcas } = comoNaTela(b)
      const r = calcularDente(pedidoDe(b, marcas))
      for (const v of [0.3, 0.5, 0.75]) {
        const { pintado, sobra } = noCorte(b, r, Math.round(marcas.mesial.corte + v * (marcas.coroa.corte - marcas.mesial.corte)))
        expect(pintado, `inclinado ${inclina}, altura ${v}`).toBeGreaterThan(0.93)
        expect(sobra, `inclinado ${inclina}, altura ${v}`).toBeLessThan(0.06)
      }
    }
  }, 60_000)

  // Revisao do PR 784: o ponto certo perto da divisa das raizes alargava uma delas ate a outra
  it.each(['molarInferior', 'molarSuperior'] as const)('%s: ponto certo perto da divisa das raízes não pinta o osso entre elas', (tipo) => {
    for (const osso of ['comum', 'parecido'] as const) {
      const b = boca(tipo, { osso, grao: 150, inclina: [0.1, -0.3] })
      const marcas = ladosNoMesmoCorte(b, b.marcas)
      const antes = calcularDente(pedidoDe(b, marcas))
      const ponta = marcas.apices.reduce((s, p) => s + p.corte, 0) / marcas.apices.length
      const naAltura = (v: number) => Math.round(marcas.mesial.corte + v * (ponta - marcas.mesial.corte))
      const { colunas, linhas } = b.exame
      for (const altura of [0.36, 0.42, 0.45]) {
        // no meio, entre mesial e distal, um voxel para dentro da face da frente
        const corte = naAltura(altura)
        const naLinha = [...Array(colunas * linhas).keys()].filter((i) => b.certo[corte * colunas * linhas + i])
        const xs = naLinha.map((i) => i % colunas)
        const coluna = Math.round((xs.reduce((s, v) => Math.min(s, v)) + xs.reduce((s, v) => Math.max(s, v))) / 2)
        const linha = Math.max(...naLinha.filter((i) => i % colunas === coluna).map((i) => Math.floor(i / colunas))) - 1
        const r = calcularDente(pedidoDe(b, { ...marcas, extras: [{ coluna, linha, corte, dentro: true }] }))
        const caso = `osso ${osso}, altura ${altura}`
        expect(dice(b, r), caso).toBeGreaterThan(dice(b, antes) - 0.002)
        for (const v of [0.55, 0.6]) expect(noCorte(b, r, naAltura(v)).sobra, `${caso}, sobra a ${v}`).toBeLessThan(noCorte(b, antes, naAltura(v)).sobra + 0.03)
      }
    }
  }, 60_000)

  it('um ponto "fora" onde a pintura passou da raiz também a recolhe nos cortes vizinhos', () => {
    const b = boca('incisivoSuperior', { osso: 'parecido', curva: 3, erro: 0 })
    const antes = calcularDente(pedidoDe(b))
    const { caixa: c } = antes
    const corte = Math.round(b.marcas.apices[0].corte * 0.55 + b.marcas.mesial.corte * 0.45)
    const certo = copiar(b.certo, new Uint8Array(antes.mascara.length), b.exame, c)
    const n = c.colunas * c.linhas
    const sobrou = [...Array(n).keys()].filter((i) => !certo[i + (corte - c.corte) * n] && antes.mascara[i + (corte - c.corte) * n])
    const i = sobrou[Math.floor(sobrou.length / 2)]
    const depois = calcularDente(pedidoDe(b, { ...b.marcas, extras: [{ coluna: c.coluna + (i % c.colunas), linha: c.linha + Math.floor(i / c.colunas), corte, dentro: false }] }))
    for (const k of [-9, -5, 0, 5, 9]) expect(noCorte(b, depois, corte + k).sobra, `a ${k} cortes`).toBeLessThan(noCorte(b, antes, corte + k).sobra * 0.4)
  })

  it('um ponto a mais longe da forma esperada, mas dentro da linha escudo, entra na conta', () => {
    const b = boca('incisivoSuperior')
    const tubo: Tubo = { ...b.tubo, pontos: [[0.2, 0.05], [0.8, 0.05], [0.8, 0.95], [0.2, 0.95]] }
    const longe = { coluna: Math.round(0.75 * b.exame.colunas), linha: Math.round(b.exame.linhas / 2), corte: b.marcas.mesial.corte, dentro: true }
    const semEle = caixaDoDente(b.marcas, tubo, b.exame, b.espacamento) as Caixa3d
    expect(semEle.coluna + semEle.colunas).toBeLessThan(longe.coluna)
    const r = calcularDente(pedidoDe(b, { ...b.marcas, extras: [longe] }, tubo))
    const { caixa: c } = r
    expect(r.mascara[longe.coluna - c.coluna + c.colunas * (longe.linha - c.linha + c.linhas * (longe.corte - c.corte))]).toBe(1)
    expect(pedacos(r.mascara, 1, c), 'ligado ao dente, e não um pedaço solto').toBe(1)
    expect(r.ignorados).toEqual([])
  })

  // Revisao do PR 762: os dois pontos se ligavam um ao outro, e nao ao dente
  it('raiz que ninguém marcou, corrigida com dois pontos: sai ligada ao dente', () => {
    const b = boca('molarSuperior', { erro: 0 })
    const [a1, a2, a3] = b.marcas.apices
    // na 3a raiz, a 1,5 e a 3 mm da ponta
    const naRaiz = (mm: number) => {
      const corte = a3.corte - Math.round(mm / 0.3)
      const n = b.exame.colunas * b.exame.linhas
      let [x, y, q] = [0, 0, 0]
      for (let i = 0; i < n; i++) {
        const [u, v] = [i % b.exame.colunas, Math.floor(i / b.exame.colunas)]
        if (b.certo[corte * n + i] && Math.hypot(u - a3.coluna, v - a3.linha) < 8) { x += u; y += v; q++ }
      }
      return { coluna: Math.round(x / q), linha: Math.round(y / q), corte, dentro: true }
    }
    const extras = [naRaiz(1.5), naRaiz(3)]
    const r = calcularDente(pedidoDe(b, { ...b.marcas, apices: [a1, a2], extras }))
    expect(pedacos(r.mascara, 1, r.caixa)).toBe(1)
    expect(r.ignorados).toEqual([])
  })

  it('ponto a mais separado do dente pela linha escudo: não sobra pedaço solto, e ela diz que não o atendeu', () => {
    const b = boca('incisivoSuperior', { erro: 0 })
    const { exame: { colunas, linhas }, marcas } = b
    const x = (v: number) => v / colunas
    // uma parede de 2 voxels entre o dente e o ponto, aberta so bem longe, na frente
    const parede = marcas.distal.coluna + 5
    const tubo: Tubo = { ...b.tubo, pontos: [[0.2, 0.05], [0.9, 0.05], [0.9, 0.95], [x(parede + 2), 0.95], [x(parede + 2), 0.1], [x(parede), 0.1], [x(parede), 0.95], [0.2, 0.95]] }
    const longe = { coluna: parede + 10, linha: Math.round(linhas / 2), corte: marcas.mesial.corte, dentro: true }
    const r = calcularDente(pedidoDe(b, { ...marcas, extras: [longe] }, tubo))
    expect(pedacos(r.mascara, 1, r.caixa)).toBe(1)
    expect(r.ignorados).toEqual([longe])
  })

  // RDX-187: nada falhava se o caminho ate o ponto de dentro passasse por cima de um de fora
  it('o caminho até um ponto de dentro não passa por cima de um de fora', () => {
    const b = boca('incisivoSuperior', { erro: 0 })
    const tubo: Tubo = { ...b.tubo, pontos: [[0.2, 0.05], [0.9, 0.05], [0.9, 0.95], [0.2, 0.95]] }
    const longe = { ...b.marcas.distal, coluna: b.marcas.distal.coluna + 14, dentro: true }
    // so com o de dentro: por onde o caminho passa
    const semBarreira = calcularDente(pedidoDe(b, { ...b.marcas, extras: [longe] }, tubo))
    expect(semBarreira.ignorados).toEqual([])
    const { caixa: c } = semBarreira
    const pintado = (m: Uint8Array, p: { coluna: number; linha: number; corte: number }) => m[p.coluna - c.coluna + c.colunas * (p.linha - c.linha + c.linhas * (p.corte - c.corte))]
    const barreira = { ...longe, coluna: longe.coluna - 3, dentro: false }
    expect(pintado(semBarreira.mascara, barreira), 'o caminho passa por ali').toBe(1)
    const r = calcularDente(pedidoDe(b, { ...b.marcas, extras: [longe, barreira] }, tubo))
    expect(r.ignorados.some((p) => !p.dentro)).toBe(false)
    expect(pedacos(r.mascara, 1, r.caixa)).toBe(1)
  })

  it('ponto "fora" longe do dente, além da caixa da conta: já está atendido', () => {
    const b = boca('incisivoSuperior', { erro: 0 })
    const semEle = calcularDente(pedidoDe(b))
    for (let coluna = 0; coluna < 12; coluna++) for (const linha of [0, 30, 60]) {
      const pedido = pedidoDe(b, { ...b.marcas, extras: [{ coluna, linha, corte: b.marcas.mesial.corte, dentro: false }] })
      const r = calcularDente({ ...pedido, caixa: semEle.caixa, valores: pedidoDe(b).valores })
      expect(r.ignorados).toEqual([])
      if (coluna === 0) expect(r.voxels).toBe(semEle.voxels)
    }
  }, 60_000)

  // pior caso: o dente de cima encosta na coroa inteira, sem borda nenhuma entre os dois
  it.each(['molarInferior', 'preMolarInferior'] as const)('%s com o antagonista encostado: passa pouco da coroa', (tipo) => {
    const b = boca(tipo)
    const n = b.exame.colunas * b.exame.linhas
    const topo = pontas(b.certo, n)[1]
    // desde 3 cortes antes da ponta: a borda borrada da coroa tambem some
    b.valores.fill(2600, (topo - 2) * n)
    // a linha escudo nao ajuda: vai ate o fim do exame
    const tubo = { ...b.tubo, corte_final: b.exame.cortes - 1 }
    for (const mao of TREMORES) {
      const r = calcularDente(pedidoDe(b, b.marcar(mao, 1), tubo))
      const acima = r.mascara.subarray((topo + 1 - r.caixa.corte) * r.caixa.colunas * r.caixa.linhas).reduce((s, v) => s + v, 0)
      // o molar passa mais desde a RDX-206: era 0,6%, com ate 19% da coroa faltando em outro caso
      expect(acima / b.voxels, `mão ${mao}`).toBeLessThan(tipo === 'molarInferior' ? 0.035 : 0.006)
    }
  })

  it('um ponto "fora" no meio do dente não abre um buraco: ela diz que não o atendeu', () => {
    const b = boca('incisivoSuperior', { erro: 0 })
    const { mesial, distal, vestibular, lingual } = b.marcas
    const media = (de: 'coluna' | 'linha' | 'corte') => Math.round((mesial[de] + distal[de] + vestibular[de] + lingual[de]) / 4)
    const meio = { coluna: media('coluna'), linha: media('linha'), corte: media('corte'), dentro: false }
    const r = calcularDente(pedidoDe(b, { ...b.marcas, extras: [meio] }))
    expect(r.ignorados).toEqual([meio])
    expect(pedacos(r.mascara, 0, r.caixa)).toBe(1)
  })

  it('linha escudo com um recorte estreito para dentro do dente: o recorte também não é pintado', () => {
    const b = boca('incisivoSuperior', { erro: 0 })
    const { exame: { colunas, linhas }, marcas } = b
    // um voxel de largura, do lado de fora ate depois da superficie
    const [x, y] = [marcas.vestibular.coluna / colunas, (marcas.vestibular.linha - 3) / linhas]
    const tubo: Tubo = { ...b.tubo, pontos: [[0.2, 0.1], [0.8, 0.1], [0.8, 0.9], [x + 1 / colunas, 0.9], [x + 1 / colunas, y], [x, y], [x, 0.9], [0.2, 0.9]] }
    const m = { ...marcas, vestibular: { ...marcas.vestibular, coluna: marcas.vestibular.coluna + 1 } }
    const r = calcularDente(pedidoDe(b, m, tubo))
    expect(foraDaLinha(calcularDente(pedidoDe(b, m)), tubo), 'o recorte precisa entrar no dente').toBeGreaterThan(50)
    expect(foraDaLinha(r, tubo)).toBe(0)
  })

  it('imagem com muito grão: sem pontas de um voxel', () => {
    const b = boca('preMolarInferior', { grao: 500 })
    const { mascara: m, caixa: c } = calcularDente(pedidoDe(b))
    const n = c.colunas * c.linhas
    const soltos = m.reduce((s, v, i) => s + (v && [1, -1, c.colunas, -c.colunas, n, -n].filter((k) => m[i + k]).length < 2 ? 1 : 0), 0)
    expect(soltos).toBeLessThan(6) // sem a limpeza, 26; com ela, 2
  })

  it('diz por que os pontos não servem', () => {
    const b = boca('incisivoSuperior')
    const com = (m: Partial<MarcasDoDente>) => caixaDoDente({ ...b.marcas, ...m }, b.tubo, b.exame, b.espacamento)
    expect(com({ mesial: { ...b.marcas.mesial, coluna: 2 } })).toBe('foraDaLinha')
    expect(com({ apices: [{ ...b.marcas.apices[0], corte: b.tubo.corte_final + 1 }] })).toBe('foraDaLinha')
    expect(com({ apices: [] })).toBe('juntos')
    expect(com({ distal: b.marcas.mesial })).toBe('juntos')
    expect(com({ apices: [b.marcas.mesial] })).toBe('juntos')
    // apice e coroa trocados: a coroa ficaria do lado da raiz
    expect(com({ coroa: b.marcas.apices[0], apices: [b.marcas.apices[0]] })).toBe('juntos')
  })

  it('volume de 512 x 512 x 400: menos de 10 segundos, com andamento', () => {
    // o dente do pedido, com 80 cortes de altura, no meio do exame grande
    const b = boca('molarSuperior', { mm: 0.25 })
    const exame = { colunas: 512, linhas: 512, cortes: 400 }
    const [dx, dy, dz] = [170, 200, 130]
    const levar = <T extends { coluna: number; linha: number; corte: number }>(p: T): T => ({ ...p, coluna: p.coluna + dx, linha: p.linha + dy, corte: p.corte + dz })
    const { coroa, apices, mesial, distal, vestibular, lingual } = b.marcas
    const marcas: MarcasDoDente = { coroa: levar(coroa), apices: apices.map(levar), mesial: levar(mesial), distal: levar(distal), vestibular: levar(vestibular), lingual: levar(lingual) }
    const tubo: Tubo = { pontos: b.tubo.pontos.map(([x, y]) => [(x * b.exame.colunas + dx) / 512, (y * b.exame.linhas + dy) / 512]), corte_inicial: b.tubo.corte_inicial + dz, corte_final: b.tubo.corte_final + dz, cortes: 400, linhas: 512, colunas: 512 }
    const caixa = caixaDoDente(marcas, tubo, exame, b.espacamento) as Caixa3d
    const valores = copiar(b.valores, new Float32Array(caixa.colunas * caixa.linhas * caixa.cortes), b.exame, { ...caixa, coluna: caixa.coluna - dx, linha: caixa.linha - dy, corte: caixa.corte - dz })
    const partes: number[] = []
    const antes = performance.now()
    const r = calcularDente({ valores, caixa, exame, espacamento: b.espacamento, marcas, tubo }, (p) => partes.push(p))
    expect(performance.now() - antes).toBeLessThan(10_000)
    expect(r.voxels / b.voxels).toBeGreaterThan(0.85)
    expect(partes.length).toBeGreaterThan(10)
    expect(partes).toEqual([...partes].sort((a, c) => a - c))
    expect(partes.at(-1)).toBe(1)
  }, 60_000)
})

describe('fora da tela', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const pedido = {} as PedidoDente
  it('navegador sem segundo plano: faz na tela, com andamento', async () => {
    vi.stubGlobal('Worker', undefined)
    const aoAndar = vi.fn()
    const b = boca('incisivoSuperior')
    expect((await calcularDenteEmSegundoPlano(pedidoDe(b), aoAndar).pronto)!.voxels).toBeGreaterThan(1000)
    expect(aoAndar).toHaveBeenLastCalledWith(1)
  })

  function comTrabalhador() {
    const t = { onmessage: null as ((ev: { data: unknown }) => void) | null, onerror: null, postMessage: vi.fn(), terminate: vi.fn() }
    vi.stubGlobal('Worker', function Worker() { return t })
    return t
  }

  it('o andamento chega antes, e não é tomado pelo resultado', async () => {
    const t = comTrabalhador()
    const andou: number[] = []
    const conta = calcularDenteEmSegundoPlano(pedido, (p) => andou.push(p))
    t.onmessage!({ data: { andamento: 0.3 } })
    t.onmessage!({ data: { andamento: 0.8 } })
    expect(t.terminate).not.toHaveBeenCalled()
    const regiao = { voxels: 1 }
    t.onmessage!({ data: regiao })
    expect(await conta.pronto).toBe(regiao)
    expect(andou).toEqual([0.3, 0.8])
    expect(t.terminate).toHaveBeenCalledTimes(1)
  })

  it('cancelar interrompe a conta e cala o andamento', async () => {
    const t = comTrabalhador()
    const aoAndar = vi.fn()
    const conta = calcularDenteEmSegundoPlano(pedido, aoAndar)
    conta.cancelar()
    t.onmessage!({ data: { andamento: 0.5 } })
    expect(await conta.pronto).toBeNull()
    expect(aoAndar).not.toHaveBeenCalled()
    expect(t.terminate).toHaveBeenCalledTimes(1)
  })
})
