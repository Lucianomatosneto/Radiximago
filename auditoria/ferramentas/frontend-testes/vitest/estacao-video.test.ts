// Video da Estacao (05/12/2026, item 13): a matematica do video
import { describe, expect, it } from 'vitest'
import {
  LIMITES_VIDEO, angulosDaRotacao, cortesDoVideo, duracaoDoVideo, escolherFormato, limparFps, limparSegundos, nomeDoVideo, tamanhoDoVideo,
} from '../../../../frontend/src/lib/estacao/video'

describe('cortes do video', () => {
  it('do primeiro ao ultimo (numeros da tela -> indices a partir de 0), em qualquer ordem', () => {
    expect(cortesDoVideo(1, 5, 10)).toEqual([0, 1, 2, 3, 4])
    expect(cortesDoVideo(5, 3, 10)).toEqual([4, 3, 2]) // de tras para frente
    expect(cortesDoVideo(7, 7, 10)).toEqual([6])
  })
  it('prende ao exame e ignora numeros ruins', () => {
    expect(cortesDoVideo(-3, 99, 4)).toEqual([0, 1, 2, 3])
    expect(cortesDoVideo(Number.NaN, 2, 4)).toEqual([0, 1])
    expect(cortesDoVideo(1, 5, 0)).toEqual([])
  })
  it('acima do teto: pula por igual, sempre com o primeiro e o ultimo', () => {
    const c = cortesDoVideo(1, 1000, 1000, 100)
    expect(c).toHaveLength(100)
    expect(c[0]).toBe(0)
    expect(c[99]).toBe(999)
    expect(c.every((v, i) => i === 0 || v > c[i - 1])).toBe(true)
    expect(cortesDoVideo(1, 2000, 2000)).toHaveLength(LIMITES_VIDEO.quadrosMax)
  })
})

describe('volta do 3D', () => {
  it('fps x segundos quadros, de 0 a quase 360 (sem repetir o 0)', () => {
    const a = angulosDaRotacao(10, 4)
    expect(a).toHaveLength(40)
    expect(a[0]).toBe(0)
    expect(a[39]).toBeCloseTo(351)
  })
  it('respeita os limites e o teto de quadros', () => {
    expect(angulosDaRotacao(1000, 1000)).toHaveLength(LIMITES_VIDEO.quadrosMax)
    expect(limparFps(0)).toBe(LIMITES_VIDEO.fpsMin)
    expect(limparFps(Number.NaN)).toBe(LIMITES_VIDEO.fpsPadrao)
    expect(limparSegundos(999)).toBe(LIMITES_VIDEO.segundosMax)
    expect(duracaoDoVideo(30, 12)).toBe(2.5)
  })
})

describe('arquivo do video', () => {
  it('prefere MP4; sem MP4, WebM; sem gravador, nada', () => {
    expect(escolherFormato(() => true)?.extensao).toBe('mp4')
    expect(escolherFormato((m) => m.startsWith('video/webm'))).toEqual({ mime: 'video/webm;codecs=vp9', extensao: 'webm' })
    expect(escolherFormato(() => false)).toBeNull()
    expect(escolherFormato(() => { throw new Error('x') })).toBeNull()
  })
  it('quadro com lado maior ate 1280 e numeros pares (exigencia do MP4)', () => {
    expect(tamanhoDoVideo(2561, 1441)).toEqual([1280, 720])
    expect(tamanhoDoVideo(801, 601)).toEqual([800, 600])
    expect(tamanhoDoVideo(0, 0)).toEqual([2, 2])
  })
  it('nome com o tipo, o plano e a data', () => {
    const quando = new Date(2026, 11, 5, 9, 7)
    expect(nomeDoVideo('cortes', 'axial', 'mp4', quando)).toBe('radix-cortes-axial-2026-12-05-0907.mp4')
    expect(nomeDoVideo('rotacao', 'tresD', 'webm', quando)).toBe('radix-rotacao-3d-2026-12-05-0907.webm')
  })
})
