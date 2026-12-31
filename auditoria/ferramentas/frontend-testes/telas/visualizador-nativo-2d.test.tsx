// @vitest-environment jsdom
//
// VISUALIZADOR 2D NATIVO (13/12/2026, Fatia 1):
// frontend/src/components/visualizador/VisualizadorNativo2D.tsx.
// Mostra uma serie 2D com o Cornerstone no lugar do iframe do OHIF. Aqui a
// camada de dados (pilha2d) e o motor (motor2d) sao SIMULADOS: confere-se o
// carregando -> imagem, a troca de ferramenta e o erro + "tentar de novo".
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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
    expect(mPilha).toHaveBeenCalledWith('1.2.est', '1.2.serie', expect.any(Function))
    expect(visorFake.aplicarFerramenta).toHaveBeenCalledWith('janela')
    await waitFor(() => expect(screen.queryByText('Carregando imagem…')).toBeNull())
  })

  it.each([[false, 'não calibrado'], [true, ''], [null, '']])('N1-04: escala confirmada=%s: a régua recebe a marca', async (confirmada, marca) => {
    mPilha.mockImplementation(async (_e: string, _s: string | null, aoInfo?: (i: object) => void) => { aoInfo?.({ serie: 's', calibracao: null, pixelArquivoMm: 1, confirmada }); return ['a'] })
    montarTela(<VisualizadorNativo2D estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalledWith(expect.anything(), ['a'], 0, marca, expect.anything()))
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
    await waitFor(() => expect(screen.getByText('Não foi possível carregar a imagem.')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(mPilha).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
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
})
