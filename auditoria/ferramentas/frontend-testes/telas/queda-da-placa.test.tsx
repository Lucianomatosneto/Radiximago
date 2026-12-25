// @vitest-environment jsdom
//
// RDX-132 e RDX-135: o aviso de quando a placa de video para. Ele so promete o que acontece,
// oferece as saidas que existem e deixa copiar um diagnostico sem dado pessoal.
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QuedaDaPlaca, { ESPERA_RAZOAVEL_MS, type MotivoDaQueda } from '../../../../frontend/src/components/estacao/QuedaDaPlaca'
import { anotarPasso, anotarPlaca, contarMotores, textoDoDiagnostico } from '../../../../frontend/src/lib/estacao/diagnosticoPlaca'
import * as medidas from '../../../../frontend/src/lib/estacao/medidasGuardadas'
import { montarTela } from './apoio/montar'

const aoRecarregarImagem = vi.fn()
const montar = (motivo: MotivoDaQueda, voltaSozinha = false) =>
  montarTela(<QuedaDaPlaca motivo={motivo} voltaSozinha={voltaSozinha} aoRecarregarImagem={aoRecarregarImagem} />)
const colar = (writeText: (t: string) => Promise<undefined>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
const botao = (nome: string) => screen.queryByRole('button', { name: nome })
beforeEach(() => { vi.useFakeTimers(); aoRecarregarImagem.mockClear() })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); })

const boa = (nome: string) => ({ isContextLost: () => false, getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 7 }), getParameter: (n: number) => (n === 7 ? nome : '') }) as never

describe('aviso', () => {
  it('a página nunca conseguiu desenhar: orienta desde o começo, sem esperar 2 minutos', () => {
    montar('recusou', true)
    expect(screen.getByRole('alert').textContent).toMatch(/feche todas as janelas do navegador/)
    expect(botao('Recarregar a página')).toBeTruthy()
    expect(textoDoDiagnostico()).toMatch(/Placa: não informada/)
  })
  it('a imagem vai tentar voltar: não promete prazo; passados 2 minutos, orienta a recarregar a página', () => {
    anotarPlaca(boa('ANGLE'))
    montar('recusou', true)
    expect(screen.getByRole('alert').textContent).toMatch(/volta sozinha se o navegador liberar/)
    expect(screen.getByRole('alert').textContent).not.toMatch(/minuto/)
    expect(botao('Recarregar a página')).toBeNull()
    act(() => { vi.advanceTimersByTime(ESPERA_RAZOAVEL_MS + 1) })
    expect(screen.getByRole('alert').textContent).toMatch(/feche todas as janelas do navegador/)
    expect(botao('Recarregar a página')).toBeTruthy()
    expect(botao('Recarregar imagem')).toBeTruthy()
  })
  it('a placa parou com o exame aberto: o botão recarrega a imagem, e o aviso não muda com o tempo', () => {
    montar('parou')
    act(() => { vi.advanceTimersByTime(ESPERA_RAZOAVEL_MS * 2) })
    expect(screen.getByRole('alert').textContent).toMatch(/precisam ser refeitos/)
    fireEvent.click(botao('Recarregar imagem')!)
    expect(aoRecarregarImagem).toHaveBeenCalledTimes(1)
  })
  it('desenho desligado no navegador: diz para fechar e abrir, com botão de recarregar a página', () => {
    montar('semWebgl')
    expect(screen.getByRole('alert').textContent).toMatch(/Feche todas as janelas do navegador, abra de novo/)
    expect(botao('Recarregar a página')).toBeTruthy()
    expect(botao('Recarregar imagem')).toBeNull() // nao adiantaria
  })
})

