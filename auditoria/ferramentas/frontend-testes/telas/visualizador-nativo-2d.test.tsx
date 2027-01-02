// @vitest-environment jsdom
//
// VISUALIZADOR 2D NATIVO (13/12/2026, Fatia 1):
// frontend/src/components/visualizador/VisualizadorNativo2D.tsx.
// Mostra uma serie 2D com o Cornerstone no lugar do iframe do OHIF. Aqui a
// camada de dados (pilha2d) e o motor (motor2d) sao SIMULADOS: confere-se o
// carregando -> imagem, a troca de ferramenta e o erro + "tentar de novo".
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const visorFake = {
  aplicarFerramenta: vi.fn(),
  girar: vi.fn(),
  inverter: vi.fn(),
  restaurar: vi.fn(),
  destruir: vi.fn(),
  vista: () => ({
    paraTela: (rx: number, ry: number) => [rx * 100, ry * 100] as [number, number],
    telaParaImagem: (x: number, y: number) => [x / 100, y / 100] as [number, number],
    largura: 100,
    altura: 100,
  }),
  assinarVista: () => () => {},
  totalCortes: () => 1,
  corteAtual: () => 0,
  irParaCorte: vi.fn(),
  assinarCorte: () => () => {},
}

vi.mock('../../../../frontend/src/lib/estacao/pilha2d', () => ({ carregarPilha2d: vi.fn() }))
vi.mock('../../../../frontend/src/lib/estacao/motor2d', () => ({ montarVisor2d: vi.fn() }))

