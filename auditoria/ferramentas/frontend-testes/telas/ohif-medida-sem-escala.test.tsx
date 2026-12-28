// @vitest-environment jsdom
// BUG-16 / decisao D5 (06/12/2026): numa imagem SEM tamanho de pixel, a regua
// do visualizador (OHIF) nao pode dizer "mm". O OHIF 3.9.2 assume 1 pixel =
// 1 mm; o Radix avisa o Cornerstone, pelo mecanismo dele ("calibratedPixelSpacing"
// com o tipo "Uncalibrated"), que a imagem nao tem escala - e a medida sai em
// "px" e "px²".
//
// ATENCAO: este arquivo testa so a LOGICA do script, com um Cornerstone de
// mentira que imita a regra dos provedores (o de maior numero responde
// primeiro). O efeito de verdade - a regua escrever "px", a calibracao pela
// linha voltar para "mm" - e conferido no OHIF de verdade, na bancada:
// ohif-real/ohif.spec.ts (npm run ohif).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { soltarObservadores } from './apoio/ohif'

const SCRIPT = readFileSync(resolve(__dirname, '../../../../ohif/app-config.template.js'), 'utf8')

type Provedor = (tipo: string, imageId: string) => unknown
type Quadro = { getCurrentImageId: () => string | undefined; calibration?: unknown; calibrateSpacing: ReturnType<typeof vi.fn>; element?: HTMLElement }
type Janela = { cornerstone?: unknown }

/** Cornerstone de mentira: guarda os provedores e responde como o de verdade (maior prioridade primeiro). */
function cornerstoneFalso(instancias: Record<string, object>, quadros: Quadro[] = []) {
  const provedores: Array<{ fn: Provedor; prioridade: number }> = []
  const metaData = {
    addProvider: vi.fn((fn: Provedor, prioridade = 0) => {
      provedores.push({ fn, prioridade })
    }),
    get: vi.fn((tipo: string, imageId: string): unknown => {
      if (tipo === 'instance') return instancias[imageId]
      for (const p of [...provedores].sort((a, b) => b.prioridade - a.prioridade)) {
        const resposta = p.fn(tipo, imageId)
        if (resposta !== undefined) return resposta
      }
      return undefined
    }),
  }
  return { metaData, getRenderingEngines: () => [{ getStackViewports: () => quadros }], provedores }
}

function carregarScript() {
  vi.useFakeTimers()
  // eslint-disable-next-line no-new-func
  new Function(SCRIPT)()
}

afterEach(async () => {
  soltarObservadores()
  // o script vigia a pagina: esvazia-la marca um tempo. Com o relogio de verdade
  // ja de volta, ele batia depois do fim do teste ("document is not defined")
  document.body.innerHTML = ''
  await Promise.resolve()
  vi.clearAllTimers()
  vi.useRealTimers()
  localStorage.clear()
  delete (window as unknown as Janela).cornerstone
})

const SEM = 'wadors:/estudos/1/sem-escala/frames/1'
const COM = 'wadors:/estudos/2/com-escala/frames/1'
const DETECTOR = 'wadors:/estudos/3/so-detector/frames/1'
const ULTRASSOM = 'wadors:/estudos/4/ultrassom/frames/1'
const ZERADA = 'wadors:/estudos/5/escala-zero/frames/1'
const DETECTOR_REPETIDO = 'wadors:/estudos/6/detector-repetido/frames/1'
const CALIBRADA_NO_APARELHO = 'wadors:/estudos/7/calibrada-no-aparelho/frames/1'
const INSTANCIAS = {
  // os dois campos com o MESMO valor: a escala e a do detector
  [DETECTOR_REPETIDO]: { Modality: 'DX', PixelSpacing: [0.2, 0.2], ImagerPixelSpacing: [0.2, 0.2] },
  // valores diferentes: o aparelho ja corrigiu a ampliacao
  [CALIBRADA_NO_APARELHO]: { Modality: 'DX', PixelSpacing: [0.16, 0.16], ImagerPixelSpacing: [0.2, 0.2] },
  [SEM]: { Modality: 'PX', Rows: 400, Columns: 600 },
  [COM]: { Modality: 'OT', PixelSpacing: [0.5, 0.5] },
  [DETECTOR]: { Modality: 'DX', ImagerPixelSpacing: [0.2, 0.2] },
  [ULTRASSOM]: { Modality: 'US', SequenceOfUltrasoundRegions: [{ PhysicalDeltaX: 0.01, PhysicalDeltaY: 0.01 }] },
  [ZERADA]: { Modality: 'PX', PixelSpacing: [0, 0] },
}

