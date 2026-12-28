// @vitest-environment jsdom
// BUG-22 e BUG-31 (relatorio de 06/12/2026): textos do OHIF em portugues,
// "W/L" com o mesmo nome da Estacao, sem o dialogo "Track measurements" e
// a tecla Delete apagando a medida selecionada.
//
// 07/12/2026 (reconferencia de 06/12, item C-6): a primeira versao destes
// testes usava um OHIF IMAGINADO - o texto "W: 255 L: 128" num pedaco so e um
// comando "deleteActiveAnnotation". No OHIF 3.9.2 de verdade nenhum dos dois
// existe, e por isso a correcao passou aqui e falhou na producao. Agora o HTML
// e os nomes abaixo foram COPIADOS do OHIF 3.9.2 rodando na bancada
// (auditoria/ferramentas/ohif-bancada), que tambem confere o resultado no
// visualizador de verdade.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { soltarObservadores } from './apoio/ohif'

const SCRIPT = readFileSync(resolve(__dirname, '../../../../ohif/app-config.template.js'), 'utf8')

// O script do visualizador e carregado de novo a cada teste (na vida real,
// uma vez so por pagina). Para um teste nao herdar os ouvintes de teclado do
// teste anterior, guardamos o que o script pendurou no documento e tiramos
// no fim de cada teste.
type Ouvinte = [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]
const ouvintes: Ouvinte[] = []
// o script tambem pendura ouvintes no WINDOW (message/keydown/resize/wheel...);
// guardamos para remover, senao sobram entre os testes e, somados a laços de
// animacao, disparam depois do teste e quebram o ambiente ("document is not
// defined").
const ouvintesWin: Ouvinte[] = []

afterEach(() => {
  soltarObservadores()
  // descarta timers fake pendentes ANTES de voltar aos reais, para nenhum
  // setInterval/setTimeout do script sobreviver ao fim do teste
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const [tipo, ouvinte, opcoes] of ouvintes.splice(0)) document.removeEventListener(tipo, ouvinte, opcoes)
  for (const [tipo, ouvinte, opcoes] of ouvintesWin.splice(0)) window.removeEventListener(tipo, ouvinte, opcoes)
  document.body.innerHTML = ''
  localStorage.clear()
  delete (window as unknown as { commandsManager?: unknown }).commandsManager
})

function montar(html: string) {
  document.body.innerHTML = html
  vi.useFakeTimers()
  // o script do OHIF inicia laços de requestAnimationFrame; em teste eles viram
  // no-op para nao restar callback assincrono depois que o ambiente desmonta
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const pendurar = document.addEventListener.bind(document)
  const espia = vi.spyOn(document, 'addEventListener').mockImplementation(((tipo: string, ouvinte: EventListenerOrEventListenerObject, opcoes?: boolean | AddEventListenerOptions) => {
    ouvintes.push([tipo, ouvinte, opcoes])
    pendurar(tipo, ouvinte, opcoes)
  }) as typeof document.addEventListener)
  const pendurarWin = window.addEventListener.bind(window)
  const espiaWin = vi.spyOn(window, 'addEventListener').mockImplementation(((tipo: string, ouvinte: EventListenerOrEventListenerObject, opcoes?: boolean | AddEventListenerOptions) => {
    ouvintesWin.push([tipo, ouvinte, opcoes])
    pendurarWin(tipo, ouvinte, opcoes)
  }) as typeof window.addEventListener)
  // eslint-disable-next-line no-new-func
  new Function(SCRIPT)()
  vi.advanceTimersByTime(2000)
  espia.mockRestore()
  espiaWin.mockRestore()
}

it('no fim do teste, nada do script fica marcado para depois', async () => {
  montar('<p>x</p>')
  soltarObservadores()
  vi.clearAllTimers()
  vi.useRealTimers()
  const relogio = vi.spyOn(globalThis, 'setTimeout')
  document.body.innerHTML = '<p>outro teste</p>'
  await Promise.resolve() // as mudancas da pagina sao avisadas logo depois
  expect(relogio).not.toHaveBeenCalled()
  relogio.mockRestore()
})

