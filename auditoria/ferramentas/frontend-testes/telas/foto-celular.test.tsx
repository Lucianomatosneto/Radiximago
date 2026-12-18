// @vitest-environment jsdom
//
// COMPONENTES da FOTO PELO CELULAR (remessa de varias fotos, 18/12/2026):
// frontend/src/components/envios/EnvioFotoCelular.tsx (coletar varias fotos e
// enviar todas juntas) e EditorFoto.tsx (tarja, recorte, girar, desfazer).
//
// A pessoa TIRA fotos (camera -> passam pelo EditorFoto) e/ou ESCOLHE do
// computador (varias de uma vez, entram direto na remessa). Preenche destino/
// paciente UMA vez e envia todas; no envio o componente percorre a remessa
// foto a foto (abre a janela do servidor e envia cada uma).
//
// SIMULADO (o navegador simulado nao tem): a camera, a leitura da imagem e o
// desenho em <canvas>. A foto "carregada" tem 4000 x 3000 px; o "pincel" do
// canvas e um gravador que anota cada comando (ex.: fillRect = tarja preta).
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EnvioFotoCelular from '../../../../frontend/src/components/envios/EnvioFotoCelular'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

// ---- simulacao do canvas e da imagem ----
const comandos: { nome: string; args: unknown[] }[] = []
function pincelFalso() {
  const anotar = (nome: string) => (...args: unknown[]) => void comandos.push({ nome, args })
  return {
    drawImage: anotar('drawImage'),
    fillRect: anotar('fillRect'),
    strokeRect: anotar('strokeRect'),
    setLineDash: anotar('setLineDash'),
    translate: anotar('translate'),
    rotate: anotar('rotate'),
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
  }
}
let toBlobFalha = false
beforeEach(() => {
  configure({ testIdAttribute: 'data-teste' }) // o projeto marca com data-teste
  comandos.length = 0
  toBlobFalha = false
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(pincelFalso as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback, tipo?: string) {
    cb(toBlobFalha ? null : new Blob([`${this.width}x${this.height}`], { type: tipo }))
  })
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 4000 })
  Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { configurable: true, get: () => 3000 })
  ;(HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = function (this: HTMLImageElement) {
    return this.src.includes('quebrada') ? Promise.reject(new Error('nao e imagem')) : Promise.resolve()
  }
  let n = 0
  URL.createObjectURL = vi.fn((o: Blob | MediaSource) => `blob:${(o as File).name === 'quebrada.jpg' ? 'quebrada' : 'ok'}-${++n}`)
  URL.revokeObjectURL = vi.fn()
  HTMLElement.prototype.setPointerCapture = vi.fn()
  // a foto aparece na tela do mesmo tamanho (1 px na tela = 1 px da foto)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const c = this as HTMLCanvasElement
    return { left: 0, top: 0, width: c.width || 100, height: c.height || 100, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  configure({ testIdAttribute: 'data-testid' }) // devolve o padrao para os outros arquivos
})

// ---- servidor ----
const agora = () => new Date().toISOString()
const daqui = (s: number) => new Date(Date.now() + s * 1000).toISOString()
const INICIAR = 'POST /envios/foto/iniciar'
function abrir(extra: Record<string, Rota> = {}, opcoes: ('pessoal' | 'analise' | 'fila')[] = ['pessoal', 'analise', 'fila']) {
  const servidor = servidorFalso({
    [INICIAR]: () => ({ corpo: { comprovante: 'cmp-teste', expira_em: daqui(300), agora_servidor: agora() } }),
    'POST /envios/foto': { status: 201, corpo: {} },
    ...extra,
  })
  const sair = vi.fn()
  montarTela(<EnvioFotoCelular opcoes={opcoes} analistas={[{ id: 4, nome: 'Professora Teste', perfil: 'professor' }]} onSair={sair} />)
  return { servidor, sair }
}
const foto = (nome = 'filme.jpg') => new File(['conteudo'], nome, { type: 'image/jpeg' })
const tela = () => screen.getByLabelText('Foto da radiografia para ajustar') as HTMLCanvasElement
/** camera -> abre o EditorFoto para a foto */
async function tirarFoto(usuario: ReturnType<typeof userEvent.setup>, arquivo = foto()) {
  await usuario.upload(screen.getByTestId('foto-entrada-camera'), arquivo)
}
/** computador -> adiciona varias direto na remessa */
async function doComputador(usuario: ReturnType<typeof userEvent.setup>, arquivos: File[]) {
  await usuario.upload(screen.getByTestId('foto-entrada-galeria'), arquivos)
}
function arrastar(de: [number, number], ate: [number, number]) {
  fireEvent.pointerDown(tela(), { clientX: de[0], clientY: de[1], pointerId: 1 })
  fireEvent.pointerMove(tela(), { clientX: ate[0], clientY: ate[1], pointerId: 1 })
  fireEvent.pointerUp(tela(), { pointerId: 1 })
}

