// @vitest-environment jsdom
//
// METROLOGIA M2 (LEITURA-02): a Estação ENTREGA ao cornerstone o Pixel Spacing
// do arquivo SEM trocar os eixos. O cornerstone faz a conta px->mm; o Radix é
// responsável por passar [linha, coluna] na ordem certa (anisotrópico). Aqui
// testamos carregarSerie (dados.ts) — a função real que registra os metadados.
//
// TOLERÂNCIA: igualdade exata dos valores do Pixel Spacing (sem cálculo).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const registrados: Record<string, unknown>[] = []

vi.mock('@cornerstonejs/core', () => ({ metaData: { get: () => undefined } }))
vi.mock('@cornerstonejs/dicom-image-loader', () => ({
  default: { wadors: { metaDataManager: { add: (_id: string, inst: Record<string, unknown>) => registrados.push(inst) } } },
}))
vi.mock('@cornerstonejs/metadata', () => ({
  utilities: { addDicomWebInstance: vi.fn() },
  Enums: { MetadataModules: { NATURALIZED: 'naturalized' } },
}))

import { carregarSerie } from '../../../../frontend/src/lib/estacao/dados'

function respostaMetadata(instancias: Record<string, unknown>[]) {
  return { ok: true, status: 200, json: async () => instancias } as Response
}

beforeEach(() => {
  registrados.length = 0
})

describe('entrega do Pixel Spacing ao motor (sem trocar eixo)', () => {
  it('anisotrópico [linha 0,1; coluna 0,2] chega na MESMA ordem', async () => {
    const inst = { '00080018': { vr: 'UI', Value: ['sop-1'] }, '00280030': { vr: 'DS', Value: [0.1, 0.2] } }
    vi.stubGlobal('fetch', vi.fn(async () => respostaMetadata([inst])))
    await carregarSerie('1.2.estudo', '1.2.serie')
    vi.unstubAllGlobals()
    expect(registrados).toHaveLength(1)
    const ps = (registrados[0] as Record<string, { Value: number[] }>)['00280030'].Value
    expect(ps).toEqual([0.1, 0.2]) // linha 0,1 / coluna 0,2 — nunca [0,2; 0,1]
  })

  it('a calibração do curador (mm por pixel) substitui a escala entregue', async () => {
    const inst = { '00080018': { vr: 'UI', Value: ['sop-1'] }, '00280030': { vr: 'DS', Value: [1, 1] } }
    vi.stubGlobal('fetch', vi.fn(async () => respostaMetadata([inst])))
    await carregarSerie('1.2.estudo', '1.2.serie', 0.3)
    vi.unstubAllGlobals()
    const ps = (registrados[0] as Record<string, { Value: number[] }>)['00280030'].Value
    expect(ps).toEqual([0.3, 0.3])
  })
})
