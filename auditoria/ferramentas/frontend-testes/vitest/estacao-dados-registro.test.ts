// @vitest-environment jsdom
//
// SONAR S9383 (07/12/2026): carregarSerie (lib/estacao/dados.ts) chamava
// utilsMetadata.addDicomWebInstance SEM esperar a resposta. A função devolve
// uma promessa (tipo Promise<never> no @cornerstonejs/metadata 5.25): se o
// registro dos metadados terminasse depois, o motor podia pedir o corte antes
// de os metadados existirem; e uma falha no registro sumia em silêncio
// ("unhandled rejection"). Agora carregarSerie ESPERA cada registro e uma
// falha chega a quem chamou (a Estação mostra "erro ao carregar").
import { describe, it, expect, vi } from 'vitest'

const ordem: string[] = []
let falhar = false

vi.mock('@cornerstonejs/core', () => ({ metaData: { get: () => undefined } }))
vi.mock('@cornerstonejs/dicom-image-loader', () => ({
  default: { wadors: { metaDataManager: { add: () => undefined } } },
}))
vi.mock('@cornerstonejs/metadata', () => ({
  utilities: {
    addDicomWebInstance: (id: string) =>
      new Promise<void>((ok, erro) =>
        setTimeout(() => {
          if (falhar) return erro(new Error('falha-registro'))
          ordem.push(`registrado:${id.split('/instances/')[1]}`)
          ok()
        }, 5),
      ),
  },
  Enums: { MetadataModules: { NATURALIZED: 'naturalized' } },
}))

import { carregarSerie } from '../../../../frontend/src/lib/estacao/dados'

function instancia(sop: string) {
  return { '00080018': { vr: 'UI', Value: [sop] }, '00280030': { vr: 'DS', Value: [0.3, 0.3] } }
}

describe('carregarSerie espera o registro dos metadados', () => {
  it('só devolve os cortes depois de TODOS os metadados registrados', async () => {
    ordem.length = 0
    falhar = false
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [instancia('a'), instancia('b')] }) as Response))
    const ids = await carregarSerie('1.2.estudo', '1.2.serie')
    ordem.push('devolveu')
    vi.unstubAllGlobals()
    expect(ids).toHaveLength(2)
    expect(ordem).toEqual(['registrado:a/frames/1', 'registrado:b/frames/1', 'devolveu'])
  })

  it('falha no registro chega a quem chamou (não some em silêncio)', async () => {
    falhar = true
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [instancia('a')] }) as Response))
    await expect(carregarSerie('1.2.estudo', '1.2.serie')).rejects.toThrow('falha-registro')
    vi.unstubAllGlobals()
    falhar = false
  })
})