describe('coletar a remessa', () => {
  it('comeca vazia e nao abre janela no servidor', async () => {
    const { servidor } = abrir()
    expect(await screen.findByTestId('remessa-vazia')).toBeTruthy()
    expect(servidor.alteracoes()).toEqual([])
  })

  it('escolher do computador adiciona varias fotos de uma vez', async () => {
    const usuario = userEvent.setup()
    abrir()
    await doComputador(usuario, [foto('a.jpg'), foto('b.jpg'), foto('c.jpg')])
    expect(await screen.findByTestId('contador-remessa')).toHaveProperty('textContent', '3 na remessa')
    expect(within(screen.getByTestId('remessa-fotos')).getAllByRole('img')).toHaveLength(3)
    expect(screen.getByRole('button', { name: /Revisar e enviar/ })).toBeTruthy()
  })

  it('remover tira a foto da remessa', async () => {
    const usuario = userEvent.setup()
    abrir()
    await doComputador(usuario, [foto('a.jpg'), foto('b.jpg')])
    await screen.findByTestId('contador-remessa')
    await usuario.click(within(screen.getByTestId('remessa-fotos')).getAllByTestId('remover-foto')[0])
    expect(screen.getByTestId('contador-remessa')).toHaveProperty('textContent', '1 na remessa')
  })

  it('"Cancelar este envio" sai', async () => {
    const usuario = userEvent.setup()
    const { sair } = abrir()
    await usuario.click(await screen.findByRole('button', { name: 'Cancelar este envio' }))
    expect(sair).toHaveBeenCalled()
  })
})

