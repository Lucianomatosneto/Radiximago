// SEMENTE EM 3D (R-04 / RDX-042). Meta do Luciano: um dente com Dice de 0,90 ou mais
// no exame sintetico, com pontos dentro e fora.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { caixaDosPontos, crescer3d, denteDeUmaRaiz, lugarNoPlano, noPlano, voxelDoPlano, type Ponto3d, type Regiao3d, type Tamanho3d } from '../../../../frontend/src/lib/sementes3d'
import { arcada, DENTES, EXAME, MM, pontosDoDente, pontosDoRelatorio, recortar } from './apoio-arcada-sintetica'
function dice(exame: ReturnType<typeof arcada>, dente: number, pontos: Ponto3d[], { umaRaiz = true, mm = [MM, MM, MM] }: { umaRaiz?: boolean; mm?: [number, number, number] } = {}) {
  const espacamento = mm
  const caixa = caixaDosPontos(pontos, EXAME, espacamento, umaRaiz)!
  const n = caixa.colunas * caixa.linhas * caixa.cortes
  const r = crescer3d({ valores: recortar(exame.valores, new Float32Array(n), caixa), caixa, exame: EXAME, espacamento, pontos, umaRaiz })
  const certo = recortar(exame.dente, new Uint8Array(n), caixa)
  // o dente inteiro, e nao so o que coube na caixa
  const total = exame.dente.reduce((s, v) => s + (v === dente + 1 ? 1 : 0), 0)
  const comum = certo.reduce((s, v, i) => s + (v === dente + 1 && r.mascara[i] ? 1 : 0), 0)
  // so a coroa (acima do colo, a 16 mm), onde a regra do vazamento nao pode mexer
  const porCorte = caixa.colunas * caixa.linhas
  const naCoroa = { certo: 0, pintado: 0, comum: 0 }
  for (let i = Math.max(0, Math.round(16 / MM) - caixa.corte) * porCorte; i < n; i++) {
    const [c, p] = [certo[i] === dente + 1, !!r.mascara[i]]
    naCoroa.certo += Number(c); naCoroa.pintado += Number(p); naCoroa.comum += Number(c && p)
  }
  return { dice: (2 * comum) / (total + r.voxels), coroa: (2 * naCoroa.comum) / (naCoroa.certo + naCoroa.pintado), r }
}

describe('semente em 3D na arcada sintética', () => {
  it.each([[100, true], [200, true], [100, false], [200, false]])('cada um dos 4 dentes, encostados nos vizinhos, com grão de %i (dente de uma raiz: %s): Dice de 0,90 ou mais', (grao, umaRaiz) => {
    const exame = arcada(grao)
    for (let d = 0; d < DENTES.length; d++) {
      const { dice: valor, r } = dice(exame, d, pontosDoDente(d), { umaRaiz })
      expect(valor, `dente ${d + 1}`).toBeGreaterThanOrEqual(0.96)
      expect(r.aviso, `dente ${d + 1}`).toBeNull()
    }
  })

  it('com metade dos pontos ainda passa de 0,90', () => {
    const exame = arcada(150)
    const todos = pontosDoDente(1)
    // 2 dentro (coroa e ponta da raiz), 1 em cada vizinho, 1 no osso e 1 no ar
    expect(dice(exame, 1, [todos[0], todos[2], todos[3], todos[4], todos[5], todos[7]]).dice).toBeGreaterThanOrEqual(0.9)
  })

  it('corte mais espaço que o pixel: a distância é contada em mm', () => {
    // tom unico: sem borda, a divisa fica no meio do caminho, em mm
    const caixa = { coluna: 0, linha: 0, corte: 0, colunas: 21, linhas: 21, cortes: 21 }
    const pontos: Ponto3d[] = [{ coluna: 10, linha: 10, corte: 10, dentro: true }, { coluna: 20, linha: 10, corte: 10, dentro: false }, { coluna: 10, linha: 10, corte: 15, dentro: false }]
    const r = crescer3d({ valores: new Float32Array(21 ** 3), caixa, exame: caixa, espacamento: [0.5, 0.5, 1], pontos })
    const em = (x: number, y: number, z: number) => r.mascara[x + 21 * (y + 21 * z)]
    expect([em(14, 10, 10), em(16, 10, 10)]).toEqual([1, 0]) // 5 mm entre os pontos: divisa em 2,5
    expect([em(10, 10, 12), em(10, 10, 13)]).toEqual([1, 0]) // idem, com cortes de 1 mm
  })

  it('avisa quando a estrutura chega ao limite da caixa, mas não na beira do exame', () => {
    const valores = new Float32Array(1000)
    const [caixa, pontos] = [{ coluna: 0, linha: 0, corte: 0, colunas: 10, linhas: 10, cortes: 10 }, [{ coluna: 5, linha: 5, corte: 5, dentro: true }]]
    expect(crescer3d({ valores, caixa, exame: { colunas: 10, linhas: 10, cortes: 10 }, espacamento: [1, 1, 1], pontos }).aviso).toBeNull()
    const fina = { coluna: 0, linha: 0, corte: 0, colunas: 3, linhas: 3, cortes: 10 }
    const aoLongo = [{ coluna: 1, linha: 1, corte: 2, dentro: true }, { coluna: 1, linha: 1, corte: 6, dentro: true }]
    expect(crescer3d({ valores: new Float32Array(90), caixa: fina, exame: { colunas: 3, linhas: 3, cortes: 11 }, espacamento: [1, 1, 1], pontos: aoLongo }).aviso).toBe('cortada')
    // RDX-146: com um so ponto dentro nao ha ponta nem lado; dizia sempre "cortada"
    for (const exame of [{ colunas: 10, linhas: 10, cortes: 11 }, { colunas: 14, linhas: 14, cortes: 10 }]) {
      expect(crescer3d({ valores, caixa, exame, espacamento: [1, 1, 1], pontos }).aviso).toBe('semDirecao')
    }
  })

  it('voxel muito pequeno: a folga diminui, e um dente de 22 mm ainda cabe', () => {
    const exame = { colunas: 800, linhas: 800, cortes: 800 }
    const pontos = [{ coluna: 300, linha: 300, corte: 100, dentro: true }, { coluna: 480, linha: 420, corte: 320, dentro: false }]
    const c = caixaDosPontos(pontos, exame, [0.1, 0.1, 0.1])!
    expect(c.colunas * c.linhas * c.cortes).toBeLessThanOrEqual(12_000_000)
    expect([c.coluna, c.corte]).toEqual([280, 80]) // 2 mm de folga, e nao 8
  })

  it('pontos espalhados demais: recusa em vez de travar', () => {
    const exame = { colunas: 600, linhas: 600, cortes: 600 }
    expect(caixaDosPontos([{ coluna: 0, linha: 0, corte: 0, dentro: true }, { coluna: 599, linha: 599, corte: 599, dentro: false }], exame, [0.2, 0.2, 0.2])).toBeNull()
  })
})

