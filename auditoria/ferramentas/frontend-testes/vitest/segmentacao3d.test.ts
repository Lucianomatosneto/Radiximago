// @vitest-environment jsdom
//
// RECONSTRUCAO 3D DA ESTRUTURA PINTADA (Documento Mestre 5.3, 05/12/2026):
// - frontend/src/lib/segmentacao3d.ts: desempacotar 1 bit por voxel (mesma
//   ordem do servidor), agrupar as pinturas pelo nome, nome do arquivo;
// - frontend/src/components/segmentacao/cena3dEstrutura.ts: a LOGICA da cena
//   com um vtk.js FALSO (o navegador de teste nao tem WebGL): volume no grid
//   e em mm da tomografia, marching cubes no limiar 0,5, suavizar (com
//   normais), cor, opacidade, vistas (sistema LPS do DICOM), STL binario,
//   foto e fechamento. O desenho de verdade foi conferido num Chrome.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agruparPorEstrutura, chaveDaEstrutura, desempacotarVoxels, nomeArquivo3d, ehDente } from '../../../../frontend/src/lib/segmentacao3d'

// ------------------------------------------------------------ vtk falso
const vtk = vi.hoisted(() => {
  const anotado: Record<string, unknown[][]> = {}
  const anotar = (nome: string, args: unknown[]) => (anotado[nome] ??= []).push(args)
  // objeto que aceita qualquer chamada, anota e devolve a si mesmo
  function falso(tipo: string, extras: Record<string, unknown> = {}): Record<string, unknown> {
    const alvo: Record<string, unknown> = { ...extras }
    const proxy: Record<string, unknown> = new Proxy(alvo, {
      get(t, chave: string) {
        if (chave in t) return t[chave]
        if (chave === 'then') return undefined
        return (...args: unknown[]) => {
          anotar(`${tipo}.${chave}`, args)
          return proxy
        }
      },
    })
    return proxy
  }
  const estado = { saidaVazia: false, polys: 42 }
  const camera = falso('camera')
  const prop = falso('prop')
  const renderWindow = falso('janela', { captureImages: async () => ['data:image/png;base64,FOTO'] })
  const renderer = falso('renderer', { getActiveCamera: () => camera })
  // um tetraedro de 216 mm3: o volume do bloco do teste da RDX-310
  const lado = Math.cbrt(6 * 216)
  const polydata = { getPoints: () => ({ getData: () => [0, 0, 0, lado, 0, 0, 0, lado, 0, 0, 0, lado] }), getPolys: () => ({ getData: () => [3, 0, 2, 1, 3, 0, 1, 3, 3, 0, 3, 2, 3, 1, 2, 3] }), getNumberOfPolys: () => estado.polys, getBounds: () => [1, 21, 2, 26, 3, 82.5] }
  const fabrica = (tipo: string, extras: () => Record<string, unknown> = () => ({})) => ({
    newInstance: (opcoes?: unknown) => {
      anotar(`${tipo}.newInstance`, [opcoes])
      return falso(tipo, { getOutputPort: () => `porta-${tipo}`, getOutputData: () => (estado.saidaVazia ? null : polydata), ...extras() })
    },
  })
  return {
    anotado,
    estado,
    janela: {
      newInstance: (opcoes?: unknown) => {
        anotar('generic.newInstance', [opcoes])
        return falso('generic', { getRenderer: () => renderer, getRenderWindow: () => renderWindow })
      },
    },
    imagem: fabrica('imagem', () => ({ getPointData: () => falso('pontos') })),
    dados: fabrica('dados'),
    cubos: fabrica('cubos'),
    suave: fabrica('suave'),
    normais: fabrica('normais'),
    mapper: fabrica('mapper'),
    ator: fabrica('ator', () => ({ getProperty: () => prop, getBounds: () => [0, 10, 0, 20, 0, 30] })),
    stl: { writeSTL: (pd: unknown, formato: unknown) => (anotar('stl.writeSTL', [pd, formato]), new DataView(new ArrayBuffer(84))) },
  }
})
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Rendering/Profiles/Geometry.js', () => ({}))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Rendering/Misc/GenericRenderWindow.js', () => ({ default: vtk.janela }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Common/DataModel/ImageData.js', () => ({ default: vtk.imagem }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Common/Core/DataArray.js', () => ({ default: vtk.dados }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/ImageMarchingCubes.js', () => ({ default: vtk.cubos }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter.js', () => ({ default: vtk.suave }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Filters/Core/PolyDataNormals.js', () => ({ default: vtk.normais }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Rendering/Core/Mapper.js', () => ({ default: vtk.mapper }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/Rendering/Core/Actor.js', () => ({ default: vtk.ator }))
vi.mock('../../../../frontend/node_modules/@kitware/vtk.js/IO/Geometry/STLWriter.js', () => ({ default: vtk.stl }))

const { atorDaEstrutura, criarCena3dEstrutura } = await import('../../../../frontend/src/components/segmentacao/cena3dEstrutura')

// 2 x 2 x 2 voxels; bits (little): voxels 0, 1 e 2 pintados = 0b00000111 = 7
const ESTRUTURA = {
  curation_id: 1, nome: 'Dente 36', dente: 36, cor: '#e69f00', cortes_pintados: { axial: 2 }, interpolado: true,
  dimensoes: [2, 2, 2] as [number, number, number], espacamento_mm: [0.3, 0.3, 0.5] as [number, number, number],
  origem_mm: [1, 2, 3] as [number, number, number], voxels_pintados: 3, volume_mm3: 0.1, dados: btoa(String.fromCharCode(7)),
}

beforeEach(() => {
  for (const k of Object.keys(vtk.anotado)) delete vtk.anotado[k]
  vtk.estado.saidaVazia = false
})

describe('lib/segmentacao3d', () => {
  it('desempacota 1 bit por voxel na ordem do servidor', () => {
    expect([...desempacotarVoxels(btoa(String.fromCharCode(7, 128)), 16)]).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
  })

  it('agrupa so as pinturas da tomografia, pelo nome sem diferenca de maiusculas', () => {
    const g = agruparPorEstrutura([
      { nome: 'Dente 36', dente: null, cor: '#111111', plano: 'axial' },
      { nome: ' dente 36 ', dente: 36, cor: '#222222', plano: 'sagital' },
      { nome: 'Canal', dente: null, cor: '#333333', plano: 'axial' },
      { nome: 'Raio X', dente: null, cor: '#444444', plano: null },
    ])
    expect(g.map((x) => [x.nome, x.cortes, x.planos.join(','), x.dente, x.cor])).toEqual([
      ['Canal', 1, 'axial', null, '#333333'],
      ['Dente 36', 2, 'axial,sagital', 36, '#222222'],
    ])
    expect(chaveDaEstrutura('  Dente 36 ')).toBe('dente 36')
  })

  it('RDX-123: conta so os cortes com pintura; estrutura vazia fica com zero', () => {
    const base = { dente: null, cor: '#111111', plano: 'axial' as const }
    const g = agruparPorEstrutura([{ ...base, nome: 'Canal', pixels: 0 }, { ...base, nome: 'Dente', pixels: 0 }, { ...base, nome: 'Dente', pixels: 12 }, { ...base, nome: 'Dente' }])
    expect(g.map((x) => [x.nome, x.cortes])).toEqual([['Canal', 0], ['Dente', 2]]) // sem a contagem (servidor antigo), vale como pintada
  })

  it('RDX-179: dente pelo nome sugerido em cada idioma, ou pelo numero, menos o que so fica nele', async () => {
    for (const idioma of ['pt', 'en', 'es', 'fr']) {
      const { dente, ...outros } = (await import(`../../../../frontend/messages/${idioma}.json`)).default.Segmentacao.tipos as Record<string, string>
      expect(ehDente({ nome: `${dente} 11`, dente: 11 }), idioma).toBe(true)
      expect(ehDente({ nome: dente, dente: null }), idioma).toBe(true)
      for (const n of Object.values(outros)) expect(ehDente({ nome: `${n} 11`, dente: 11 }), `${idioma}: ${n}`).toBe(false)
    }
    expect(ehDente({ nome: 'Teste rápido', dente: 11 })).toBe(true) // nome livre
    expect(['Dentina', 'Raiz', 'Osso'].some((nome) => ehDente({ nome, dente: null }))).toBe(false)
    expect(ehDente({ nome: 'Polpa', dente: 11 })).toBe(false)
    // RDX-188: plurais e nomes livres de outras estruturas com numero de dente abriam brancos
    for (const nome of ['Lesões 11', 'Restaurações', 'Implantes 11', 'Root canals 11', 'Canaux radiculaires', 'Lesiones', 'Cárie 36', 'Seio maxilar', 'Nervo alveolar inferior', 'Maxillary sinus', 'Caries', 'Enxerto ósseo', 'Cisto periapical', 'Pino intrarradicular', 'Greffe osseuse', 'Quiste', 'Abcesso', 'Conduit radiculaire', 'Câmara pulpar', 'Granuloma', 'Mandíbula', 'Maxila']) {
      expect(ehDente({ nome, dente: 11 }), nome).toBe(false)
    }
    for (const nome of ['Dentes 11 e 12', 'Teeth 11', 'Incisivo central', 'Raiz mesial', 'Coroa', 'Molar', 'Teste 194', 'Postura', 'Molar mandibular', 'Mandibular first molar', 'Primeiro molar da mandíbula', 'Incisivo central da maxila']) expect(ehDente({ nome, dente: 11 }), nome).toBe(true)
  })

  it('nome de arquivo sem acento nem simbolo', () => {
    expect(nomeArquivo3d('Lesão periapical #2', 7, 'stl')).toBe('radix-imago-ficha-7-lesao-periapical-2-3d.stl')
    expect(nomeArquivo3d('***', 7, 'png')).toBe('radix-imago-ficha-7-estrutura-3d.png')
  })
})

describe('cena 3D da estrutura (vtk.js falso)', () => {
  it('monta o volume no grid e em mm da tomografia e acha a superficie no limiar 0,5', () => {
    const cena = criarCena3dEstrutura(document.createElement('div'))
    const r = cena.mostrar(ESTRUTURA, { suavizar: false })
    expect(r).toEqual({ triangulos: 42, tamanhoMm: [20, 24, 79.5] })
    expect(vtk.anotado['imagem.setDimensions']).toEqual([[2, 2, 2]])
    expect(vtk.anotado['imagem.setSpacing']).toEqual([[[0.3, 0.3, 0.5]]])
    expect(vtk.anotado['imagem.setOrigin']).toEqual([[[1, 2, 3]]])
    const valores = (vtk.anotado['dados.newInstance'][0][0] as { values: Uint8Array }).values
    expect([...valores]).toEqual([1, 1, 1, 0, 0, 0, 0, 0])
    expect(vtk.anotado['cubos.newInstance'][0][0]).toMatchObject({ contourValue: 0.5, computeNormals: true })
    expect(vtk.anotado['suave.newInstance']).toBeUndefined()
    expect(vtk.anotado['mapper.setInputConnection']).toEqual([['porta-cubos']])
    cena.cor('#e69f00')
    expect(vtk.anotado['prop.setColor'][0].map((v) => Math.round((v as number) * 255))).toEqual([230, 159, 0])
    // primeira vez: entra no palco e olha de frente (de -y, com z para cima)
    expect(vtk.anotado['renderer.addActor']).toHaveLength(1)
    expect(vtk.anotado['camera.setFocalPoint']).toEqual([[5, 10, 15]])
    expect(vtk.anotado['camera.setPosition']).toEqual([[5, -90, 15]])
    expect(vtk.anotado['camera.setViewUp']).toEqual([[0, 0, 1]])
  })

  it('suavizada: suaviza e calcula as normais de novo; nao entra no palco duas vezes', () => {
    const cena = criarCena3dEstrutura(document.createElement('div'))
    cena.mostrar(ESTRUTURA, { suavizar: false })
    cena.mostrar(ESTRUTURA, { suavizar: true })
    cena.cor('cor-invalida')
    expect(vtk.anotado['cubos.newInstance'][1][0]).toMatchObject({ computeNormals: false })
    expect(vtk.anotado['suave.setInputConnection']).toEqual([['porta-cubos']])
    expect(vtk.anotado['normais.setInputConnection']).toEqual([['porta-suave']])
    expect(vtk.anotado['mapper.setInputConnection'].at(-1)).toEqual(['porta-normais'])
    expect(vtk.anotado['renderer.addActor']).toHaveLength(1)
    // cor invalida: a cor padrao das estruturas
    expect(vtk.anotado['prop.setColor'][0].map((v) => Math.round((v as number) * 255))).toEqual([86, 180, 233])
  })

  it('vistas no sistema do DICOM (x esquerda, y posterior, z superior)', () => {
    const cena = criarCena3dEstrutura(document.createElement('div'))
    cena.mostrar(ESTRUTURA, { suavizar: false })
    cena.vista('direita')
    expect(vtk.anotado['camera.setPosition'].at(-1)).toEqual([-95, 10, 15])
    cena.vista('cima')
    expect(vtk.anotado['camera.setPosition'].at(-1)).toEqual([5, 10, 115])
    expect(vtk.anotado['camera.setViewUp'].at(-1)).toEqual([0, -1, 0])
    for (const v of ['tras', 'esquerda', 'baixo', 'frente'] as const) cena.vista(v)
    expect(vtk.anotado['camera.setPosition'].at(-2)).toEqual([5, 10, -85])
  })

  it('opacidade limitada, redimensionar, foto, STL e fechar', async () => {
    const area = document.createElement('div')
    area.appendChild(document.createElement('canvas'))
    const cena = criarCena3dEstrutura(area)
    expect(cena.stl()).toBeNull() // nada desenhado ainda
    cena.mostrar(ESTRUTURA, { suavizar: true })
    cena.opacidade(5)
    cena.opacidade(0)
    expect(vtk.anotado['prop.setOpacity']).toEqual([[1], [0.1]])
    cena.redimensionar()
    expect(vtk.anotado['generic.resize'].length).toBeGreaterThanOrEqual(2)
    expect(await cena.foto()).toBe('data:image/png;base64,FOTO')
    const blob = cena.stl()
    expect(blob?.size).toBe(84)
    expect(blob?.type).toBe('model/stl')
    expect(vtk.anotado['stl.writeSTL'][0][1]).toBe('binary')
    vtk.estado.saidaVazia = true
    expect(cena.stl()).toBeNull()
    expect(cena.mostrar(ESTRUTURA, { suavizar: false })).toEqual({ triangulos: 0, tamanhoMm: null })
    cena.destruir()
    expect(vtk.anotado['generic.delete']).toHaveLength(1)
    expect(area.childNodes).toHaveLength(0)
  })
})

describe('superficie para a Estacao (atorDaEstrutura)', () => {
  it('na posicao do paciente: grade do exame + caixa; suavizada, com cor e opacidade', () => {
    const ator = atorDaEstrutura({ ...ESTRUTURA, grade_paciente_mm: [-30, -40, 12] }, { opacidade: 0.85 })
    expect(ator).toBeTruthy()
    expect(vtk.anotado['imagem.setOrigin'].at(-1)).toEqual([[-29, -38, 15]])
    expect(vtk.anotado['suave.setInputConnection'].at(-1)).toEqual(['porta-cubos'])
    expect(vtk.anotado['mapper.setInputConnection'].at(-1)).toEqual(['porta-normais'])
    expect(vtk.anotado['prop.setOpacity'].at(-1)).toEqual([0.85])
  })

  it('RDX-310: na janela e dentro da tomografia, o volume alisado e o mesmo e fica no mesmo lugar; sem suavizar, a tinta', () => {
    const [n, bits] = [12, new Uint8Array(216).fill(255)] // bloco cheio de 12 x 12 x 12
    const bloco = { ...ESTRUTURA, dimensoes: [n, n, n] as [number, number, number], espacamento_mm: [0.5, 0.5, 0.5] as [number, number, number], dados: btoa(String.fromCharCode(...bits)) }
    const feito = () => ({
      origem: vtk.anotado['imagem.setOrigin'].at(-1)![0], dimensoes: vtk.anotado['imagem.setDimensions'].at(-1),
      valores: (vtk.anotado['dados.newInstance'].at(-1)![0] as { values: ArrayLike<number> }).values,
    })
    const cena = criarCena3dEstrutura(document.createElement('div'))
    cena.mostrar(bloco, { suavizar: false })
    expect(feito()).toEqual({ origem: [1, 2, 3], dimensoes: [12, 12, 12], valores: new Uint8Array(1728).fill(1) })
    cena.mostrar(bloco, { suavizar: true })
    const janela = feito()
    // 4 voxels de folga de cada lado, e a origem recua 4 x 0,5 mm; a grade tem o dobro de pontos (RDX-360)
    expect([janela.origem, janela.dimensoes, vtk.anotado['imagem.setSpacing'].at(-1)![0]]).toEqual([[-1, 0, 1], [39, 39, 39], [0.25, 0.25, 0.25]])
    expect(Array.from(janela.valores).some((v) => v > 0.1 && v < 0.9)).toBe(true)
    atorDaEstrutura({ ...bloco, grade_paciente_mm: [-30, -40, 12] })
    expect(feito()).toEqual({ ...janela, origem: [-31, -40, 13] })
  })

  it('sem posicao do paciente (cortes inclinados) nao monta nada; opacidade padrao 1', () => {
    expect(atorDaEstrutura({ ...ESTRUTURA, grade_paciente_mm: null })).toBeNull()
    expect(atorDaEstrutura(ESTRUTURA)).toBeNull()
    atorDaEstrutura({ ...ESTRUTURA, grade_paciente_mm: [0, 0, 0] })
    expect(vtk.anotado['prop.setOpacity'].at(-1)).toEqual([1])
  })
})
