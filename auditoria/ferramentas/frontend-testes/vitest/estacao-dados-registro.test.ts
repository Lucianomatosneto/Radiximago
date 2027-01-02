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
const registrados: Record<string, { Value?: unknown[] }>[] = []
let falhar = false

vi.mock('@cornerstonejs/core', () => ({ metaData: { get: () => undefined } }))
vi.mock('@cornerstonejs/dicom-image-loader', () => ({
  default: { wadors: { metaDataManager: { add: (_id: string, inst: never) => registrados.push(inst) } } },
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

import { carregarSerie, naContagemDoServidor, ordenarInstancias } from '../../../../frontend/src/lib/estacao/dados'

function instancia(sop: string) {
  return { '00080018': { vr: 'UI', Value: [sop] }, '00280030': { vr: 'DS', Value: [0.3, 0.3] } }
}

// RDX-057: sem tamanho de pixel, o motor nao montava o volume e a tomografia nao abria
describe('arquivo sem tamanho de pixel', () => {
  it.each([[true, [1, 1]], [false, undefined]])('emVolume=%s: pixel entregue ao motor %o; e a tela sabe que o arquivo não informou', async (emVolume, pixel) => {
    registrados.length = 0
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [{ '00080018': { vr: 'UI', Value: ['a'] } }] }) as Response))
    const doArquivo = vi.fn()
    await carregarSerie('1.2.estudo', '1.2.serie', null, doArquivo, emVolume)
    vi.unstubAllGlobals()
    expect(registrados[0]['00280030']?.Value).toEqual(pixel)
    expect(doArquivo).toHaveBeenCalledWith(null, '')
  })

  it('RDX-343: a modalidade vai junto; série vazia devolve nenhuma imagem, sem estourar', async () => {
    let corpo: object[] = [{ ...instancia('a'), '00080060': { vr: 'CS', Value: ['CT'] } }]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => corpo }) as Response))
    const doArquivo = vi.fn()
    await carregarSerie('1.2.estudo', '1.2.serie', null, doArquivo)
    expect(doArquivo).toHaveBeenCalledWith(0.3, 'CT')
    corpo = []
    expect(await carregarSerie('1.2.estudo', '1.2.vazia', null, doArquivo)).toEqual([])
    expect(doArquivo).toHaveBeenLastCalledWith(null, '')
    vi.unstubAllGlobals()
  })
})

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

// P1-01 (22/12/2026): os cortes precisam sair na ordem física (posição), não na
// ordem em que o servidor devolve os metadados. Casos: posição embaralhada,
// reserva pelo InstanceNumber, e um único corte (radiografia 2D).
describe('ordenarInstancias: ordem física dos cortes (P1-01)', () => {
  // axial: linha (1,0,0) e coluna (0,1,0) -> normal (0,0,1); projeção = z
  const axial = (z: number, num?: number) => ({
    '00200032': { Value: [0, 0, z] },
    '00200037': { Value: [1, 0, 0, 0, 1, 0] },
    '00080018': { Value: [`sop-z${z}`] },
    ...(num === undefined ? {} : { '00200013': { Value: [num] } }),
  })
  const zeta = (insts: Array<Record<string, { Value: unknown[] }>>) =>
    insts.map((i) => (i['00200032'].Value as number[])[2])

  it('ordena pela posição (z) mesmo chegando fora de ordem', () => {
    const fora = [axial(5), axial(1), axial(3), axial(2), axial(4)]
    expect(zeta(ordenarInstancias(fora))).toEqual([1, 2, 3, 4, 5])
  })

  it('sem posição, cai no InstanceNumber', () => {
    const so = (n: number) => ({ '00200013': { Value: [n] }, '00080018': { Value: [`s${n}`] } })
    const fora = [so(3), so(1), so(2)]
    const ids = ordenarInstancias(fora).map((i) => (i['00200013'].Value as number[])[0])
    expect(ids).toEqual([1, 2, 3])
  })

  it('um único corte (radiografia 2D) fica igual', () => {
    const um = [axial(0)]
    expect(ordenarInstancias(um)).toHaveLength(1)
  })
})

// RDX-322: o corte N do visor 2D e o corte N do servidor (de_baixo_para_cima, em reconstrucao/fonte.py)
describe('naContagemDoServidor: o corte 1 é o mais baixo, como na Estação e no servidor', () => {
  const serie = (ori: number[], passo: number[]) => [0, 1, 2].map((k) => ({ '00200032': { Value: passo.map((v) => v * k) }, '00200037': { Value: ori }, '00080018': { Value: [String(k)] } }))
  it.each([
    ['axial', [1, 0, 0, 0, 1, 0], [0, 0, 1], '012'],
    ['axial com a coluna ao contrário', [1, 0, 0, 0, -1, 0], [0, 0, 1], '012'],
    ['axial com a coluna ao contrário, gravado de cima para baixo', [1, 0, 0, 0, -1, 0], [0, 0, -1], '210'],
    ['coronal, alto em cima', [1, 0, 0, 0, 0, -1], [0, 1, 0], '012'],
  ])('%s', (_n, ori, passo, esperado) => {
    expect(naContagemDoServidor(ordenarInstancias(serie(ori, passo))).map((i) => i['00080018'].Value![0]).join('')).toBe(esperado)
  })

  it('a pilha 2D usa essa contagem; o volume, que tem a dele, não', async () => {
    const cortes = serie([1, 0, 0, 0, -1, 0], [0, 0, 1])
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => cortes }) as Response))
    const sops = (ids: string[]) => ids.map((id) => id.split('/instances/')[1][0]).join('')
    expect(sops(await carregarSerie('1.2.e', '1.2.s'))).toBe('012')
    expect(sops(await carregarSerie('1.2.e', '1.2.s', null, undefined, true))).toBe('210')
    vi.unstubAllGlobals()
  })

  it('com a posição e sem a orientação: vale a altura', () => {
    const so = [3, 2, 1].map((z, n) => ({ '00200032': { Value: [0, 0, z] }, '00200013': { Value: [n + 1] }, '00080018': { Value: [String(z)] } }))
    expect(naContagemDoServidor(ordenarInstancias(so)).map((i) => i['00080018'].Value![0]).join('')).toBe('123')
  })

  it('uma imagem só, ou sem posição no arquivo: nada muda', () => {
    const so = [{ '00080018': { Value: ['a'] } }, { '00080018': { Value: ['b'] } }]
    expect(naContagemDoServidor(so)).toEqual(so)
    expect(naContagemDoServidor(so.slice(1))).toEqual(so.slice(1))
  })
})
