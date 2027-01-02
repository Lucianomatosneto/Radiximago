// @vitest-environment node
//
// PILHA 2D (13/12/2026): camada de dados do visualizador 2D nativo.
// resolverSerie escolhe qual serie abrir (a dada, ou a 1a com cortes do estudo
// quando o 2D nao traz SeriesInstanceUID) e carregarPilha2d monta os cortes.
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../../frontend/src/lib/estacao/dados', () => ({
  listarSeries: vi.fn(),
  carregarSerie: vi.fn(),
  ehDeCortes: (m: string) => m === 'CT',
}))
const ordem = vi.hoisted(() => [] as string[])
vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({ iniciarMotor: vi.fn(async () => { ordem.push('motor') }) }))
vi.mock('../../../../frontend/src/lib/estacao/calibracao', () => ({
  buscarEscala: vi.fn(),
}))

import { resolverSerie, carregarPilha2d } from '../../../../frontend/src/lib/estacao/pilha2d'
import { listarSeries, carregarSerie } from '../../../../frontend/src/lib/estacao/dados'
import { buscarEscala } from '../../../../frontend/src/lib/estacao/calibracao'

const mListar = listarSeries as unknown as ReturnType<typeof vi.fn>
const mCarregar = carregarSerie as unknown as ReturnType<typeof vi.fn>
const mCalibrar = buscarEscala as unknown as ReturnType<typeof vi.fn>

function serie(uid: string, cortes: number) {
  return { uid, numero: null, modalidade: 'OT', cortes, descricao: '' }
}

describe('resolverSerie', () => {
  beforeEach(() => {
    mListar.mockReset()
    mCarregar.mockReset()
  })

  it('usa a serie informada sem consultar o estudo', async () => {
    const uid = await resolverSerie('1.2.est', '1.2.serie')
    expect(uid).toBe('1.2.serie')
    expect(mListar).not.toHaveBeenCalled()
  })

  it('sem serie: escolhe a primeira COM cortes', async () => {
    mListar.mockResolvedValue([serie('s1', 0), serie('s2', 5), serie('s3', 9)])
    expect(await resolverSerie('1.2.est', null)).toBe('s2')
    expect(mListar).toHaveBeenCalledWith('1.2.est')
  })

  it('sem serie e nenhuma informa cortes: cai na primeira da lista', async () => {
    mListar.mockResolvedValue([serie('s9', 0)])
    expect(await resolverSerie('1.2.est')).toBe('s9')
  })

  // RDX-327: a primeira serie do estudo pode nao ser a da imagem (localizacao, serie gerada pela Estacao)
  describe('estudo com mais de uma serie', () => {
    const responder = (status: number, corpo: object = {}) => {
      const pedir = vi.fn(async () => new Response(JSON.stringify(corpo), { status }))
      vi.stubGlobal('fetch', pedir)
      return pedir
    }
    beforeEach(() => mListar.mockResolvedValue([serie('localizacao', 1), serie('tomografia', 80)]))
    afterEach(() => vi.unstubAllGlobals())

    it('abre a da imagem, que o servidor informa', async () => {
      const pedir = responder(200, { series_instance_uid: 'tomografia' })
      expect(await resolverSerie('1.2.est', null, 41)).toBe('tomografia')
      expect(pedir).toHaveBeenCalledWith(expect.stringMatching(/\/visualizador\/serie\/41$/), { credentials: 'include' })
    })
    it('com uma serie so, nao pergunta', async () => {
      const pedir = responder(200)
      mListar.mockResolvedValue([serie('vazia', 0), serie('unica', 3)])
      expect(await resolverSerie('1.2.est', null, 41)).toBe('unica')
      expect(pedir).not.toHaveBeenCalled()
    })
    it.each([[404, 'sem-permissao'], [502, 'falha-dicomweb']])('servidor responde %s: erro, e nao a primeira serie calada', async (status, codigo) => {
      responder(status)
      await expect(resolverSerie('1.2.est', null, 41)).rejects.toThrow(codigo)
    })
    it('sem conexao: erro', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      await expect(resolverSerie('1.2.est', null, 41)).rejects.toThrow('falha-dicomweb')
    })
    it('o cadastro nao sabe a serie: a primeira com cortes, como antes', async () => {
      responder(200, { series_instance_uid: null })
      expect(await resolverSerie('1.2.est', null, 41)).toBe('localizacao')
    })
  })

  it('estudo sem series: lanca sem-serie', async () => {
    mListar.mockResolvedValue([])
    await expect(resolverSerie('1.2.est', null)).rejects.toThrow('sem-serie')
  })
})

describe('carregarPilha2d', () => {
  beforeEach(() => {
    mListar.mockReset()
    mCarregar.mockReset()
    mCalibrar.mockReset()
  })

  it('aplica a calibracao do curador (mm_por_pixel) ao montar os cortes', async () => {
    mCalibrar.mockResolvedValue({ calibracao: { mm_por_pixel: 0.1 }, confirmada: true })
    mCarregar.mockResolvedValue(['a', 'b'])
    const ids = await carregarPilha2d('1.2.est', '1.2.serie')
    expect(ids).toEqual(['a', 'b'])
    expect(mCalibrar).toHaveBeenCalledWith('1.2.serie')
    expect(mCarregar).toHaveBeenCalledWith('1.2.est', '1.2.serie', 0.1, expect.any(Function))
  })

  it('sem calibracao: monta na escala do arquivo (mm = null)', async () => {
    mCalibrar.mockResolvedValue({ calibracao: null, confirmada: false })
    mCarregar.mockResolvedValue(['a'])
    await carregarPilha2d('1.2.est', '1.2.serie')
    expect(mCarregar).toHaveBeenCalledWith('1.2.est', '1.2.serie', null, expect.any(Function))
  })

  it.each([['CT', true], ['PX', false]])('aoInfo recebe serie, calibracao, o pixel do arquivo e se a serie e de cortes (%s)', async (modalidade, emCortes) => {
    mCalibrar.mockResolvedValue({ calibracao: { mm_por_pixel: 0.2 }, confirmada: true })
    mCarregar.mockImplementation(async (_e: string, _s: string, _mm: number | null, aoArquivo?: (px: number | null, modalidade: string) => void) => {
      aoArquivo?.(0.35, modalidade)
      return ['a']
    })
    const info: unknown[] = []
    await carregarPilha2d('1.2.est', '1.2.serie', (i) => info.push(i))
    expect(info).toEqual([{ serie: '1.2.serie', calibracao: { mm_por_pixel: 0.2 }, pixelArquivoMm: 0.35, confirmada: true, emCortes }])
  })

  it('serie sem cortes: lanca sem-imagens', async () => {
    mCalibrar.mockResolvedValue({ calibracao: null, confirmada: false })
    mCarregar.mockResolvedValue([])
    await expect(carregarPilha2d('1.2.est', '1.2.serie')).rejects.toThrow('sem-imagens')
  })
})

it('liga o motor antes de registrar os cortes: senao a 1a imagem da pagina sai preta', async () => {
  ordem.length = 0
  mCalibrar.mockResolvedValue({ calibracao: null, confirmada: false })
  mCarregar.mockImplementation(async () => { ordem.push('cortes'); return ['a'] })
  await carregarPilha2d('1.2.est', '1.2.serie')
  expect(ordem).toEqual(['motor', 'cortes'])
})