describe('OHIF: medida em imagem sem escala (BUG-16, D5)', () => {
  it('quando o Cornerstone aparece, o Radix registra UM provedor, abaixo da calibracao do usuario', () => {
    carregarScript()
    vi.advanceTimersByTime(500) // o visualizador ainda nao carregou: nada acontece, nada quebra
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    expect(cs.metaData.addProvider).toHaveBeenCalledTimes(1)
    // a calibracao pela linha do OHIF usa a prioridade 0: a do Radix tem de ser MENOR
    expect(cs.provedores[0].prioridade).toBeLessThan(0)
    vi.advanceTimersByTime(5000)
    expect(cs.metaData.addProvider).toHaveBeenCalledTimes(1) // nao registra de novo
  })

  it('imagem sem tamanho de pixel: responde "Uncalibrated" (sempre o MESMO objeto)', () => {
    carregarScript()
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    const primeira = cs.metaData.get('calibratedPixelSpacing', SEM)
    expect(primeira).toEqual({ type: 'Uncalibrated' })
    // o Cornerstone compara por identidade para saber se a calibracao mudou
    expect(cs.metaData.get('calibratedPixelSpacing', SEM)).toBe(primeira)
    expect(Object.isFrozen(primeira)).toBe(true)
  })

  it('escala zerada no arquivo conta como sem escala', () => {
    carregarScript()
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    expect(cs.metaData.get('calibratedPixelSpacing', ZERADA)).toEqual({ type: 'Uncalibrated' })
  })

  it('imagem com tamanho de pixel (do exame ou do detector) ou de ultrassom: o Radix nao se mete', () => {
    carregarScript()
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    expect(cs.metaData.get('calibratedPixelSpacing', COM)).toBeUndefined()
    expect(cs.metaData.get('calibratedPixelSpacing', DETECTOR)).toBeUndefined()
    expect(cs.metaData.get('calibratedPixelSpacing', ULTRASSOM)).toBeUndefined()
  })

  it('so responde a pergunta da calibracao; imagem desconhecida ou erro: fica calado', () => {
    carregarScript()
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    const radix = cs.provedores[0].fn
    expect(radix('imagePlaneModule', SEM)).toBeUndefined()
    expect(radix('instance', SEM)).toBeUndefined()
    expect(radix('calibratedPixelSpacing', 'wadors:/nao-existe')).toBeUndefined()
    cs.metaData.get.mockImplementation(() => {
      throw new Error('falha do visualizador')
    })
    expect(() => radix('calibratedPixelSpacing', SEM)).not.toThrow()
    expect(radix('calibratedPixelSpacing', SEM)).toBeUndefined()
  })

  it('a calibracao que a pessoa faz pela linha (prioridade 0) vence o aviso do Radix', () => {
    carregarScript()
    const cs = cornerstoneFalso(INSTANCIAS)
    ;(window as unknown as Janela).cornerstone = cs
    vi.advanceTimersByTime(500)
    const doUsuario = { type: 'User', scale: 3.2 }
    // e assim que o OHIF registra o provedor da ferramenta "Calibrar por linha"
    cs.metaData.addProvider((tipo, imageId) => (tipo === 'calibratedPixelSpacing' && imageId === SEM ? doUsuario : undefined))
    expect(cs.metaData.get('calibratedPixelSpacing', SEM)).toBe(doUsuario)
  })

  it('imagem que ja estava na tela quando o Radix chegou: manda o quadro refazer a conta', () => {
    const quadro = (imageId: string | undefined, calibration?: unknown): Quadro => ({ getCurrentImageId: () => imageId, calibration, calibrateSpacing: vi.fn() })
    const semEscalaNaTela = quadro(SEM)
    const comEscalaNaTela = quadro(COM)
    const jaCalibradoPelaPessoa = quadro(SEM, { type: 'User', scale: 2 })
    const vazio = quadro(undefined)
    const quebrado: Quadro = { getCurrentImageId: () => { throw new Error('quadro fechando') }, calibrateSpacing: vi.fn() }
    carregarScript()
    ;(window as unknown as Janela).cornerstone = cornerstoneFalso(INSTANCIAS, [quebrado, semEscalaNaTela, comEscalaNaTela, jaCalibradoPelaPessoa, vazio])
    expect(() => vi.advanceTimersByTime(500)).not.toThrow()
    expect(semEscalaNaTela.calibrateSpacing).toHaveBeenCalledTimes(1)
    expect(semEscalaNaTela.calibrateSpacing).toHaveBeenCalledWith(SEM)
    expect(comEscalaNaTela.calibrateSpacing).not.toHaveBeenCalled()
    expect(jaCalibradoPelaPessoa.calibrateSpacing).not.toHaveBeenCalled()
    expect(vazio.calibrateSpacing).not.toHaveBeenCalled()
  })

  it('visualizador de outra versao (sem a porta dos provedores): nao quebra a tela e para de tentar', () => {
    carregarScript()
    const estranho = { metaData: {}, getRenderingEngines: vi.fn(() => []) }
    ;(window as unknown as Janela).cornerstone = estranho
    expect(() => vi.advanceTimersByTime(5000)).not.toThrow()
    expect(estranho.getRenderingEngines).not.toHaveBeenCalled()
  })

  // ------------------------------------------------------------------
  // AVISO NA IMAGEM (decisoes D15 e D9 do responsavel, 07/12/2026):
  //  D15 - imagem sem escala: "Imagem sem escala: medidas em pixels";
  //  D9  - radiografia de aparelho que so traz o tamanho do pixel do
  //        detector: continua em mm, com um aviso curto.
  // ------------------------------------------------------------------
  describe('aviso da escala em cima da imagem (D15 e D9)', () => {
    const SEM_ESCALA = 'Imagem sem escala: medidas em pixels'
    const NO_DETECTOR = 'Medidas em mm no detector (ampliação não corrigida)'

    function quadroNaTela(imageId: string | undefined, calibration?: unknown): Quadro {
      const element = document.createElement('div')
      document.body.appendChild(element)
      return { getCurrentImageId: () => imageId, calibration, calibrateSpacing: vi.fn(), element }
    }
    const aviso = (q: Quadro) => q.element!.querySelector('.radix-aviso-escala')

    function ligar(quadros: Quadro[]) {
      carregarScript()
      ;(window as unknown as Janela).cornerstone = cornerstoneFalso(INSTANCIAS, quadros)
      vi.advanceTimersByTime(2500)
    }

    it('imagem sem escala: aviso "medidas em pixels", uma vez so, sem atrapalhar o mouse', () => {
      const q = quadroNaTela(SEM)
      ligar([q])
      expect(aviso(q)?.textContent).toBe(SEM_ESCALA)
      expect(aviso(q)?.getAttribute('role')).toBe('note')
      expect((aviso(q) as HTMLElement).style.pointerEvents).toBe('none')
      vi.advanceTimersByTime(10_000)
      expect(q.element!.querySelectorAll('.radix-aviso-escala')).toHaveLength(1)
    })

    it('imagem com escala do exame: nenhum aviso', () => {
      const q = quadroNaTela(COM)
      ligar([q])
      expect(aviso(q)).toBeNull()
    })

    it('so o tamanho do pixel do detector (ou os dois campos iguais): continua em mm, com o aviso do detector', () => {
      const so = quadroNaTela(DETECTOR)
      const repetido = quadroNaTela(DETECTOR_REPETIDO)
      ligar([so, repetido])
      expect(aviso(so)?.textContent).toBe(NO_DETECTOR)
      expect(aviso(repetido)?.textContent).toBe(NO_DETECTOR)
    })

    it('escala ja corrigida no aparelho (campos diferentes) e ultrassom: nenhum aviso', () => {
      const corrigida = quadroNaTela(CALIBRADA_NO_APARELHO)
      const ultrassom = quadroNaTela(ULTRASSOM)
      ligar([corrigida, ultrassom])
      expect(aviso(corrigida)).toBeNull()
      expect(aviso(ultrassom)).toBeNull()
    })

    it('depois que a pessoa calibra pela linha, o aviso some (a regua passa a dizer "mm User")', () => {
      const q = quadroNaTela(SEM)
      ligar([q])
      expect(aviso(q)).not.toBeNull()
      q.calibration = { type: 'User', scale: 3.2 }
      vi.advanceTimersByTime(1500)
      expect(aviso(q)).toBeNull()
    })

    it('trocar de imagem no mesmo quadro troca (ou tira) o aviso', () => {
      let atual: string | undefined = SEM
      const q = quadroNaTela(undefined)
      q.getCurrentImageId = () => atual
      ligar([q])
      expect(aviso(q)?.textContent).toBe(SEM_ESCALA)
      atual = DETECTOR
      vi.advanceTimersByTime(1500)
      expect(aviso(q)?.textContent).toBe(NO_DETECTOR)
      atual = COM
      vi.advanceTimersByTime(1500)
      expect(aviso(q)).toBeNull()
      atual = undefined // quadro vazio
      vi.advanceTimersByTime(1500)
      expect(aviso(q)).toBeNull()
    })

    it('quadro sem caixa na tela ou com defeito: nao quebra, e os outros recebem o aviso', () => {
      const semCaixa: Quadro = { getCurrentImageId: () => SEM, calibrateSpacing: vi.fn() }
      const quebrado: Quadro = { getCurrentImageId: () => { throw new Error('quadro fechando') }, calibrateSpacing: vi.fn(), element: document.createElement('div') }
      const bom = quadroNaTela(SEM)
      expect(() => ligar([semCaixa, quebrado, bom])).not.toThrow()
      expect(aviso(bom)?.textContent).toBe(SEM_ESCALA)
    })
  })
})
