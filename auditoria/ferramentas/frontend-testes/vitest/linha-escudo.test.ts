// RDX-157: a linha escudo, na tela e no servidor, tem de dar o mesmo resultado ponto por
// ponto: senao, a tela mostraria um traco que o servidor recusa.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bordaDaMascara, faixasNoCorte, linhaDoDesenho, linhaEmVolta, segurarRegiao, tuboNaCaixa, tuboNoCorte, type PlanoDoCorte, type PontoDaLinha, type Tubo } from '../../../../frontend/src/lib/linhaEscudo'
import { caixaDosPontos, crescer3d } from '../../../../frontend/src/lib/sementes3d'
import { arcada, DENTES, EXAME, MM, pontosDoRelatorio, recortar } from './apoio-arcada-sintetica'

interface Caso { escudo: Tubo; plano: PlanoDoCorte; corte: number; largura: number; altura: number; pontos_dentro: number; sha256: string }
const { casos } = JSON.parse(readFileSync(resolve(__dirname, '../../../../backend/tests/dados/linha_escudo.json'), 'utf8')) as { casos: Caso[] }

describe('linha escudo', () => {
  it('ha casos dos tres planos', () => {
    expect(new Set(casos.map((c) => c.plano))).toEqual(new Set(['axial', 'sagital', 'coronal']))
  })
  it.each(casos.map((c, i) => [`${i + 1}: ${c.plano}, ${c.largura} x ${c.altura}`, c] as const))('igual ao servidor, caso %s', (_, c) => {
    const m = tuboNoCorte(c.escudo, c.plano, c.corte, c.largura, c.altura)
    expect(m.reduce((a, v) => a + v, 0)).toBe(c.pontos_dentro)
    expect(createHash('sha256').update(m).digest('hex')).toBe(c.sha256)
  })
  it('fora dos cortes marcados nao pinta nada; as pontas valem', () => {
    const t: Tubo = { pontos: [[0.25, 0.25], [0.5, 0.25], [0.5, 0.75], [0.25, 0.75]], corte_inicial: 3, corte_final: 20, cortes: 30, linhas: 20, colunas: 40 }
    const quantos = [2, 3, 20, 21].map((z) => tuboNoCorte(t, 'axial', z, 40, 20).reduce((a, v) => a + v, 0))
    expect(quantos).toEqual([0, 100, 100, 0])
  })

  it('RDX-205: a conta do volume e a de cada plano são a mesma, com linhas nos três', () => {
    const t = casos.find((c) => c.escudo.sagital && c.escudo.coronal)!.escudo
    const { colunas, linhas, cortes } = t
    const tudo = tuboNaCaixa(t, t, { coluna: 0, linha: 0, corte: 0, colunas, linhas, cortes })
    expect(tudo.reduce((s, v) => s + v, 0)).toBeGreaterThan(1000)
    const voxel = (x: number, y: number, z: number) => tudo[x + colunas * (y + linhas * z)]
    for (const z of [0, 16, 17, 60, 93, 94]) expect(tuboNoCorte(t, 'axial', z, colunas, linhas)).toEqual(Uint8Array.from({ length: colunas * linhas }, (_, i) => voxel(i % colunas, Math.floor(i / colunas), z)))
    expect(tuboNoCorte(t, 'sagital', 80, linhas, cortes)).toEqual(Uint8Array.from({ length: linhas * cortes }, (_, i) => voxel(80, i % linhas, cortes - 1 - Math.floor(i / linhas))))
    expect(tuboNoCorte(t, 'coronal', 110, colunas, cortes)).toEqual(Uint8Array.from({ length: colunas * cortes }, (_, i) => voxel(i % colunas, 110, cortes - 1 - Math.floor(i / colunas))))
    // um pedaco do meio
    const c = { coluna: 60, linha: 70, corte: 40, colunas: 30, linhas: 25, cortes: 20 }
    const parte = tuboNaCaixa(t, t, c)
    parte.forEach((v, i) => { if (v !== voxel(60 + (i % 30), 70 + (Math.floor(i / 30) % 25), 40 + Math.floor(i / 750))) throw new Error(`voxel ${i}`) })
  })

  it('a volta do que dá para pintar contém exatamente esses pontos', () => {
    for (const c of casos.filter((x) => x.escudo.sagital)) {
      const m = tuboNoCorte(c.escudo, c.plano, c.corte, c.largura, c.altura)
      // pinta de volta, contando em cada fileira as bordas verticais a esquerda
      const cruza = new Int32Array((c.largura + 1) * c.altura)
      for (const volta of bordaDaMascara(m, c.largura, c.altura)) volta.forEach(([x1, y1], i) => {
        const [x2, y2] = volta[(i + 1) % volta.length]
        expect(x1 === x2 || y1 === y2).toBe(true)
        if (x1 === x2) for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y++) cruza[y * (c.largura + 1) + x1]++
      })
      const volta = new Uint8Array(m.length)
      for (let y = 0; y < c.altura; y++) for (let x = 0, n = 0; x < c.largura; x++) { n += cruza[y * (c.largura + 1) + x]; volta[y * c.largura + x] = n % 2 }
      expect(volta).toEqual(m)
    }
  })

  it('o limite desenhado no sagital e no coronal é o mesmo da conta', () => {
    for (const c of casos) {
      if (c.plano === 'axial' || c.altura !== c.escudo.cortes || c.escudo.sagital || c.escudo.coronal) continue
      const m = new Uint8Array(c.largura * c.altura)
      for (const [x, y, l, a] of faixasNoCorte(c.escudo, c.plano, c.corte, c.largura, c.altura)) {
        for (let j = Math.round(y); j < Math.round(y + a); j++) m.fill(1, j * c.largura + x, j * c.largura + x + l)
      }
      expect(m).toEqual(tuboNoCorte(c.escudo, c.plano, c.corte, c.largura, c.altura))
    }
  })

  it('desenho à mão: fica dentro da imagem, com até 200 pontos; um risco ou um clique não valem', () => {
    const volta = Array.from({ length: 3000 }, (_, i): PontoDaLinha => [0.5 + 0.6 * Math.cos((i * Math.PI) / 1500), 0.5 + 0.3 * Math.sin((i * Math.PI) / 1500)])
    const pontos = linhaDoDesenho(volta)!
    expect(pontos.length).toBeGreaterThan(100)
    expect(pontos.length).toBeLessThanOrEqual(200)
    expect(pontos.flat().every((v) => v >= 0 && v <= 1)).toBe(true)
    expect(linhaDoDesenho([[0.5, 0.5]])).toBeNull()
    expect(linhaDoDesenho([[0.1, 0.5], [0.3, 0.5], [0.6, 0.5], [0.9, 0.5]])).toBeNull()
  })

  it('contornar a pintura: tudo o que está pintado fica dentro, com folga', () => {
    const [w, h] = [80, 50]
    const m = new Uint8Array(w * h)
    for (const [x, y] of [[20, 10], [60, 12], [58, 40], [22, 30], [40, 25]]) m[y * w + x] = 1
    const t: Tubo = { pontos: linhaEmVolta(m, w, h, 3)!, corte_inicial: 0, corte_final: 0, cortes: 1, linhas: h, colunas: w }
    const tubo = tuboNoCorte(t, 'axial', 0, w, h)
    expect(m.every((v, i) => !v || tubo[i])).toBe(true)
    expect(tubo[10 * w + 18]).toBe(1)
    expect(tubo[5 * w + 5]).toBe(0)
    expect(linhaEmVolta(new Uint8Array(w * h), w, h, 3)).toBeNull()
  })

  // O caso que levou ao pedido do Luciano: a semente segue a casca do osso, clara como a raiz.
  // Aqui sem a regra dos dentes de uma raiz (RDX-136), que so vale para eles
  it('semente em 3D na casca do osso: com a linha em volta do dente, não pinta fora dela, e acerta mais', () => {
    const { valores, dente } = arcada(100, { casca: true })
    const { colunas, linhas } = EXAME
    for (const d of [0, 1, 2, 3]) {
      const pontos = pontosDoRelatorio(d)
      const caixa = caixaDosPontos(pontos, EXAME, [MM, MM, MM])!
      const r = crescer3d({ valores: recortar(valores, new Float32Array(caixa.colunas * caixa.linhas * caixa.cortes), caixa), caixa, exame: EXAME, espacamento: [MM, MM, MM], pontos, umaRaiz: false })
      const dice = () => {
        let comum = 0
        r.mascara.forEach((v, i) => {
          const [x, y, z] = [caixa.coluna + (i % caixa.colunas), caixa.linha + (Math.floor(i / caixa.colunas) % caixa.linhas), caixa.corte + Math.floor(i / (caixa.colunas * caixa.linhas))]
          if (v && dente[x + colunas * (y + linhas * z)] === d + 1) comum++
        })
        return (2 * comum) / (r.voxels + dente.filter((v) => v === d + 1).length)
      }
      const sem = dice()
      // uma volta folgada (0,5 mm) em torno da coroa, como a pessoa desenharia
      const linha: Tubo = {
        pontos: Array.from({ length: 40 }, (_, i): PontoDaLinha => [((DENTES[d] + 4 * Math.cos((i * Math.PI) / 20)) / MM + 0.5) / colunas, ((9 + 4.5 * Math.sin((i * Math.PI) / 20)) / MM + 0.5) / linhas]),
        corte_inicial: 11, corte_final: 79, cortes: EXAME.cortes, linhas, colunas,
      }
      expect(segurarRegiao(r, linha, EXAME)).toBeGreaterThan(0)
      const com = dice()
      console.log(`dente ${d + 1}: Dice sem a linha ${sem.toFixed(3)}, com a linha ${com.toFixed(3)}`)
      const tubo = tuboNoCorte(linha, 'axial', 40, colunas, linhas)
      let fora = 0
      r.mascara.forEach((v, i) => {
        const z = caixa.corte + Math.floor(i / (caixa.colunas * caixa.linhas))
        if (v && (z < 11 || z > 79 || !tubo[caixa.coluna + (i % caixa.colunas) + colunas * (caixa.linha + (Math.floor(i / caixa.colunas) % caixa.linhas))])) fora++
      })
      expect(fora).toBe(0)
      expect(r.voxels).toBe(r.mascara.reduce((a, v) => a + v, 0))
      expect(com).toBeGreaterThan(sem)
    }
  }, 60_000)
})