describe('ajustar a foto da camera (EditorFoto)', () => {
  it('a foto grande e reduzida para no maximo 2048 px; "Concluir" entra na remessa', async () => {
    const usuario = userEvent.setup()
    abrir()
    await tirarFoto(usuario)
    await waitFor(() => expect(tela().width).toBe(2048))
    expect(tela().height).toBe(1536)
    await usuario.click(screen.getByRole('button', { name: /Concluir ajuste/ }))
    expect(await screen.findByTestId('contador-remessa')).toHaveProperty('textContent', '1 na remessa')
  })

  it('tarja: arrastar cobre de preto a area; contador; desfazer volta', async () => {
    const usuario = userEvent.setup()
    abrir()
    await tirarFoto(usuario)
    await waitFor(() => expect(tela().width).toBe(2048))
    arrastar([100, 100], [400, 200])
    expect(screen.getByText('1 tarja aplicada')).toBeTruthy()
    expect(comandos.some((c) => c.nome === 'fillRect' && c.args.join() === '100,100,301,101')).toBe(true)
    arrastar([10, 10], [12, 12]) // muito pequena (menos de 8 px): ignorada
    expect(screen.getByText('1 tarja aplicada')).toBeTruthy()
    const desfazer = screen.getByRole('button', { name: /Desfazer/ }) as HTMLButtonElement
    expect(desfazer.disabled).toBe(false)
    await usuario.click(desfazer)
    expect(desfazer.disabled).toBe(true)
  })

  it('girar troca largura e altura; recortar deixa so a area escolhida', async () => {
    const usuario = userEvent.setup()
    abrir()
    await tirarFoto(usuario)
    await waitFor(() => expect(tela().width).toBe(2048))
    await usuario.click(screen.getByRole('button', { name: /Girar/ }))
    expect([tela().width, tela().height]).toEqual([1536, 2048])
    await usuario.click(screen.getByRole('button', { name: /Recortar/ }))
    expect(screen.getByRole('button', { name: /Recortar/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/Arraste o dedo para marcar a área que fica/)).toBeTruthy()
    arrastar([500, 400], [100, 100]) // arrastar ao contrario tambem vale
    await usuario.click(await screen.findByRole('button', { name: /Aplicar recorte/ }, { timeout: 2500 }))
    expect([tela().width, tela().height]).toEqual([400, 300])
    await usuario.click(screen.getByRole('button', { name: /Desfazer/ }))
    expect([tela().width, tela().height]).toEqual([1536, 2048])
  })

  it('arquivo que nao e imagem: avisa; "Trocar foto" volta para coletar', async () => {
    const usuario = userEvent.setup()
    abrir()
    await tirarFoto(usuario, foto('quebrada.jpg'))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível abrir esta foto. Tente outra.')
    await usuario.click(screen.getByRole('button', { name: /Trocar foto/ }))
    expect(screen.getByTestId('foto-entrada-galeria')).toBeTruthy()
  })

  it('o navegador nao consegue gerar o JPEG: avisa e fica no ajuste', async () => {
    const usuario = userEvent.setup()
    abrir()
    await tirarFoto(usuario)
    await waitFor(() => expect(tela().width).toBe(2048))
    toBlobFalha = true
    await usuario.click(screen.getByRole('button', { name: /Concluir ajuste/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível preparar a foto. Tente de novo.')
  })
})

describe('enviar a remessa', () => {
  /** adiciona N fotos do computador e vai para a tela de revisar */
  async function revisar(usuario: ReturnType<typeof userEvent.setup>, n = 1) {
    await doComputador(usuario, Array.from({ length: n }, (_, i) => foto(`f${i}.jpg`)))
    await screen.findByTestId('contador-remessa')
    await usuario.click(screen.getByRole('button', { name: /Revisar e enviar/ }))
    await screen.findByRole('button', { name: /Enviar todas/ })
  }

  it('so libera com a confirmacao; envia cada foto com comprovante e destino', async () => {
    const usuario = userEvent.setup()
    const { servidor } = abrir()
    await revisar(usuario, 2)
    const enviar = screen.getByRole('button', { name: /Enviar todas/ }) as HTMLButtonElement
    expect(enviar.disabled).toBe(true)
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Fila de curadoria/ }))
    await usuario.click(enviar)
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Fotos recebidas. enviada para a fila de curadoria.')
    // duas fotos: duas janelas + dois envios
    const caminhos = servidor.alteracoes().map((p) => p.caminho)
    expect(caminhos).toEqual(['/envios/foto/iniciar', '/envios/foto', '/envios/foto/iniciar', '/envios/foto'])
    expect(servidor.alteracoes().filter((p) => p.caminho === '/envios/foto').at(-1)?.corpo).toEqual({
      arquivo: 'arquivo:foto-2.jpg:image/jpeg',
      comprovante: 'cmp-teste',
      destino: 'fila',
      confirmacao_sem_identificacao: 'true',
    })
    expect(screen.getByText('2 de 2 enviadas.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Enviar mais fotos/ })).toBeTruthy()
  })

  it('sem marcar a confirmacao o botao fica travado', async () => {
    const usuario = userEvent.setup()
    abrir()
    await revisar(usuario, 1)
    expect((screen.getByRole('button', { name: /Enviar todas/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('tipo de exame (opcional) vai junto com a foto', async () => {
    const usuario = userEvent.setup()
    const { servidor } = abrir()
    await revisar(usuario, 1)
    await usuario.selectOptions(screen.getByLabelText('Tipo de exame (opcional)'), 'Periapical')
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Fila de curadoria/ }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    await screen.findByRole('status')
    expect((servidor.alteracoes().find((p) => p.caminho === '/envios/foto')?.corpo as Record<string, string>).tipo_radiografia).toBe('periapical')
  })

  it('para analise: exige escolher quem analisa; leva o recado', async () => {
    const usuario = userEvent.setup()
    const { servidor } = abrir()
    await revisar(usuario, 1)
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Enviar para análise/ }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    expect(screen.getByRole('alert').textContent).toBe('Escolha quem vai analisar.')
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Quem vai analisar' }), '4')
    await usuario.type(screen.getByRole('textbox', { name: 'Recado (opcional)' }), '  Pode olhar?  ')
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    await screen.findByRole('status')
    expect(servidor.alteracoes().find((p) => p.caminho === '/envios/foto')?.corpo).toMatchObject({ destino: 'analise', analista_id: '4', nota: 'Pode olhar?' })
  })

  it('dados do paciente: exige nome, nascimento, sexo e termo; grava depois de cada foto', async () => {
    const usuario = userEvent.setup()
    const { servidor } = abrir({
      'POST /envios/foto': { status: 201, corpo: { orthanc_reference_id: 77 } },
      'POST /envios/77/dados-paciente': { corpo: { mensagem: 'ok' } },
    })
    await revisar(usuario, 1)
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Enviar para análise/ }))
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Quem vai analisar' }), '4')
    await usuario.click(screen.getByRole('checkbox', { name: /Informar dados do paciente/ }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    expect(screen.getByRole('alert').textContent).toBe('Informe o nome do paciente.')
    expect(servidor.alteracoes().some((p) => p.caminho === '/envios/foto')).toBe(false)
    await usuario.type(screen.getByLabelText('Nome do paciente'), 'Maria Teste')
    fireEvent.change(screen.getByLabelText('Data de nascimento'), { target: { value: '1990-03-15' } })
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Sexo' }), 'feminino')
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    expect(screen.getByRole('alert').textContent).toBe('Anexe o termo de autorização assinado.')
    await usuario.upload(screen.getByLabelText(/Termo de autorização assinado/), new File(['%PDF-1.4'], 'termo.pdf', { type: 'application/pdf' }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    await waitFor(() => expect(servidor.alteracoes().map((p) => p.caminho)).toEqual(['/envios/foto/iniciar', '/envios/foto', '/envios/77/dados-paciente']))
    expect(servidor.alteracoes().at(-1)?.corpo).toMatchObject({ nome: 'Maria Teste', nascimento: '1990-03-15', sexo: 'feminino' })
    await screen.findByRole('status')
  })

  it('limite de envios por hora (429): avisa e as fotos continuam na remessa', async () => {
    const usuario = userEvent.setup()
    abrir({ [INICIAR]: { status: 429, corpo: { detail: 'Muitos envios.' } } })
    await revisar(usuario, 2)
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Fila de curadoria/ }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Você atingiu o limite de envios desta hora. Tente o restante mais tarde.')
    expect(screen.getByTestId('contador-remessa')).toHaveProperty('textContent', '2 na remessa')
  })

  it('uma foto falha e outra vai: avisa e a que falhou continua na remessa', async () => {
    const usuario = userEvent.setup()
    let vez = 0
    abrir({ 'POST /envios/foto': () => ({ status: ++vez === 1 ? 201 : 415, corpo: {} }) })
    await revisar(usuario, 2)
    await usuario.click(screen.getByRole('checkbox', { name: /Confirmo que as imagens não mostram dados/ }))
    await usuario.click(screen.getByRole('radio', { name: /Fila de curadoria/ }))
    await usuario.click(screen.getByRole('button', { name: /Enviar todas/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Algumas fotos não foram enviadas. Elas continuam na remessa; tente novamente.')
    expect(screen.getByTestId('contador-remessa')).toHaveProperty('textContent', '1 na remessa')
  })
})