// RDX-136: no exame real, a semente vazou da raiz para o osso, de tom parecido
describe('raiz e osso de tons parecidos', () => {
  const [exame, comGrao] = [arcada(100, { ossoParecido: true }), arcada(200, { ossoParecido: true })]

  // Sem calibracao, o mm do arquivo pode estar errado, por igual ou so no plano: sem
  // tamanho de pixel vale 1 mm, e a distancia entre cortes vem certa
  const ESCALAS: [string, [number, number, number]][] = [['certa', [MM, MM, MM]], ['1 mm em tudo', [1, 1, 1]], ['1 mm só no plano', [1, 1, MM]]]
  it.each(ESCALAS.flatMap(([nome, mm]) => [[nome, 'do teste', mm, pontosDoDente], [nome, 'do relatório', mm, pontosDoRelatorio]] as const))('escala do arquivo %s, pontos %s: a pintura fica no dente, com a coroa inteira', (_e, _p, mm, marcar) => {
    for (const e of [exame, comGrao]) for (const d of mm[0] === MM ? [0, 1, 2, 3] : [0, 2]) {
      const { dice: valor, coroa, r } = dice(e, d, marcar(d), { mm: [...mm] })
      // com a escala certa, era de 0,44 a 0,69. Errada so no plano, sobra um caso em 0,75: vazou pouco, e a conta nao e refeita
      expect(valor, `dente ${d + 1}`).toBeGreaterThanOrEqual(mm[0] === mm[2] ? 0.87 : 0.74)
      if (mm[0] !== MM) continue
      expect(coroa, `coroa do dente ${d + 1}`).toBeGreaterThanOrEqual(0.945)
      expect(r.aviso).toBeNull()
    }
  }, 120_000)

  // Teste do Luciano de 25/12: a tinta seguiu a casca do osso (cortical), fina e clara como a
  // raiz. A regra nao reconhecia de que lado estava a coroa, porque a casca tambem e clara, e
  // nao contava como osso o que e fino
  it('raiz encostada na casca do osso, clara como ela: a pintura não segue a casca', () => {
    for (const grao of [100, 200]) {
      const casca = arcada(grao, { casca: true })
      const semRegra = dice(casca, 1, pontosDoRelatorio(1), { umaRaiz: false })
      expect(semRegra.dice, 'o exame precisa mostrar o vazamento').toBeLessThan(0.7)
      for (const mm of [MM, 1]) for (const d of [0, 1, 2, 3]) {
        const { dice: valor, coroa, r } = dice(casca, d, pontosDoRelatorio(d), { mm: [mm, mm, mm] })
        expect(valor, `grão ${grao}, voxel de ${mm} mm, dente ${d + 1}`).toBeGreaterThanOrEqual(0.88) // era de 0,62 a 0,94
        expect(coroa, `coroa do dente ${d + 1}`).toBeGreaterThanOrEqual(0.945)
        // com o mm errado, um pouco de tinta ainda encosta no limite num dos casos: o aviso pede para conferir
        if (mm === MM) expect(r.aviso).toBeNull()
      }
    }
  }, 120_000)

  // Revisao do PR 733: sem o esmalte, as duas pontas do dente tem tom parecido. A regra deixava
  // de agir, e o vazamento voltava
  it('dente gasto, sem esmalte: a pintura ainda é contida, e a tela pede para conferir a coroa', () => {
    const casos = [
      { arco: arcada(100, { ossoParecido: true, gasto: 1 }), dente: 1 }, // era 0,58
      { arco: arcada(100, { ossoParecido: true, gasto: 3 }), dente: 3 }, // era 0,56
      { arco: arcada(100, { casca: true, gasto: 3 }), dente: 3 }, // era 0,62
      { arco: arcada(100, { casca: true, gasto: 0, pontaClara: true }), dente: 0 },
    ]
    for (const { arco, dente } of casos) {
      const semRegra = dice(arco, dente, pontosDoRelatorio(dente), { umaRaiz: false })
      expect(semRegra.dice, 'o exame precisa mostrar o vazamento').toBeLessThan(0.7)
      const { dice: valor, coroa, r } = dice(arco, dente, pontosDoRelatorio(dente))
      expect(valor, `dente ${dente + 1}`).toBeGreaterThanOrEqual(0.88)
      expect(coroa, `coroa do dente ${dente + 1}`).toBeGreaterThanOrEqual(0.9)
      expect(r.aviso).toBe('tirou')
    }
  }, 120_000)

  // Nada claro em nenhuma das pontas: a contagem dava 0 a 0, e a regra parava de agir
  it('nenhum dente com esmalte: a pintura ainda é contida, marque-se da raiz para a coroa ou ao contrário', () => {
    const arco = arcada(100, { casca: true, gasto: 'todos' })
    for (const dente of [0, 1, 2, 3]) for (const ordem of ['coroa primeiro', 'raiz primeiro']) {
      const pontos = ordem === 'raiz primeiro' ? pontosDoDente(dente).reverse() : pontosDoDente(dente)
      const { dice: valor, coroa, r } = dice(arco, dente, pontos)
      expect(valor, `dente ${dente + 1}, ${ordem}`).toBeGreaterThanOrEqual(0.78) // era de 0,60 a 0,67
      expect(coroa, `coroa do dente ${dente + 1}, ${ordem}`).toBeGreaterThanOrEqual(0.9)
      expect(r.aviso).toBe('tirou')
    }
  }, 120_000)

  it('onde a conta não vaza, a regra não muda nem um ponto', () => {
    const comum = arcada(100)
    const [com, sem] = [true, false].map((umaRaiz) => {
      const caixa = caixaDosPontos(pontosDoRelatorio(1), EXAME, [MM, MM, MM])!
      return crescer3d({ valores: recortar(comum.valores, new Float32Array(caixa.colunas * caixa.linhas * caixa.cortes), caixa), caixa, exame: EXAME, espacamento: [MM, MM, MM], pontos: pontosDoRelatorio(1), umaRaiz })
    })
    expect(com.voxels).toBe(sem.voxels)
    expect(com.mascara.every((v, i) => v === sem.mascara[i])).toBe(true)
  })

  it('molar ou outra estrutura, sem a regra, ainda vaza: o aviso fala em vazamento, e não em corte', () => {
    const { dice: valor, r } = dice(exame, 1, pontosDoRelatorio(1), { umaRaiz: false })
    expect(valor).toBeLessThan(0.7)
    expect(r.aviso).toBe('vazou')
  })

  it('pontos só na raiz: a coroa fica de fora pela ponta, e o aviso fala em corte', () => {
    const { r } = dice(arcada(100), 1, pontosDoDente(1).filter((p) => !p.dentro || p.corte < 45).filter((p) => p.dentro || p.corte < 40), { umaRaiz: false })
    expect(r.aviso).toBe('cortada')
  })

  it('um ponto só no dente não diz o tamanho dele: a regra não corta nada', () => {
    const caixa = { coluna: 0, linha: 0, corte: 0, colunas: 41, linhas: 41, cortes: 41 }
    const pontos: Ponto3d[] = [{ coluna: 20, linha: 20, corte: 20, dentro: true }, { coluna: 0, linha: 20, corte: 20, dentro: false }]
    const pedido = { valores: new Float32Array(41 ** 3), caixa, exame: caixa, espacamento: [1, 1, 1] as [number, number, number], pontos }
    expect(crescer3d({ ...pedido, umaRaiz: true }).voxels).toBe(crescer3d(pedido).voxels)
  })

  it('a regra vale só para dente de uma raiz, pelo nome sugerido em cada idioma', () => {
    // molar e largo: um ponto num lado so fazia a regra cortar o outro (revisao do PR 724)
    expect(['Dente 45', 'Dente 11', 'dente 53', 'Tooth 33', 'Diente 25', 'Dent 84'].map(denteDeUmaRaiz)).toEqual([true, true, true, true, true, false])
    expect(['Dente', 'Dente 46', 'Dente 18', 'Lesão 45', 'Canal radicular 45', 'Osso', 'Dentina 45', 'Dente 451'].some(denteDeUmaRaiz)).toBe(false)
    // o nome sugerido e o do arquivo de textos: se mudar la, muda aqui
    for (const idioma of ['pt', 'en', 'es', 'fr']) {
      const { dente, ...outros } = JSON.parse(readFileSync(path.resolve(__dirname, `../../../../frontend/messages/${idioma}.json`), 'utf8')).Segmentacao.tipos as Record<string, string>
      expect(denteDeUmaRaiz(`${dente} 45`), idioma).toBe(true)
      expect(Object.values(outros).some((n) => denteDeUmaRaiz(`${n} 45`)), idioma).toBe(false)
    }
  })

  it('escala errada só no plano: a caixa ainda deixa o vazamento aparecer', () => {
    const pontos = pontosDoRelatorio(1).map((p) => ({ ...p, linha: p.linha + 100 })) // longe da beira do exame
    const caixa = caixaDosPontos(pontos, { colunas: 400, linhas: 400, cortes: 400 }, [1, 1, MM], true)!
    // 50 cortes entre os pontos de dentro: o alcance e de 17,5 voxels, e 8 mm seriam 8
    expect(Math.min(...pontos.map((p) => p.linha)) - caixa.linha).toBeGreaterThanOrEqual(18)
  })

  it('voxel muito pequeno, num dente: a folga diminui em vez de recusar', () => {
    const grande = { colunas: 900, linhas: 900, cortes: 900 }
    const pontos = [{ coluna: 400, linha: 400, corte: 300, dentro: true }, { coluna: 400, linha: 400, corte: 600, dentro: true }, { coluna: 480, linha: 420, corte: 500, dentro: false }]
    const c = caixaDosPontos(pontos, grande, [0.08, 0.08, 0.08], true)!
    expect(c.colunas * c.linhas * c.cortes).toBeLessThanOrEqual(12_000_000)
  })
})

