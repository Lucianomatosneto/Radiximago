// DENTE RAPIDO, OS QUATRO LADOS COMO GUIA (RDX-206), do teste do Luciano de 28/12/2026 na versao
// 212: um clique errado tirava ate um terco da raiz, e faltava esmalte na coroa do molar.
import { describe, expect, it } from 'vitest'
import { calcularDente, type RegiaoDoDente } from '../../../../frontend/src/lib/denteRapido'
import { aspereza, boca, dice, ladosNoMesmoCorte, noCorte, pedidoDe, quartoMesial, TIPOS, type Boca } from './apoio-dentes-rapidos'

/** os quatro lados a `v` do caminho da coroa a ponta da raiz; a tela leva a 1/4 */
const ladosA = (b: Boca, v = 0.25) => {
  const { coroa, apices, mesial } = b.marcas
  const ponta = apices.reduce((s, p) => s + p.corte, 0) / apices.length
  return { marcas: ladosNoMesmoCorte(b, b.marcas, Math.round(coroa.corte + (ponta - coroa.corte) * v) - mesial.corte), ponta }
}
const area = (r: RegiaoDoDente, corte: number) => { const n = r.caixa.colunas * r.caixa.linhas; return r.mascara.subarray((corte - r.caixa.corte) * n, (corte - r.caixa.corte + 1) * n).reduce((s, v) => s + v, 0) }
const LADOS = [['mesial', 'coluna', 1], ['distal', 'coluna', -1], ['vestibular', 'linha', -1], ['lingual', 'linha', 1]] as const