import VisualizadorNativo2D, { type VisorNativoHandle } from '../../../../frontend/src/components/visualizador/VisualizadorNativo2D'
import { carregarPilha2d } from '../../../../frontend/src/lib/estacao/pilha2d'
import { montarVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'
import { girarMarcacoes } from '../../../../frontend/src/lib/orientacao'
import { comIdioma, montarTela } from './apoio/montar'

const mPilha = carregarPilha2d as unknown as ReturnType<typeof vi.fn>
const mMontar = montarVisor2d as unknown as ReturnType<typeof vi.fn>

beforeEach(() => {
  mPilha.mockReset()
  mMontar.mockReset()
  visorFake.aplicarFerramenta.mockReset()
  visorFake.girar.mockReset()
  visorFake.inverter.mockReset()
  visorFake.restaurar.mockReset()
  visorFake.destruir.mockReset()
  mMontar.mockResolvedValue(visorFake)
})
afterEach(() => cleanup())

describe('VisualizadorNativo2D', () => {
  it('carrega a serie e monta a pilha (janela no botao esquerdo)', async () => {
    mPilha.mockResolvedValue(['a', 'b'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie="1.2.serie" />)
    expect(screen.getByText('Carregando imagem…')).toBeTruthy()
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    expect(mPilha).toHaveBeenCalledWith('1.2.est', '1.2.serie', expect.any(Function), undefined)
    expect(visorFake.aplicarFerramenta).toHaveBeenCalledWith('janela')
    await waitFor(() => expect(screen.queryByText('Carregando imagem…')).toBeNull())
  })

  it.each([[false, 'não calibrado'], [true, ''], [null, '']])('N1-04: escala confirmada=%s: a régua recebe a marca', async (confirmada, marca) => {
    mPilha.mockImplementation(async (_e: string, _s: string | null, aoInfo?: (i: object) => void) => { aoInfo?.({ serie: 's', calibracao: null, pixelArquivoMm: 1, confirmada }); return ['a'] })
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalledWith(expect.anything(), ['a'], 0, marca, expect.anything()))
  })

  describe('corte em que abre (RDX-343)', () => {
    const pilha = (n: number, emCortes?: boolean) => mPilha.mockImplementation(async (_e: string, _s: string | null, aoInfo?: (i: object) => void) => { aoInfo?.({ serie: 's', calibracao: null, pixelArquivoMm: 1, confirmada: true, emCortes }); return Array.from({ length: n }, (_, i) => `c${i}`) })
    const abriuEm = () => mMontar.mock.calls.map((c) => c[2])
    it.each([[80, 40], [81, 40], [4, 2], [2, 1], [1, 0]])('tomografia de %s cortes abre no do meio, mesmo com marcação em outro', async (n, meio) => {
      pilha(n, true)
      montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} marcacoes={[{ id: 'm', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2, corte: 3 } as never]} />)
      await waitFor(() => expect(abriuEm()).toEqual([meio]))
    })
    it('radiografias na mesma série: abre na primeira, como sempre', async () => {
      pilha(3, false)
      montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
      await waitFor(() => expect(abriuEm()).toEqual([0]))
    })
    it('recarregar a mesma tomografia (depois de calibrar) continua no corte em que a pessoa estava; outra abre no meio', async () => {
      pilha(80, true)
      let mudou: (i: number) => void = () => {}
      mMontar.mockImplementation(async (_a: unknown, _ids: unknown, corte: number) => ({ ...visorFake, totalCortes: () => 80, corteAtual: () => corte, assinarCorte: (f: (i: number) => void) => { mudou = f; return () => {} } }))
      const ref = createRef<VisorNativoHandle>()
      const tela = montarTela(<VisualizadorNativo2D ref={ref} estudo="1.2.est" serie={null} imagemId={7} />)
      expect(await screen.findByText('41/80')).toBeTruthy()
      act(() => mudou(11))
      act(() => ref.current!.recarregar())
      await waitFor(() => expect(abriuEm()).toEqual([40, 11]))
      expect(await screen.findByText('12/80')).toBeTruthy()
      tela.rerender(comIdioma(<VisualizadorNativo2D ref={ref} estudo="1.2.outro" serie={null} imagemId={8} />))
      await waitFor(() => expect(abriuEm()).toEqual([40, 11, 40]))
    })
  })

  it('RDX-103: a placa de vídeo para com a imagem aberta: mostra o erro, e "Tentar de novo" monta outra vez', async () => {
    mPilha.mockResolvedValue(['a', 'b'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull()
    act(() => (mMontar.mock.calls[0][4] as { aoPerderImagem: () => void }).aoPerderImagem())
    expect((await screen.findByRole('alert')).textContent).toMatch(/A placa de vídeo parou/)
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    await waitFor(() => expect(mMontar).toHaveBeenCalledTimes(2))
  })

  it('trocar para Zoom aplica a ferramenta no visor', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Zoom' }))
    expect(visorFake.aplicarFerramenta).toHaveBeenCalledWith('zoom')
  })

  it('barra de rolagem dos cortes (tomografia): aparece com vários cortes e arrastar vai para o corte', async () => {
    visorFake.totalCortes = () => 5
    visorFake.corteAtual = () => 0
    visorFake.irParaCorte.mockClear()
    mPilha.mockResolvedValue(['a', 'b', 'c', 'd', 'e'])
    try {
      montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
      await waitFor(() => expect(mMontar).toHaveBeenCalled())
      const barra = await screen.findByRole('slider')
      expect((barra as HTMLInputElement).max).toBe('4')
      expect(screen.getByText('1/5')).toBeTruthy()
      fireEvent.change(barra, { target: { value: '3' } })
      expect(visorFake.irParaCorte).toHaveBeenCalledWith(3)
    } finally {
      visorFake.totalCortes = () => 1
      visorFake.corteAtual = () => 0
    }
  })

  it('imagem única (radiografia 2D): não mostra a barra de rolagem', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('historicoEdicao: desfazer/refazer dos ajustes do visor (inverter cores)', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} historicoEdicao />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    // sem ações ainda: Desfazer desabilitado
    expect((screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement).disabled).toBe(true)
    // inverter cores: aplica no visor e registra um passo
    fireEvent.click(screen.getByRole('button', { name: 'Inverter cores' }))
    expect(visorFake.inverter).toHaveBeenCalledTimes(1)
    const desfazer = screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement
    expect(desfazer.disabled).toBe(false)
    // desfazer: inverte de novo (volta ao normal) e habilita o Refazer
    fireEvent.click(desfazer)
    expect(visorFake.inverter).toHaveBeenCalledTimes(2)
    const refazer = screen.getByRole('button', { name: 'Refazer' }) as HTMLButtonElement
    expect(refazer.disabled).toBe(false)
    // refazer: aplica de novo
    fireEvent.click(refazer)
    expect(visorFake.inverter).toHaveBeenCalledTimes(3)
  })

  describe('RDX-339: medidas no histórico do quadro', () => {
    type Passo = { uid: string; antes: unknown; depois: unknown }
    function comMedidas() {
      let ouvinte: (p: Passo[]) => void = () => undefined
      const estado = { ha: false, escolhida: null as string | null, vale: true, meia: false }
      const edicao = {
        temMedidas: () => estado.ha, escolhida: () => estado.escolhida, emDesenho: () => estado.meia, cancelarDesenho: vi.fn(() => { const havia = estado.meia; estado.meia = false; return havia }), emDia: vi.fn(), falta: () => 0,
        aplicar: vi.fn((_p: Passo, _tras: boolean) => estado.vale), passoDeApagar: (uid: string) => ({ uid, antes: 'a', depois: null }),
        assinar: (o: typeof ouvinte) => { ouvinte = o; return () => undefined },
      }
      mPilha.mockResolvedValue(['a'])
      mMontar.mockResolvedValue({ ...visorFake, edicao })
      const medir = (uid: string) => act(() => { estado.ha = true; estado.escolhida = uid; ouvinte([{ uid, antes: null, depois: 'd' }]) })
      return { edicao, estado, medir }
    }
    const visor = () => screen.getByTestId('visor-nativo-2d')
    const ctrlZ = (onde: Element = document.body) => fireEvent.keyDown(onde, { key: 'z', ctrlKey: true })

    it('sem histórico do visor (Curadoria): os botões surgem com a primeira medida; girar e inverter não entram', async () => {
      const { edicao, medir } = comMedidas()
      montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
      await waitFor(() => expect(mMontar).toHaveBeenCalled())
      fireEvent.click(await screen.findByRole('button', { name: 'Inverter cores' }))
      expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
      medir('r')
      fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
      expect(edicao.aplicar).toHaveBeenLastCalledWith(expect.objectContaining({ uid: 'r' }), true)
      expect((screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement).disabled).toBe(true)
      expect(visorFake.inverter).toHaveBeenCalledTimes(1)
    })

    it('as teclas só valem com o último clique neste quadro, e não para quem digita nem para o quadro que não é o escolhido', async () => {
      const { edicao, medir } = comMedidas()
      const tela = (emUso: boolean) => <><input aria-label="texto" /><VisualizadorNativo2D estudo="1.2.est" serie={null} emUso={emUso} /></>
      const { rerender } = montarTela(tela(true))
      await waitFor(() => expect(mMontar).toHaveBeenCalled())
      await screen.findByRole('button', { name: 'Zoom' })
      medir('r')
      ctrlZ()
      fireEvent.pointerDown(visor())
      ctrlZ(screen.getByRole('textbox', { name: 'texto' }))
      rerender(comIdioma(tela(false)))
      ctrlZ()
      expect(edicao.aplicar).not.toHaveBeenCalled()
      rerender(comIdioma(tela(true)))
      ctrlZ()
      expect(edicao.aplicar).toHaveBeenCalledTimes(1)
      fireEvent.pointerDown(document.body)
      fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true })
      expect(edicao.aplicar).toHaveBeenCalledTimes(1)
    })

    it('Delete e o botão apagam a escolhida, e o desfazer a traz; passo que não vale mais é pulado', async () => {
      const { edicao, estado, medir } = comMedidas()
      montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} historicoEdicao />)
      await waitFor(() => expect(mMontar).toHaveBeenCalled())
      await screen.findByRole('button', { name: 'Zoom' })
      // RDX-350: a lixeira ja esta la, apagada: se surgisse com a medida, empurraria os vizinhos
      const grupo = () => Array.from(screen.getByRole('button', { name: 'Desfazer' }).parentElement!.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))
      const semMedida = grupo()
      expect(semMedida).toHaveLength(3)
      expect((screen.getByRole('button', { name: /^Apagar a medida/ }) as HTMLButtonElement).disabled).toBe(true)
      medir('r')
      expect(grupo()).toEqual(semMedida)
      expect((screen.getByRole('button', { name: /^Apagar a medida/ }) as HTMLButtonElement).disabled).toBe(false)
      fireEvent.pointerDown(visor())
      fireEvent.keyDown(document.body, { key: 'Delete' })
      await waitFor(() => expect(edicao.aplicar).toHaveBeenCalledWith({ uid: 'r', antes: 'a', depois: null }, false))
      ctrlZ()
      expect(edicao.aplicar).toHaveBeenLastCalledWith({ uid: 'r', antes: 'a', depois: null }, true)
      fireEvent.click(screen.getByRole('button', { name: /^Apagar a medida/ }))
      estado.vale = false
      estado.meia = true
      const antes = edicao.aplicar.mock.calls.length
      ctrlZ() // so desiste da que esta pela metade
      estado.meia = true
      fireEvent.click(screen.getByRole('button', { name: /^Apagar a medida/ }))
      expect(edicao.aplicar).toHaveBeenCalledTimes(antes)
      ctrlZ() // nenhum passo vale: a lista esvazia, sem travar
      expect((screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement).disabled).toBe(true)
    })
  })

  it('barraOculta: esconde a barra de ferramentas inteira (controle externo "retrair tudo")', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} barraOculta />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Zoom' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Recolher a barra/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Inverter cores/ })).toBeNull()
  })

  it('recolher a barra esconde as ferramentas; mostrar traz de volta', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    // começa com as ferramentas visíveis
    expect(screen.getByRole('button', { name: 'Zoom' })).toBeTruthy()
    // recolher a barra inteira: só sobra o punho ("Mostrar a barra")
    fireEvent.click(screen.getByRole('button', { name: 'Recolher a barra' }))
    expect(screen.queryByRole('button', { name: 'Zoom' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Inverter cores' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Mostrar a barra' })).toBeTruthy()
    // mostrar de novo traz as ferramentas
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar a barra' }))
    expect(screen.getByRole('button', { name: 'Zoom' })).toBeTruthy()
  })

  it('inverter cores liga/desliga no mesmo ícone (sem "restaurar")', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    const inverter = screen.getByRole('button', { name: 'Inverter cores' })
    fireEvent.click(inverter)
    expect(visorFake.inverter).toHaveBeenCalledTimes(1)
    expect(inverter.getAttribute('aria-pressed')).toBe('true')
    // clicar de novo no MESMO ícone desliga a inversão
    fireEvent.click(inverter)
    expect(visorFake.inverter).toHaveBeenCalledTimes(2)
    expect(inverter.getAttribute('aria-pressed')).toBe('false')
    // o "Restaurar" foi removido (pedido 16/12)
    expect(screen.queryByRole('button', { name: 'Restaurar' })).toBeNull()
  })

  it('liga/desliga: clicar na ferramenta ativa desliga (aplica "nenhuma")', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    const zoom = screen.getByRole('button', { name: 'Zoom' })
    fireEvent.click(zoom) // liga
    expect(visorFake.aplicarFerramenta).toHaveBeenLastCalledWith('zoom')
    expect(zoom.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(zoom) // desliga
    expect(visorFake.aplicarFerramenta).toHaveBeenLastCalledWith('nenhuma')
    expect(zoom.getAttribute('aria-pressed')).toBe('false')
  })

  it('permitirDesenho: botoes de forma; escolher uma entra no modo desenho', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie="1.2.serie" permitirDesenho />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    const oval = screen.getByRole('button', { name: 'Oval' })
    expect(screen.queryByTestId('camada-desenho-nativo')).toBeNull()
    fireEvent.click(oval)
    await waitFor(() => expect(screen.getByTestId('camada-desenho-nativo')).toBeTruthy())
  })

  it('modo desenho: mostra a camada de desenho sobre o visor', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie="1.2.serie" desenhando="oval" />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('camada-desenho-nativo')).toBeTruthy())
  })

  it('com marcacoes: desenha a camada de marcacoes por cima', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(
      <VisualizadorNativo2D
        estudo="1.2.est"
        serie="1.2.serie"
        marcacoes={[{ id: 'm1', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2 }]}
      />,
    )
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    await waitFor(() => expect(document.querySelector('svg')).toBeTruthy())
  })

  it('expoe girar pela ref (a Curadoria gira a imagem por aqui)', async () => {
    mPilha.mockResolvedValue(['a'])
    const ref = createRef<VisorNativoHandle>()
    montarTela(<VisualizadorNativo2D ref={ref} estudo="1.2.est" serie="1.2.serie" />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    ref.current?.girar(90)
    expect(visorFake.girar).toHaveBeenCalledWith(90)
  })

  it('a regua (medida) aciona a ferramenta no visor', async () => {
    mPilha.mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie="1.2.serie" />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Régua' }))
    expect(visorFake.aplicarFerramenta).toHaveBeenCalledWith('regua')
  })

  it('erro ao carregar: mostra aviso e "tentar de novo" recomeca', async () => {
    mPilha.mockRejectedValueOnce(new Error('falha-dicomweb')).mockResolvedValueOnce(['a'])
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie="1.2.serie" />)
    await waitFor(() => expect(screen.getByText('O servidor não conseguiu entregar esta imagem.')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(mPilha).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
  })

  // RDX-312: onde o erro oferecia o OHIF, a tela diz o motivo e oferece tentar de novo
  it.each([
    ['sem-permissao', /acesso a esta imagem foi recusado/],
    ['falha-dicomweb', 'O servidor não conseguiu entregar esta imagem.'],
    ['sem-serie', 'Não há imagem neste exame.'],
    ['sem-imagens', 'Não há imagem neste exame.'],
    ['outra coisa', 'Não foi possível carregar a imagem.'],
  ])('falha "%s": diz o motivo, com "Tentar de novo" e sem OHIF', async (codigo, texto) => {
    mPilha.mockRejectedValueOnce(new Error(codigo))
    montarTela(<VisualizadorNativo2D estudo="1.2.est" />)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(texto))
    expect(within(screen.getByRole('alert')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tentar de novo'])
  })

  it('avisa uma vez quando a imagem aparece, e tambem quando a carga falha', async () => {
    const aoResolver = vi.fn()
    let chegar!: (ids: string[]) => void
    mPilha.mockReturnValueOnce(new Promise<string[]>((ok) => { chegar = ok }))
    montarTela(<VisualizadorNativo2D estudo="1.2.est" aoResolver={aoResolver} />)
    await new Promise((ok) => setTimeout(ok, 20))
    expect(aoResolver).not.toHaveBeenCalled()
    chegar(['a'])
    await waitFor(() => expect(aoResolver).toHaveBeenCalledOnce())
    cleanup()
    aoResolver.mockClear()
    mPilha.mockRejectedValueOnce(new Error('falha-dicomweb'))
    montarTela(<VisualizadorNativo2D estudo="1.2.est" aoResolver={aoResolver} />)
    await waitFor(() => expect(aoResolver).toHaveBeenCalledOnce())
  })

  // RDX-323: na Curadoria, a marcacao girava duas vezes depois de o giro ser gravado
  it('giro gravado com a imagem aberta: a marcação fica no lugar do arquivo aberto, e a carga nova recomeça a conta', async () => {
    mPilha.mockImplementation(async (_e: string, _s: string | null, aoInfo?: (i: object) => void) => { aoInfo?.({ serie: 's', calibracao: null, pixelArquivoMm: 1 }); return ['a'] })
    const DE_PE = { id: 'm', tipo: 'oval' as const, x: 0.1, y: 0.2, largura: 0.2, altura: 0.2 }
    const caminho = () => document.querySelector('svg > g path')?.getAttribute('d')
    const tela = (giro: number, n = DE_PE) => <VisualizadorNativo2D estudo="1.2" serie={null} marcacoes={[n]} giroGravado={giro} />
    const { rerender } = montarTela(tela(90)) // 90 graus gravados antes de abrir: o arquivo ja veio assim
    await waitFor(() => expect(caminho()).toBeTruthy())
    const antes = caminho()
    for (const graus of [90, 180, 270] as const) {
      rerender(comIdioma(tela(90 + graus, girarMarcacoes([DE_PE], graus)[0] as typeof DE_PE)))
      const numeros = (d?: string | null) => (d ?? '').match(/-?[\d.]+/g)!.map((v) => Number(Number(v).toFixed(3)))
      const centro = (d?: string | null) => { const v = numeros(d); return v.slice(0, 2) }
      expect(centro(caminho()), `${graus} graus`).toEqual(centro(antes))
    }
    // recarregar traz o arquivo ja girado: nada mais a descontar
    act(() => (mMontar.mock.lastCall![4] as { aoPerderImagem: () => void }).aoPerderImagem())
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(screen.queryByText('Carregando imagem…')).toBeNull())
    const recarregada = caminho()
    expect(recarregada).not.toBe(antes)
    cleanup()
    montarTela(tela(0, girarMarcacoes([DE_PE], 270)[0] as typeof DE_PE)) // a mesma marcacao, aberta do zero
    await waitFor(() => expect(caminho()).toBe(recarregada))
  })

  it('carga(): nenhuma enquanto carrega ou com falha; outra depois de recarregar (RDX-333)', async () => {
    const ref = createRef<VisorNativoHandle>()
    mPilha.mockRejectedValueOnce(new Error('falha-dicomweb')).mockResolvedValue(['a'])
    montarTela(<VisualizadorNativo2D ref={ref} estudo="1.2.est" />)
    expect(ref.current!.carga()).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(ref.current!.carga()).toBeNull()
    await waitFor(() => expect(ref.current!.carga()).not.toBeNull())
    const primeira = ref.current!.carga()
    act(() => ref.current!.recarregar())
    await waitFor(() => expect(ref.current!.carga()).not.toBeNull())
    expect(ref.current!.carga()).not.toBe(primeira)
  })

  it('marcação desenhada depois do giro gravado sai na posição do arquivo novo', async () => {
    mPilha.mockImplementation(async (_e: string, _s: string | null, aoInfo?: (i: object) => void) => { aoInfo?.({ serie: 's', calibracao: null, pixelArquivoMm: 1 }); return ['a'] })
    const criar = vi.fn()
    const tela = (giro: number) => <VisualizadorNativo2D estudo="1.2" serie={null} desenhando="retangulo" onCriarMarcacao={criar} giroGravado={giro} />
    const { rerender } = montarTela(tela(0))
    await waitFor(() => expect(screen.getByTestId('camada-desenho-nativo')).toBeTruthy())
    rerender(comIdioma(tela(90)))
    const camada = screen.getByTestId('camada-desenho-nativo')
    fireEvent.pointerDown(camada, { clientX: 10, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(camada, { clientX: 30, clientY: 60, pointerId: 1 })
    fireEvent.pointerUp(camada, { clientX: 30, clientY: 60, pointerId: 1 })
    // no arquivo aberto: x 0,1 a 0,3 e y 0,2 a 0,6. Girado 90 graus: x 0,4 a 0,8 e y 0,1 a 0,3
    const m = criar.mock.calls[0][0]
    expect([m.x, m.y, m.largura, m.altura].map((v: number) => Number(v.toFixed(3)))).toEqual([0.4, 0.1, 0.4, 0.2])
  })

  describe('RDX-322: marcação de tomografia vale só no corte em que foi feita', () => {
    const OVAL = { tipo: 'oval' as const, x: 0.1, y: 0.2, largura: 0.2, altura: 0.2 }
    const NO_2 = { ...OVAL, id: 'a', plano: 'axial' as const, corte: 1 }
    const NO_5 = { ...OVAL, id: 'b', plano: 'axial' as const, corte: 4 }
    const SAGITAL = { ...OVAL, id: 'c', plano: 'sagital' as const, corte: 1 }
    const numeros = () => [...document.querySelectorAll('svg > g text')].map((t) => t.textContent)
    let mostrar: (i: number) => void
    beforeEach(() => {
      mostrar = () => {}
      visorFake.irParaCorte.mockReset()
      mPilha.mockResolvedValue(['a', 'b', 'c', 'd', 'e'])
      mMontar.mockResolvedValue({ ...visorFake, totalCortes: () => 5, assinarCorte: (f: (i: number) => void) => { mostrar = f; return () => {} } })
    })
    const abrir = async (props: object) => {
      const tela = (p: object) => <VisualizadorNativo2D estudo="1.2" serie={null} {...p} />
      const { rerender } = montarTela(tela(props))
      await waitFor(() => expect(screen.queryByText('Carregando imagem…')).toBeNull())
      return (p: object) => rerender(comIdioma(tela(p)))
    }

    it('aparece quando a imagem do corte chega, com o número dela; a barra sozinha não basta', async () => {
      await abrir({ marcacoes: [NO_2, NO_5, SAGITAL] })
      expect(numeros()).toEqual([])
      fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
      expect(numeros(), 'a imagem do corte 5 ainda não chegou').toEqual([])
      act(() => mostrar(4))
      expect(numeros()).toEqual(['2'])
      act(() => mostrar(1))
      expect(numeros(), 'a do sagital, com o mesmo número de corte, não aparece').toEqual(['1'])
    })

    it('diz quantas estão em outros cortes e leva à próxima', async () => {
      await abrir({ marcacoes: [NO_2, NO_5, SAGITAL] })
      expect(screen.getByText(/^1 marcação é do plano sagital ou coronal/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: '2 marcações em outros cortes · ir ao corte 2' }))
      expect(visorFake.irParaCorte).toHaveBeenLastCalledWith(1)
      act(() => mostrar(1))
      fireEvent.click(screen.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 5' }))
      expect(visorFake.irParaCorte).toHaveBeenLastCalledWith(4)
      act(() => mostrar(4))
      expect(screen.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 2' })).toBeTruthy()
    })

    it('com as marcações desligadas ou os controles recolhidos, o aviso não aparece', async () => {
      await abrir({ marcacoes: [NO_2, SAGITAL], mostrarMarcacoes: false })
      expect(screen.queryByText(/em outro corte|outra série/)).toBeNull()
      cleanup()
      await abrir({ marcacoes: [NO_2, SAGITAL], barraOculta: true }) // nem com os controles recolhidos
      expect(screen.queryByText(/em outro corte|outra série/)).toBeNull()
    })

    it('corte que esta série não tem: avisa, e não oferece ir', async () => {
      await abrir({ marcacoes: [{ ...NO_2, corte: 40 }] })
      expect(screen.getByText(/ou de outra série/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /ir ao corte/ })).toBeNull()
    })

    it('escolher uma marcação na lista leva ao corte dela, uma vez', async () => {
      const mudar = await abrir({ marcacoes: [NO_2, NO_5] })
      expect(visorFake.irParaCorte).not.toHaveBeenCalled()
      mudar({ marcacoes: [NO_2, NO_5], marcacaoIsolada: 1 })
      expect(visorFake.irParaCorte).toHaveBeenCalledTimes(1)
      expect(visorFake.irParaCorte).toHaveBeenCalledWith(4)
      act(() => mostrar(3)) // depois disso, a pessoa passa os cortes a vontade
      mudar({ marcacoes: [{ ...NO_2 }, { ...NO_5 }], marcacaoIsolada: 1 })
      expect(visorFake.irParaCorte).toHaveBeenCalledTimes(1)
    })

    it('RDX-330: pessoal de outro corte não aparece, e a tela leva até ela', async () => {
      await abrir({ marcacoesPessoais: [NO_5, { ...OVAL, id: 'p1' }] })
      expect(numeros()).toEqual(['2']) // a antiga, sem corte, continua em todos
      fireEvent.click(screen.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 5' }))
      act(() => mostrar(4))
      expect(numeros()).toEqual(['1', '2'])
    })

    it('RDX-330: diz onde está a pintura que não aparece; não conta a vazia nem a que tem tinta aqui', async () => {
      const P = { cor: '#f00', mascara: 'data:image/png;base64,AA==', dente: null, pixels: 9 }
      const segmentacoes = [
        { ...P, id: 1, nome: 'Canal', plano: 'axial', corte: 4 }, { ...P, id: 2, nome: 'Canal', plano: 'axial', corte: 2 }, { ...P, id: 3, nome: 'Raiz', plano: 'axial', corte: 0 },
        { ...P, id: 4, nome: 'Vazia', plano: 'axial', corte: 3, pixels: 0 }, { ...P, id: 5, nome: 'Seio', plano: 'coronal', corte: 0 },
      ]
      const mudar = await abrir({ segmentacoes, mostrarSegmentacoes: true })
      expect(screen.getByText(/^1 estrutura está pintada no plano sagital ou coronal/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: '1 estrutura pintada em outro corte · ir ao corte 3' })) // o mais perto do 1
      expect(visorFake.irParaCorte).toHaveBeenLastCalledWith(2)
      act(() => mostrar(3))
      expect(screen.getByRole('button', { name: /^2 estruturas pintadas em outros cortes · ir ao corte [35]$/ })).toBeTruthy()
      mudar({ segmentacoes, mostrarSegmentacoes: false })
      expect(screen.queryByText(/estrutura/)).toBeNull()
    })

    it('RDX-330: com as marcações desligadas, apontar na lista uma de outro corte diz onde ela está', async () => {
      const mudar = await abrir({ marcacoes: [NO_2, NO_5], mostrarMarcacoes: false })
      expect(screen.queryByRole('button', { name: /ir ao corte/ })).toBeNull()
      mudar({ marcacoes: [NO_2, NO_5], mostrarMarcacoes: false, focoMarcacao: 1 })
      expect(screen.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 5' })).toBeTruthy()
    })

    it('sugerida, pintura e destaque seguem a mesma regra; sem plano (radiografia), nada muda', async () => {
      const PINTURA = { id: 1, nome: 'Canal', cor: '#f00', mascara: 'data:image/png;base64,AA==', dente: null, plano: 'axial', corte: 4 }
      await abrir({ marcacoes: [OVAL, NO_2], marcacoesSugeridas: [NO_5], marcacoesPessoais: [{ ...OVAL, id: 'p1' }], focoMarcacao: 1, segmentacoes: [PINTURA], mostrarSegmentacoes: true })
      expect(numeros()).toEqual(['1', '1']) // a da ficha sem corte e a pessoal
      expect(document.querySelector('svg > g[opacity]'), 'a destacada está em outro corte: as daqui não ficam claras').toBeNull()
      const pintada = () => document.querySelector('[data-testid="visor-nativo-2d"] canvas, [data-testid="visor-nativo-2d"] [style*="mask"], [data-testid="visor-nativo-2d"] img') !== null
      expect(pintada()).toBe(false)
      act(() => mostrar(4))
      expect(numeros()).toEqual(['1', '1', '1'])
      expect(pintada()).toBe(true)
    })
  })
})