describe('o mesmo voxel nos três planos', () => {
  const exame = { colunas: 6, linhas: 5, cortes: 4 }
  // um unico voxel pintado, na coluna 4, linha 1, corte 3 (o mais alto)
  const alvo = { coluna: 4, linha: 1, corte: 3 }
  const r: Regiao3d = { caixa: { coluna: 3, linha: 1, corte: 2, colunas: 2, linhas: 2, cortes: 2 }, mascara: Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0]), voxels: 1, aviso: null }
  const pintados = (m: Uint8Array | null) => Array.from(m ?? []).flatMap((v, i) => (v ? [i] : []))

  it.each([['axial', 3, 6, 5, 1 * 6 + 4], ['sagital', 4, 5, 4, 0 * 5 + 1], ['coronal', 1, 6, 4, 0 * 6 + 4]] as const)('%s: aparece no corte %i, com o alto do paciente em cima', (plano, corte, largura, altura, i) => {
    expect(pintados(noPlano(r, exame, plano, corte, largura, altura))).toEqual([i])
    expect(noPlano(r, exame, plano, corte === 0 ? 1 : corte - 1, largura, altura)).toBeNull()
    const lugar = lugarNoPlano(plano, alvo, exame)
    expect(lugar.corte).toBe(corte)
    expect(voxelDoPlano(plano, corte, lugar.u, lugar.v, exame)).toEqual(alvo)
  })

  it('máscara menor que o corte (imagem acima de 1024): no mesmo lugar', () => {
    const grande: Regiao3d = { caixa: { coluna: 0, linha: 0, corte: 0, colunas: 3, linhas: 5, cortes: 1 }, mascara: new Uint8Array(15).fill(1), voxels: 15, aviso: null }
    expect(pintados(noPlano(grande, exame, 'axial', 0, 2, 1))).toEqual([0]) // a metade esquerda
  })
})