describe('dente rápido, os lados como guia', () => {
  // No incisivo de baixo, 4 voxels sao um quarto da largura, e a raiz tem uns 55 pontos por corte: um corte
  // chega a mudar 38% (32% antes da RDX-202). O que se exige e o dente inteiro, e nao ficar pior que sem o numero
  it('incisivoInferior: com um lado 4 voxels fora do lugar, o dente continua certo, e melhor que com a conta dos outros dentes', () => {
    for (const osso of ['comum', 'parecido', 'casca'] as const) {
      const b = boca('incisivoInferior', { osso, grao: 150, inclina: [0.1, -0.4] })
      const { marcas, ponta } = ladosA(b)
      const inteiro = calcularDente(pedidoDe(b, marcas))
      const certo = dice(b, inteiro)
      const alturas = [0, 0.1, 0.3, 0.5, 0.7].map((v) => Math.round(marcas.mesial.corte + v * (ponta - marcas.mesial.corte)))
      for (const [lado, eixo, sinal] of LADOS) {
        const r = calcularDente(pedidoDe(b, { ...marcas, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * 4 } }))
        for (const corte of alturas) expect(Math.abs(area(r, corte) / area(inteiro, corte) - 1), `osso ${osso}, ${lado}, corte ${corte}`).toBeLessThanOrEqual(0.4)
      }
      const comErro = (dente?: number) => LADOS.map(([lado, eixo, sinal]) => dice(b, calcularDente(pedidoDe(b, { ...marcas, dente, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * 4 } }))))
      const [sem, com] = [comErro(), comErro(41)]
      expect(Math.min(...com), osso).toBeGreaterThan(certo - 0.04)
      // com borda na imagem, a raiz e medida nela, com ou sem o numero (RDX-229)
      expect(Math.min(...com), osso).toBeGreaterThanOrEqual(Math.min(...sem))
    }
  }, 120_000)

  it.each(TIPOS.filter((t) => t !== 'incisivoInferior'))('%s: um lado marcado 4 voxels fora do lugar muda pouco o dente', (tipo) => {
    for (const osso of ['comum', 'parecido', 'casca'] as const) {
      const b = boca(tipo, { osso, grao: 150, inclina: [0.1, -0.4] })
      const { marcas, ponta } = ladosA(b)
      const certo = calcularDente(pedidoDe(b, marcas))
      const alturas = [0, 0.1, 0.3, 0.5, 0.7].map((v) => Math.round(marcas.mesial.corte + v * (ponta - marcas.mesial.corte)))
      // para fora erra menos: basta um tipo de osso
      for (const erro of osso === 'parecido' ? [4, -4] : [4]) for (const [lado, eixo, sinal] of LADOS) {
        const r = calcularDente(pedidoDe(b, { ...marcas, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * erro } }))
        for (const corte of alturas) expect(Math.abs(area(r, corte) / area(certo, corte) - 1), `osso ${osso}, ${lado} ${erro > 0 ? 'para dentro' : 'para fora'}, corte ${corte}`).toBeLessThanOrEqual(0.15)
      }
    }
  }, 120_000)

  // 1a revisao do PR 788: o ponto certo ia para o canal, 7 voxels para dentro (Dice de 0,84 para 0,41)
  it.each(TIPOS)('%s com os lados marcados certos, mas na raiz: o canal não é tomado como borda', (tipo) => {
    for (const [osso, inclina] of [['comum', [0.1, -0.4]], ['parecido', [0.1, -0.15]], ['casca', [0.1, -0.4]]] as const) {
      const b = boca(tipo, { osso, grao: 150, inclina: [...inclina] })
      // um pouco abaixo do pior medido
      for (const v of [0.45, 0.55]) expect(dice(b, calcularDente(pedidoDe(b, ladosA(b, v).marcas))), `osso ${osso}, altura ${v}`).toBeGreaterThan(tipo === 'preMolarInferior' ? 0.76 : 0.85)
    }
  }, 120_000)

  // 2a e 3a revisoes do PR 788: o que enche o canal enganava o tom da dentina, e o ponto certo ia para
  // a borda dele. O pior caso caia de 0,95 para 0,26
  it.each([
    ['polpa larga', { polpa: 0.55 }], ['pino de metal', { pino: 8000 }], ['pino de metal mais claro', { pino: 12000 }],
    ['pino largo', { pino: 4000, polpa: 0.55 }], ['material claro como o esmalte', { pino: 2600, polpa: 0.55 }],
  ] as const)('dente com %s: o ponto não vai para a borda dele, e o clique errado ainda se corrige', (_, dentro) => {
    for (const tipo of ['incisivoSuperior', 'preMolarInferior'] as const) for (const osso of ['comum', 'parecido'] as const) {
      const b = boca(tipo, { osso, grao: 150, semente: 31, inclina: [0.1, -0.4], ...dentro })
      const caso = `${tipo}, osso ${osso}`
      // um pouco abaixo do pior medido
      for (const [v, minimo] of tipo === 'incisivoSuperior' ? [[0.45, 0.81], [0.52, 0.8]] : [[0.45, 0.78], [0.52, 0.74]]) expect(dice(b, calcularDente(pedidoDe(b, ladosA(b, v).marcas))), `${caso}, altura ${v}`).toBeGreaterThan(minimo)
      const { marcas } = ladosA(b)
      const certo = dice(b, calcularDente(pedidoDe(b, marcas)))
      const errado = dice(b, calcularDente(pedidoDe(b, { ...marcas, mesial: { ...marcas.mesial, coluna: marcas.mesial.coluna + 4 } })))
      expect(certo - errado, `${caso}, mesial 4 voxels para dentro`).toBeLessThan(0.05)
    }
  }, 120_000)

  // o esmalte continua no do dente vizinho, sem borda, e ia para ele: faltavam ate 19% da coroa
  it.each(TIPOS)('%s encostado nos vizinhos: a coroa sai com o esmalte dos lados, e sem o do vizinho', (tipo) => {
    for (const inclina of [[0.1, -0.15], [0.1, -0.4], [0.1, 0.4]] as [number, number][]) {
      const b = boca(tipo, { grao: 150, inclina })
      const { marcas } = ladosA(b)
      const r = calcularDente(pedidoDe(b, marcas))
      for (const v of [0.3, 0.5, 0.75]) {
        const { pintado, sobra } = noCorte(b, r, Math.round(marcas.mesial.corte + v * (marcas.coroa.corte - marcas.mesial.corte)))
        expect(pintado, `inclinado ${inclina}, altura ${v}`).toBeGreaterThan(0.93)
        expect(sobra, `inclinado ${inclina}, altura ${v}`).toBeLessThan(0.06)
      }
    }
  }, 60_000)

  // RDX-215, teste do Luciano de 28/12/2026 na versao 214 (dente 11): o esmalte da frente ficava sem
  // tinta. O "fora" entrava pelo contato com o dente vizinho e corria por dentro do esmalte
  it.each([['incisivoSuperior', true, 0], ['preMolarInferior', false, 4]] as const)('%s com o esmalte bem mais claro que a dentina: a coroa sai com ele inteiro', (tipo, gasta, erro) => {
    for (const esmalte of [2600, 3500]) for (const osso of ['comum', 'casca'] as const) for (const v of [0.18, 0.3]) {
      const b = boca(tipo, { osso, grao: 150, inclina: [0.1, -0.45], semente: 11, esmalte, gasta })
      const { marcas } = ladosA(b, v)
      const r = calcularDente(pedidoDe(b, { ...marcas, mesial: { ...marcas.mesial, coluna: marcas.mesial.coluna + erro } }))
      for (const altura of [0.2, 0.5, 0.8]) {
        const { pintado, sobra } = noCorte(b, r, Math.round(marcas.mesial.corte + altura * (marcas.coroa.corte - marcas.mesial.corte)))
        const caso = `esmalte ${esmalte}, osso ${osso}, lados a ${v}, altura ${altura}`
        expect(pintado, caso).toBeGreaterThan(0.93)
        expect(sobra, caso).toBeLessThan(0.1)
      }
    }
  }, 120_000)

  // Revisao do PR 799: a raiz ja alargada pela medida era alargada de novo pelo ponto
  it.each(['fraco', 'comum'] as const)('incisivo de corte triangular, osso %s: um ponto "dentro" perto da borda não pinta o osso', (osso) => {
    const b = boca('incisivoSuperior', { osso, grao: 150, inclina: [0.1, 0.15], gasta: true, triangular: true, semente: 11 })
    const { coroa, apices, mesial } = b.marcas
    const naAltura = (v: number) => Math.round(coroa.corte + v * (apices[0].corte - coroa.corte))
    const marcas = ladosNoMesmoCorte(b, b.marcas, naAltura(0.25) - mesial.corte, true)
    const antes = dice(b, calcularDente(pedidoDe(b, marcas)))
    const { colunas, linhas } = b.exame
    for (const v of [0.4, 0.55]) for (const daFrente of [true, false]) for (const aquem of [1, 2]) {
      const corte = naAltura(v)
      const doDente = Array.from({ length: colunas * linhas }, (_, i) => i).filter((i) => b.certo[corte * colunas * linhas + i])
      const fileiras = doDente.map((i) => Math.floor(i / colunas))
      const noAlto = daFrente === b.marcas.vestibular.linha < b.marcas.lingual.linha
      const linha = noAlto ? Math.min(...fileiras) + aquem : Math.max(...fileiras) - aquem
      const nela = doDente.filter((i) => Math.floor(i / colunas) === linha).map((i) => i % colunas)
      const r = calcularDente(pedidoDe(b, { ...marcas, extras: [{ coluna: nela[Math.floor(nela.length / 2)], linha, corte, dentro: true }] }))
      const caso = `altura ${v}, ${daFrente ? 'frente' : 'palato'}, ${aquem} aquem`
      expect(dice(b, r), caso).toBeGreaterThan(antes - 0.006)
      expect(noCorte(b, r, corte).sobra, caso).toBeLessThan(0.08)
    }
  }, 120_000)

  // Revisao do PR 799: ali a forma acaba perto do meio, e o ponto era tido como longe demais. Na 215: 0,83
  it('incisivo de corte triangular, raiz e osso de tons iguais: o ponto "dentro" onde falta tinta na frente corrige também os cortes vizinhos', () => {
    const notas = [0.4, 0.55].flatMap((v) => [[0.1, 0.15], [0.03, 0.45]].map((inclina) => {
      const b = boca('incisivoSuperior', { osso: 'parecido', grao: 150, inclina: inclina as [number, number], gasta: true, triangular: true, semente: 11, espessura: 1.1 })
      const { coroa, apices, mesial } = b.marcas
      const naAltura = (x: number) => Math.round(coroa.corte + x * (apices[0].corte - coroa.corte))
      const marcas = ladosNoMesmoCorte(b, b.marcas, naAltura(0.25) - mesial.corte, true)
      const [corte, { colunas, linhas }] = [naAltura(v), b.exame]
      const doDente = Array.from({ length: colunas * linhas }, (_, i) => i).filter((i) => b.certo[corte * colunas * linhas + i])
      const fileiras = doDente.map((i) => Math.floor(i / colunas))
      const linha = b.marcas.vestibular.linha < b.marcas.lingual.linha ? Math.min(...fileiras) + 1 : Math.max(...fileiras) - 1
      const nela = doDente.filter((i) => Math.floor(i / colunas) === linha).map((i) => i % colunas)
      return dice(b, calcularDente(pedidoDe(b, { ...marcas, extras: [{ coluna: nela[Math.floor(nela.length / 2)], linha, corte, dentro: true }] })))
    }))
    expect(notas.reduce((s, v) => s + v, 0) / notas.length).toBeGreaterThan(0.83)
  }, 120_000)

  // RDX-229, teste do Luciano de 29/12/2026 na versao 215 (dente 11): a raiz e mais espessa da frente para tras do que
  // a coroa faz esperar, e o corte e largo na frente e estreito atras. Faltava o lado do palato, e um ponto errado
  // em 4 voxels tirava 39% da raiz
  it.each(['fraco', 'comum'] as const)('incisivo de corte triangular, osso %s: a raiz sai inteira também do lado do palato, e um clique errado quase não a muda', (osso) => {
    for (const inclina of [[0.03, 0.45], [0.1, 0.15]] as [number, number][]) {
      const b = boca('incisivoSuperior', { osso, grao: 150, inclina, gasta: true, triangular: true, semente: 11 })
      const { coroa, apices, mesial } = b.marcas
      const naAltura = (v: number) => Math.round(coroa.corte + v * (apices[0].corte - coroa.corte))
      const marcas = ladosNoMesmoCorte(b, b.marcas, naAltura(0.25) - mesial.corte, true)
      const certo = calcularDente(pedidoDe(b, marcas))
      // os cortes 123, 135, 150 e 165 do exame dele
      for (const [v, minimo] of [[0.15, 0.95], [0.3, 0.95], [0.49, 0.93], [0.69, 0.87]]) {
        const { pintado, sobra } = noCorte(b, certo, naAltura(v))
        expect(pintado, `inclinado ${inclina}, altura ${v}`).toBeGreaterThan(minimo)
        expect(sobra, `inclinado ${inclina}, altura ${v}`).toBeLessThan(0.06)
      }
      for (const [lado, eixo, sinal] of LADOS) for (const erro of [4, -4]) {
        const r = calcularDente(pedidoDe(b, { ...marcas, [lado]: { ...marcas[lado], [eixo]: marcas[lado][eixo] + sinal * erro } }))
        for (const v of [0.3, 0.49, 0.69]) expect(Math.abs(area(r, naAltura(v)) / area(certo, naAltura(v)) - 1), `inclinado ${inclina}, ${lado} ${erro}, altura ${v}`).toBeLessThan(0.15)
      }
    }
  }, 120_000)

  // RDX-230, teste do Luciano de 29/12/2026 na versao 215 (dente 46). As medidas sao as dos pontos dele: a coroa
  // cai para mesial, a cuspide marcada e a distal, a 3,9 mm do meio, e a linha escudo passa rente ao dente. O miolo da
  // coroa seguia a cuspide, e no lado mesial faltavam ate 50% do esmalte
  it.each([['molarInferior', 0.975, 0.9, 0.98], ['molarSuperior', 0.91, 0.75, 0.94]] as const)('%s com a cúspide distal marcada e a linha escudo justa: a coroa sai com o esmalte mesial', (tipo, noTodo, noPior, daCoroa) => {
    for (const osso of ['comum', 'fraco'] as const) for (const semente of [11, 23]) {
      const b = boca(tipo, { osso, grao: 150, inclina: [-0.28, -0.24], cuspide: [3.9, -1.8], folga: 0.3, sulcos: 1, semente })
      const { marcas } = ladosA(b)
      const r = calcularDente(pedidoDe(b, marcas))
      const cortes = Array.from({ length: 13 }, (_, i) => Math.round(marcas.mesial.corte + (i / 16) * (marcas.coroa.corte - marcas.mesial.corte)))
      const partes = cortes.map((corte) => quartoMesial(b, r, corte))
      const caso = `osso ${osso}, semente ${semente}`
      expect(partes.reduce((s, v) => s + v, 0) / partes.length, caso).toBeGreaterThan(noTodo)
      // num corte so, um voxel a menos no contato ja sao uns 10%
      expect(Math.min(...partes), caso).toBeGreaterThan(noPior)
      for (const corte of cortes) expect(noCorte(b, r, corte).pintado, `${caso}, corte ${corte}`).toBeGreaterThan(daCoroa)
    }
  }, 120_000)

  // Entre dois esmaltes encostados, a divisa ficava no meio da descida do tom, 1 voxel antes do fundo do vale
  it.each(['molarInferior', 'molarSuperior'] as const)('%s encostado nos vizinhos: a tinta vai até o encontro dos dois esmaltes', (tipo) => {
    const partes = [11, 23].flatMap((semente) => ([[0.1, -0.15], [0, 0], [-0.1, 0.1]] as [number, number][]).flatMap((inclina) => {
      const b = boca(tipo, { grao: 150, inclina, semente })
      const { marcas } = ladosA(b)
      const r = calcularDente(pedidoDe(b, marcas))
      return [0.3, 0.4, 0.5, 0.6].map((v) => quartoMesial(b, r, Math.round(marcas.mesial.corte + v * (marcas.coroa.corte - marcas.mesial.corte))))
    }))
    expect(Math.min(...partes)).toBeGreaterThan(0.94)
    expect(partes.reduce((s, v) => s + v, 0) / partes.length).toBeGreaterThan(0.977)
  }, 60_000)

  // 2a revisao do PR 802: com metal forte na imagem, o osso ao lado da raiz tem quase o tom da dentina, e passava por esmalte
  it('molar com pino de metal e osso pouco contrastado: a tinta não passa da raiz para o osso', () => {
    const b = boca('molarInferior', { osso: 'fraco', pino: 6000, sulcos: 0.5, inclina: [0.07, 0.06], semente: 3 })
    const { marcas } = ladosA(b)
    const r = calcularDente(pedidoDe(b, marcas))
    const daRaiz = Array.from({ length: marcas.mesial.corte - r.caixa.corte }, (_, i) => r.caixa.corte + i).filter((k) => noCorte(b, r, k).pintado > 0)
    expect(daRaiz.length).toBeGreaterThan(20)
    expect(daRaiz.reduce((s, k) => s + noCorte(b, r, k).sobra, 0) / daRaiz.length).toBeLessThan(0.03)
  })

  // O aviso parava antes do fim da raiz, justo onde mais falta tinta
  it.each([...TIPOS.map((t) => [t, 0.3] as const), ['incisivoInferior', 1] as const])('RDX-228, %s com raiz e osso de tons iguais e voxel dito de %s mm: o aviso de forma estimada vai até a ponta da raiz', (tipo, mm) => {
    const b = { ...boca(tipo, { osso: 'parecido', erro: 0 }), espacamento: [mm, mm, mm] as [number, number, number] } // 1 mm: exame sem calibracao
    const m = ladosNoMesmoCorte(b, b.marcas)
    const { estimados } = calcularDente(pedidoDe(b, m))
    for (const { corte } of m.apices) expect(estimados.some(([de, ate]) => corte >= de && corte <= ate), `ponta no corte ${corte}, aviso ${JSON.stringify(estimados)}`).toBe(true)
  })

  // Teste do Luciano na v222 (dente 15): nodulos num lado da raiz, e sulcos ao longo dela
  it.each([['preMolarSuperior', 0.5, 0.963], ['incisivoSuperior', 0.44, 0.969], ['preMolarInferior', 0.48, 0.96]] as const)('RDX-300, %s com grumos claros de osso encostados na raiz: a superfície sai lisa', (tipo, teto, minimo) => {
    const b = boca(tipo, { grao: 200, trabeculas: 0.45, erro: 0 })
    const r = calcularDente(pedidoDe(b, ladosNoMesmoCorte(b, b.marcas)))
    expect(aspereza(b, r)).toBeLessThan(teto)
    expect(dice(b, r)).toBeGreaterThan(minimo)
  })

  // Achado da revisao do PR 884: alisar tudo piorava a raiz que ja estava certa (0,973 e 0,981)
  it.each([['incisivoSuperior', true, 0.982], ['preMolarSuperior', false, 0.9825]] as const)('RDX-300, %s sem grumos (triangular: %s): a raiz quase não muda', (tipo, triangular, minimo) => {
    const b = boca(tipo, { triangular, erro: 0 })
    expect(dice(b, calcularDente(pedidoDe(b, ladosNoMesmoCorte(b, b.marcas))))).toBeGreaterThan(minimo)
  })

  // RDX-306: em dentes reais de tomografias publicas, faltava tinta em pedacos do mesmo tom do dente. A forma esperada tem a
  // raiz quase reta; na curva, a tinta parava antes do lado de fora
  it.each([
    ['incisivoInferior', 3, 7, 0.795], ['incisivoInferior', 3, 3, 0.795], ['incisivoInferior', -3, 7, 0.89], ['preMolarSuperior', 4, 7, 0.91],
  ] as const)('RDX-306, %s com a raiz curva (%s mm, semente %s): a tinta segue a curva', (tipo, curva, semente, minimo) => {
    const b = boca(tipo, { curva, semente, erro: 0 })
    expect(dice(b, calcularDente(pedidoDe(b, ladosNoMesmoCorte(b, b.marcas))))).toBeGreaterThan(minimo)
  })

  // Achado da revisao do PR 788: o metal largo ocupava o lugar em que se mede a dentina
  it.each([['molarInferior', 0.943], ['molarSuperior', 0.905]] as const)('RDX-223, %s com metal de 65%% da largura e osso pouco contrastado: o dente continua inteiro', (tipo, minimo) => {
    const b = boca(tipo, { osso: 'fraco', pino: 12000, polpa: 0.65, erro: 0 })
    expect(dice(b, calcularDente(pedidoDe(b, ladosNoMesmoCorte(b, b.marcas))))).toBeGreaterThan(minimo)
  })

  // O miolo que nao segue mais a cuspide chegava ao ar por cima da parte mais baixa da coroa, e aos sulcos
  it('molar inclinado, com sulcos: o ar acima da face de cima não é pintado', () => {
    for (const [inclina, cuspide] of [[[-0.28, -0.21], [-2.9, -1.8]], [[0.17, 0.32], [2.7, 2.4]]] as [number, number][][]) {
      const b = boca('molarInferior', { inclina, cuspide, folga: 0.8, sulcos: 1, semente: 41 })
      const r = calcularDente(pedidoDe(b, ladosA(b).marcas))
      let [noAr, n] = [0, 0]
      for (let k = 0; k < r.caixa.cortes; k++) for (let j = 0; j < r.caixa.linhas; j++) for (let x = 0; x < r.caixa.colunas; x++, n++) {
        const i = x + r.caixa.coluna + b.exame.colunas * (j + r.caixa.linha + b.exame.linhas * (k + r.caixa.corte))
        if (r.mascara[n] && b.valores[i] < 0) noAr++
      }
      expect(noAr / r.voxels, `inclinado ${inclina}`).toBeLessThan(0.01)
    }
  }, 60_000)

  // RDX-249, teste do Luciano de 30/12/2026 (dente 15): a coroa saia aberta, sem o esmalte das cuspides. Em exame
  // artificial acontece com os lados marcados abaixo da parte mais larga da coroa, ou a cuspide antes da ponta
  it.each([
    ['preMolarSuperior', 0.4, 0], ['preMolarSuperior', 0.45, 0], ['preMolarSuperior', 0.25, 2], ['preMolarSuperior', 0.4, 2],
    ['preMolarInferior', 0.4, 2], ['molarSuperior', 0.4, 2],
  ] as const)('%s com os lados a %s do caminho e a cúspide marcada %s mm antes da ponta: a coroa sai fechada', (tipo, v, antes) => {
    for (const osso of ['comum', 'fraco'] as const) {
      const b = boca(tipo, { osso, grao: 150, sulcos: 1.5, semente: 11 })
      const { marcas, ponta } = ladosA(b, v)
      const paraRaiz = Math.sign(ponta - marcas.coroa.corte)
      const r = calcularDente(pedidoDe(b, { ...marcas, coroa: { ...marcas.coroa, corte: marcas.coroa.corte + paraRaiz * Math.round(antes / 0.3) } }))
      const caso = `osso ${osso}`
      // o topo da coroa, da ponta marcada certa ate 2,5 mm para a raiz
      const topo = [2, 3, 4, 5, 6, 7, 8].map((k) => noCorte(b, r, marcas.coroa.corte + paraRaiz * k).pintado)
      expect(Math.min(...topo), caso).toBeGreaterThan(0.8)
      expect(topo.reduce((s, x) => s + x, 0) / topo.length, caso).toBeGreaterThan(0.92)
      expect(dice(b, r), caso).toBeGreaterThan(0.955)
    }
  }, 60_000)

  it('pré-molar de cima marcado como a tela conduz: coroa e raiz escavada saem certas', () => {
    for (const osso of ['comum', 'fraco'] as const) {
      const b = boca('preMolarSuperior', { osso, grao: 150, sulcos: 1.5, semente: 11 })
      expect(dice(b, calcularDente(pedidoDe(b, ladosA(b).marcas))), osso).toBeGreaterThan(0.97)
    }
  }, 60_000)
})