describe('OHIF em portugues', () => {
  it('idioma pt-BR, dialogo de acompanhar medidas desligado', () => {
    montar('<p>x</p>')
    expect(localStorage.getItem('i18nextLng')).toBe('pt-BR')
    expect((window as unknown as { config: { disableConfirmationPrompts: boolean } }).config.disableConfirmationPrompts).toBe(true)
  })

  it('nao troca o idioma que a pessoa ja escolheu', () => {
    localStorage.setItem('i18nextLng', 'es')
    montar('<p>x</p>')
    expect(localStorage.getItem('i18nextLng')).toBe('es')
  })

  it('troca os textos em ingles; "No" e "Yes" so dentro de dialogo', () => {
    montar(`
      <span id="a">Delete measurement</span><span id="b">Add Label</span><span id="c">Patient</span>
      <span id="e">No</span>
      <div role="dialog"><button id="f">No</button><button id="g">Yes</button><p id="h">Track measurements for this series?</p></div>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('a'), txt('b'), txt('c')]).toEqual(['Apagar medida', 'Adicionar rótulo', 'Paciente'])
    expect(txt('e')).toBe('No') // fora de dialogo: nao mexe
    expect([txt('f'), txt('g'), txt('h')]).toEqual(['Não', 'Sim', 'Acompanhar as medidas desta série?'])
  })

  // Textos que o OHIF 3.9.2 de verdade mostra em ingles mesmo com o idioma
  // pt-BR (vistos na bancada em 07/12/2026: menus da regua e de "mais
  // ferramentas", dicas dos botoes e titulos dos paineis). Os nomes seguem os
  // da Estacao de Trabalho quando ha ferramenta igual.
  const MENUS: Array<[string, string]> = [
    ['Reset View', 'Restaurar a vista'],
    ['Flip Horizontal', 'Espelhar na horizontal'],
    ['Image Slice Sync', 'Sincronizar cortes'],
    ['Reference Lines', 'Linhas de referência'],
    ['Image Overlay', 'Textos sobre a imagem'],
    ['Cobb Angle', 'Ângulo de Cobb'],
    ['Zoom-in', 'Lupa'],
    ['Calibration', 'Calibrar por linha'],
    ['Dicom Tag Browser', 'Dados DICOM da imagem'],
    ['Magnify Probe', 'Lupa com valor do ponto'],
    ['Ultrasound Directional', 'Direcional (ultrassom)'],
    ['Window Level Region', 'Janela por região'],
    ['Window Level', 'Janela (brilho e contraste)'],
    ['Freehand ROI', 'Área à mão livre'],
    ['Spline ROI', 'Área por curva'],
    ['Livewire tool', 'Contorno assistido'],
    ['More Measure Tools', 'Mais ferramentas de medida'],
    ['More Tools', 'Mais ferramentas'],
    ['3D Rotate', 'Girar em 3D'],
    ['Capture', 'Capturar imagem'],
    ['Select a 3D viewport to enable this tool', 'Abra uma vista 3D para usar esta ferramenta'],
    ['Select an MPR viewport to enable this tool', 'Abra uma vista MPR para usar esta ferramenta'],
    ['Studies', 'Estudos'],
    ['Segmentations', 'Segmentações'],
  ]
  it.each(MENUS)('menu ou dica em ingles: "%s" vira "%s"', (ingles, portugues) => {
    montar(`<div><span id="x">${ingles}</span></div>`)
    expect(document.getElementById('x')!.textContent).toBe(portugues)
  })

  // Decisao D14 (07/12/2026): tres nomes da traducao do proprio OHIF passam a
  // ser os do Radix. HTML copiado do OHIF 3.9.2 (bancada): o nome aparece no
  // item do menu e na dica do botao.
  it('nomes do Radix no lugar dos do OHIF: Distância, Valor do ponto e Passar as imagens', () => {
    montar(`
      <div id="SplitButton"><div data-cy="MeasurementTools-list-menu" class="absolute z-10 top-0 mt-12 hidden">
        <div class="bg-secondary-dark flex flex-col"><div data-cy="Length"><div class="flex h-8 w-full"><span class="mr-5" id="regua">Tamanho</span></div></div></div>
      </div></div>
      <div id="SplitButton2"><div data-cy="MoreTools-list-menu" class="absolute z-10 top-0 mt-12 hidden">
        <div data-cy="StackScroll"><div><span class="mr-5" id="passar">Navegar Stacks</span></div></div>
        <div data-cy="Probe"><div><span class="mr-5" id="ponto">Prova</span></div></div>
      </div></div>
      <div id="react-portal"><div class="tooltip tooltip-bottom block z-50"><div class="tooltip-box bg-primary-dark border"><div id="dica">Tamanho</div></div></div></div>
      <span id="fora1">Tamanho</span><span id="fora2">Prova</span><button id="real">Tamanho real</button>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('regua'), txt('passar'), txt('ponto'), txt('dica')]).toEqual(['Distância', 'Passar as imagens', 'Valor do ponto', 'Distância'])
    // fora do menu e das dicas, as mesmas palavras podem ter outro sentido: nao mexe
    expect([txt('fora1'), txt('fora2'), txt('real')]).toEqual(['Tamanho', 'Prova', 'Tamanho real'])
  })

  it('o que ja esta em portugues (ou e nome proprio) fica como esta', () => {
    montar('<span id="a">Zoom</span><span id="b">Cine</span><span id="c">Layout</span><span id="d">Tamanho</span><span id="e">ENSAIO sem escala</span>')
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('a'), txt('b'), txt('c'), txt('d'), txt('e')]).toEqual(['Zoom', 'Cine', 'Layout', 'Tamanho', 'ENSAIO sem escala'])
  })

  // Os dialogos de anotacao do OHIF 3.9.2 NAO tem role="dialog": sao uma
  // caixa arrastavel (.DraggableItem). HTML copiado da bancada em 07/12/2026.
  it('dialogo "Calibrar por linha": titulo, pergunta e botoes em portugues', () => {
    montar(`
      <div class="fixed z-50 left-0 top-0 w-full h-full overflow-auto bg-black">
        <div id="draggableItem-dialog-enter-annotation" class="DraggableItem react-draggable">
          <div class="bg-primary-dark flex flex-col border-0 rounded outline-none">
            <span id="titulo">Calibration</span>
            <label id="pergunta">Actual Physical distance (mm)</label>
            <input data-cy="input-annotation" id="campo" value="320.87" />
            <div class="flex items-center justify-end pt-[20px]"><button id="cancelar">Cancel</button><button data-cy="Save-btn" id="salvar">Save</button></div>
          </div>
        </div>
      </div>
      <button id="fora">Save</button>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('titulo'), txt('pergunta'), txt('cancelar'), txt('salvar')]).toEqual(['Calibrar por linha', 'Distância real (mm)', 'Cancelar', 'Salvar'])
    expect((document.getElementById('campo') as HTMLInputElement).value).toBe('320.87') // o que a pessoa digitou nao muda
    expect(txt('fora')).toBe('Save') // fora de dialogo: nao mexe
  })

  it('dialogo do texto (rotulo da medida e seta): chama-se "Anotação"; no menu da barra, "Annotation" e a seta com texto', () => {
    montar(`
      <div id="draggableItem-select-annotation" class="DraggableItem react-draggable">
        <span id="titulo">Annotation</span>
        <input data-cy="input-annotation" id="campo" placeholder="Enter label" />
        <button data-cy="save-btn" id="salvar">Save</button>
      </div>
      <div data-cy="ArrowAnnotate"><span id="menu">Annotation</span></div>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect(txt('titulo')).toBe('Anotação')
    expect(txt('salvar')).toBe('Salvar')
    expect((document.getElementById('campo') as HTMLInputElement).placeholder).toBe('Digite o texto')
    expect(txt('menu')).toBe('Seta com texto')
  })

  it('painel de medidas: titulo com a contagem, botoes e medida sem rotulo', () => {
    montar(`
      <span id="um">Measurements (1)</span><span id="zero">Measurements (0)</span><span id="doze">Measurements (12)</span>
      <span id="csv">CSV</span><span id="todas">Delete All</span><span id="vazio">(empty)</span>
      <span id="outro">Measurements (abc)</span>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('um'), txt('zero'), txt('doze')]).toEqual(['Medidas (1)', 'Medidas (0)', 'Medidas (12)'])
    expect([txt('csv'), txt('todas'), txt('vazio')]).toEqual(['CSV', 'Apagar todas', '(sem rótulo)'])
    expect(txt('outro')).toBe('Measurements (abc)')
  })

  // Decisao D10 (07/12/2026): o botao "Create SR" do painel de medidas tenta
  // GRAVAR um objeto no estudo (um relatorio DICOM das medidas). O Radix nao
  // emite laudos, e a portaria so deixaria gravar quem e administrador: o
  // botao sai da tela. HTML copiado do OHIF 3.9.2 (bancada).
  it('o botao "Create SR" (gravar no estudo) fica escondido; CSV e "Apagar todas" continuam', () => {
    montar(`
      <div class="measurement-table-header"><div class="bg-background flex h-9 w-full items-center rounded pr-0.5"><div class="flex space-x-1">
        <button id="csv" class="inline-flex items-center justify-center whitespace-nowrap"><svg></svg>CSV</button>
        <button id="sr" class="inline-flex items-center justify-center whitespace-nowrap"><svg></svg>Create SR</button>
        <button id="todas" class="inline-flex items-center justify-center whitespace-nowrap"><svg></svg>Delete All</button>
      </div></div></div>
      <p id="texto">Create SR</p>`)
    const el = (id: string) => document.getElementById(id) as HTMLElement
    expect(el('sr').style.display).toBe('none')
    expect(el('sr').getAttribute('aria-hidden')).toBe('true')
    expect(el('sr').tabIndex).toBe(-1) // nem pelo teclado
    expect(el('csv').style.display).toBe('')
    expect(el('todas').style.display).toBe('')
    expect(el('todas').textContent).toBe('Apagar todas')
    expect(el('texto').style.display).toBe('') // so esconde BOTAO; um texto solto fica
  })

  it('datas em ingles viram dia/mes/ano', () => {
    // os dois formatos que o OHIF 3.9.2 usa: no canto da imagem e na lista de series
    montar(`
      <span id="a">Jan 1, 2026</span><span id="b">01-Jan-2026</span><span id="c">Dec 25, 2025</span><span id="d">09-Aug-2024</span>
      <span id="e">Jan 1</span><span id="f">2026-01-01</span><span id="g">Janeiro 1, 2026</span>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('a'), txt('b'), txt('c'), txt('d')]).toEqual(['01/01/2026', '01/01/2026', '25/12/2025', '09/08/2024'])
    expect([txt('e'), txt('f'), txt('g')]).toEqual(['Jan 1', '2026-01-01', 'Janeiro 1, 2026']) // nao sao os formatos do OHIF: nao mexe
  })

  it('janela (W/L) do canto da imagem: "Larg." e "Nív.", como na Estacao - HTML copiado do OHIF 3.9.2', () => {
    // no OHIF de verdade a palavra e o numero ficam em pedacos SEPARADOS
    montar(`
      <div class="viewport-overlay overlay-bottom left-view"><div>
        <div class="overlay-item flex flex-row"><span class="mr-1 shrink-0" id="w">W:</span><span class="ml-1 mr-2 shrink-0" id="wn">255</span><span class="mr-1 shrink-0" id="l">L:</span><span class="ml-1 shrink-0" id="ln">128</span></div>
      </div></div>
      <span id="fora">L:</span><span id="fora2">W:</span>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('w'), txt('wn'), txt('l'), txt('ln')]).toEqual(['Larg.', '255', 'Nív.', '128'])
    // fora do canto da imagem "L:" e "W:" podem ser outra coisa (lado esquerdo, largura): nao mexe
    expect([txt('fora'), txt('fora2')]).toEqual(['L:', 'W:'])
  })

  describe('tecla Delete', () => {
    type Janela = { cornerstoneTools?: unknown; services?: unknown }
    const apagarMedida = vi.fn()
    const apagarAnotacao = vi.fn()
    const redesenhar = vi.fn()
    function ohifDeVerdade(selecionadas: string[]) {
      // os mesmos caminhos que o OHIF 3.9.2 expoe na janela
      ;(window as unknown as Janela).cornerstoneTools = {
        annotation: { selection: { getAnnotationsSelected: () => selecionadas }, state: { removeAnnotation: apagarAnotacao } },
      }
      ;(window as unknown as Janela).services = {
        measurementService: { getMeasurement: (uid: string) => (uid.startsWith('medida') ? { uid } : undefined), remove: apagarMedida },
        cornerstoneViewportService: { getRenderingEngine: () => ({ render: redesenhar }) },
      }
    }
    afterEach(() => {
      apagarMedida.mockClear()
      apagarAnotacao.mockClear()
      redesenhar.mockClear()
      delete (window as unknown as Janela).cornerstoneTools
      delete (window as unknown as Janela).services
    })

    it('apaga a medida selecionada pelo servico de medidas (some da imagem e da lista)', () => {
      montar('<p>x</p>')
      ohifDeVerdade(['medida-1'])
      fireEvent.keyDown(document.body, { key: 'Delete' })
      expect(apagarMedida).toHaveBeenCalledTimes(1)
      expect(apagarMedida).toHaveBeenCalledWith('medida-1')
      expect(apagarAnotacao).not.toHaveBeenCalled()
    })

    it('varias selecionadas: apaga todas; desenho que nao e medida sai pelo estado das anotacoes e a imagem e redesenhada', () => {
      montar('<p>x</p>')
      ohifDeVerdade(['medida-1', 'desenho-2', 'medida-3'])
      fireEvent.keyDown(document.body, { key: 'Delete' })
      expect(apagarMedida.mock.calls.map((c) => c[0])).toEqual(['medida-1', 'medida-3'])
      expect(apagarAnotacao).toHaveBeenCalledWith('desenho-2')
      expect(redesenhar).toHaveBeenCalled()
    })

    it('nada selecionado: nao apaga nada', () => {
      montar('<p>x</p>')
      ohifDeVerdade([])
      fireEvent.keyDown(document.body, { key: 'Delete' })
      expect(apagarMedida).not.toHaveBeenCalled()
      expect(apagarAnotacao).not.toHaveBeenCalled()
    })

    it('digitando num campo, Delete e do campo: nao apaga medida', () => {
      montar('<input id="campo" /><textarea id="texto"></textarea>')
      ohifDeVerdade(['medida-1'])
      fireEvent.keyDown(document.getElementById('campo')!, { key: 'Delete' })
      fireEvent.keyDown(document.getElementById('texto')!, { key: 'Delete' })
      expect(apagarMedida).not.toHaveBeenCalled()
    })

    it('com um dialogo aberto, Delete nao apaga a medida que esta atras dele', () => {
      montar('<div role="dialog"><button id="ok">OK</button></div>')
      ohifDeVerdade(['medida-1'])
      fireEvent.keyDown(document.getElementById('ok')!, { key: 'Delete' })
      expect(apagarMedida).not.toHaveBeenCalled()
    })

    it('outra tecla nao apaga; e antes de o visualizador carregar, Delete nao da erro', () => {
      montar('<p>x</p>')
      expect(() => fireEvent.keyDown(document.body, { key: 'Delete' })).not.toThrow() // sem cornerstoneTools/services ainda
      ohifDeVerdade(['medida-1'])
      fireEvent.keyDown(document.body, { key: 'Backspace' })
      fireEvent.keyDown(document.body, { key: 'd' })
      expect(apagarMedida).not.toHaveBeenCalled()
    })

    it('se o visualizador mudar por dentro (versao diferente), Delete nao derruba a tela', () => {
      montar('<p>x</p>')
      ;(window as unknown as Janela).cornerstoneTools = { annotation: {} } // sem "selection"
      ;(window as unknown as Janela).services = {}
      expect(() => fireEvent.keyDown(document.body, { key: 'Delete' })).not.toThrow()
    })
  })
})