describe('medidas que só existem nesta página', () => {
  const caderno = medidas.cadernoDaSerie('serie-do-teste')
  const m1 = { uid: 'm1', tipo: 'distancia', nome: '', plano: 'axial', corte: 3, pontos: [[1, 1, 2], [5, 1, 2]], normal: [0, 0, 1], cima: [0, -1, 0], texto: '', rotulo: null, media: null }
  const comMedida = (estado: 'soNaPagina' | 'salvo') => Object.assign(caderno, { estado, atual: [m1], base: { itens: estado === 'salvo' ? [m1] : [], versao: 1 }, aConferir: [] })
  const recarregar = vi.fn()
  beforeEach(() => {
    recarregar.mockClear()
    vi.stubGlobal('location', { ...window.location, reload: recarregar })
  })
  afterEach(() => { Object.assign(caderno, { atual: [], estado: 'salvo', base: { itens: [], versao: 1 } }); vi.unstubAllGlobals() })

  it.each(['semWebgl', 'recusou'] as const)('%s: avisa que somem e pede o segundo clique', (motivo) => {
    comMedida('soNaPagina')
    montar(motivo)
    act(() => { vi.advanceTimersByTime(ESPERA_RAZOAVEL_MS + 1) })
    expect(screen.getByRole('alert').textContent).toMatch(/há medidas que só existem nesta página/)
    expect(screen.getByRole('alert').textContent).not.toMatch(/medidas estão guardadas/)
    fireEvent.click(botao('Recarregar a página')!)
    fireEvent.click(botao('Recarregar e perder as medidas')!) // clique duplo: nao vale
    expect(recarregar).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1001) })
    fireEvent.click(botao('Recarregar e perder as medidas')!)
    expect(recarregar).toHaveBeenCalledTimes(1)
  })
  it('todas gravadas no servidor: diz isso, e um clique basta', () => {
    comMedida('salvo')
    montar('semWebgl')
    expect(screen.getByRole('alert').textContent).toMatch(/As medidas estão guardadas/)
    fireEvent.click(botao('Recarregar a página')!)
    expect(recarregar).toHaveBeenCalledTimes(1)
  })
  it('a medida deixou de estar gravada com o aviso aberto: o clique confere de novo', () => {
    montar('semWebgl')
    comMedida('soNaPagina')
    fireEvent.click(botao('Recarregar a página')!)
    expect(recarregar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/só existem nesta página/)
  })
})

describe('diagnóstico', () => {
  it('leva placa, motores e passos com a hora, sem endereço da página nem número de exame', async () => {
    window.history.replaceState(null, '', '/estacao?estudo=1.2.826.0.1.999')
    anotarPlaca(boa('ANGLE (Placa de Teste)'))
    contarMotores({ criados: 2, reaproveitados: 5, caidos: 1, guardados: 1 })
    for (let i = 1; i <= 60; i++) anotarPasso(`passo ${i}`)
    const writeText = vi.fn(async (_t: string) => undefined)
    colar(writeText)
    montar('parou')
    await act(async () => { fireEvent.click(botao('Copiar diagnóstico')!) })
    const texto = writeText.mock.calls[0][0]
    expect(texto).toContain('Placa: ANGLE (Placa de Teste)')
    expect(texto).toContain('2 criados, 5 reaproveitados, 1 guardados, 1 caídos')
    expect(texto).toMatch(/\d\d:\d\d:\d\d passo 60/)
    expect(texto).not.toMatch(/passo 20$/m) // so os ultimos 40
    expect(texto).toMatch(/passo 21$/m)
    expect(texto).not.toMatch(/1\.2\.826|estudo|https?:/)
    expect(screen.getByRole('status').textContent).toMatch(/Copiado/)
  })
  it('sem permissão para copiar: mostra o texto para copiar à mão', async () => {
    colar(async () => { throw new Error('negado') })
    montar('parou')
    await act(async () => { fireEvent.click(botao('Copiar diagnóstico')!) })
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('Últimos passos:')
  })
  it('com a área já perdida, não troca o nome da placa', () => {
    anotarPlaca({ isContextLost: () => true } as never)
    anotarPlaca(null)
    expect(textoDoDiagnostico()).toContain('ANGLE (Placa de Teste)')
  })
})
