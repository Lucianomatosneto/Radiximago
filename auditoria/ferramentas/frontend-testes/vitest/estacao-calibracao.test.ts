// CALIBRACAO DAS MEDIDAS (06/12/2026, BUG-02): a escala corrigida nos
// metadados antes do motor; as proporcoes nao mudam, so a escala.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aplicarCalibracao, buscarEscala, comPixelProvisorio, mmPorPixelPelaLinha, pixelDoArquivo } from '../../../../frontend/src/lib/estacao/calibracao'

const corte = {
  '00280030': { vr: 'DS', Value: [1, 1] },
  '00200032': { vr: 'DS', Value: [-10, 20, 5] },
  '00180050': { vr: 'DS', Value: [1] },
  '00080018': { vr: 'UI', Value: ['1.2.3'] },
}

describe('calibracao', () => {
  it('multiplica pixel, posicao e espessura pelo fator; o resto nao muda', () => {
    const c = aplicarCalibracao(corte, 0.3)
    expect(c['00280030'].Value).toEqual([0.3, 0.3])
    expect(c['00200032'].Value).toEqual([-3, 6, 1.5])
    expect(c['00180050'].Value).toEqual([0.3])
    expect(c['00080018']).toBe(corte['00080018'])
    expect(corte['00280030'].Value).toEqual([1, 1]) // o original nao e alterado
  })

  it('arquivo sem tamanho do pixel: passa a ter o valor calibrado, e a distância entre cortes continua a do arquivo (RDX-057)', () => {
    const c = aplicarCalibracao({ '00200032': { vr: 'DS', Value: [0, 0, 2] }, '00180050': { vr: 'DS', Value: [0.5] } }, 0.25)
    expect(c['00280030'].Value).toEqual([0.25, 0.25])
    expect(c['00200032'].Value).toEqual([0, 0, 2])
    expect(c['00180050'].Value).toEqual([0.5])
    // sem calibracao: 1 mm por pixel, so para o motor montar o volume
    expect(comPixelProvisorio({})['00280030'].Value).toEqual([1, 1])
    expect(comPixelProvisorio(corte)).toBe(corte)
  })

  // RDX-071: o servidor divide pela largura do pixel (PixelSpacing[1]); aqui era pela altura
  it('pixel não quadrado: a calibração vale para a largura, e a proporção continua', () => {
    const c = aplicarCalibracao({ '00280030': { vr: 'DS', Value: [0.5, 0.4] }, '00200032': { vr: 'DS', Value: [-3, 4, 6] } }, 0.8)
    expect(c['00280030'].Value).toEqual([1, 0.8])
    expect(c['00200032'].Value).toEqual([-6, 8, 12])
  })

  it('pixel do arquivo e a conta pela linha', () => {
    expect(pixelDoArquivo(corte)).toBe(1)
    expect(pixelDoArquivo({})).toBeNull()
    // mediu 28 mm onde o real e 8,5 mm, com pixel de 1 mm em uso
    expect(mmPorPixelPelaLinha(1, 28, 8.5)).toBeCloseTo(0.3036, 3)
    expect(mmPorPixelPelaLinha(1, 0, 8.5)).toBeNull()
  })
})

describe('N1-04: a escala da série foi confirmada?', () => {
  const responder = (status: number, corpo: object) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(corpo), { status })))
  afterEach(() => vi.unstubAllGlobals())
  it.each([
    [200, { calibracao: { mm_por_pixel: 0.3 }, confirmada: true }, true],
    [200, { calibracao: null, confirmada: false }, false],
    [200, { calibracao: null, confirmada: null }, null], // gerada de uma calibrada
    [404, { detail: 'x' }, null], // o servidor nao conhece a serie
    [500, {}, false], // a calibracao nao foi aplicada: os mm saem na escala do arquivo
  ])('resposta %i %o: %s', async (status, corpo, esperado) => {
    responder(status, corpo)
    expect((await buscarEscala('1.2')).confirmada).toBe(esperado)
  })
  it('a rede ou o servidor falha e volta: a calibração vale (RDX-070)', async () => {
    const respostas = [() => { throw new TypeError('rede') }, () => new Response('{}', { status: 503 }), () => new Response(JSON.stringify({ calibracao: { mm_por_pixel: 0.3 }, confirmada: true }))]
    vi.stubGlobal('fetch', vi.fn(async () => respostas.shift()!()))
    expect(await buscarEscala('1.2')).toEqual({ calibracao: { mm_por_pixel: 0.3 }, confirmada: true })
  })
  it('resposta cortada no meio: pede de novo; se continuar, marca como não calibrado', async () => {
    const boa = JSON.stringify({ calibracao: { mm_por_pixel: 0.3 }, confirmada: true })
    let cortadas = 1
    vi.stubGlobal('fetch', vi.fn(async () => new Response(cortadas-- > 0 ? boa.slice(0, 20) : boa)))
    expect((await buscarEscala('1.2')).confirmada).toBe(true)
    cortadas = 9
    expect(await buscarEscala('1.2')).toEqual({ calibracao: null, confirmada: false })
  })
  it('recusa do servidor (404, 403) não é repetida', async () => {
    for (const status of [404, 403]) {
      const pedir = vi.fn(async () => new Response('{}', { status }))
      vi.stubGlobal('fetch', pedir)
      await buscarEscala('1.2')
      expect(pedir).toHaveBeenCalledTimes(1)
    }
  })
  it('sem rede: também sai na escala do arquivo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('rede') }))
    expect(await buscarEscala('1.2')).toEqual({ calibracao: null, confirmada: false })
  })
})
