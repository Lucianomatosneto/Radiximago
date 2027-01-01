// @vitest-environment jsdom
//
// TOMOGRAFIA COMO UM ITEM SO (Parte B, 18/11/2026):
// - fila (FilaCuradoriaHorizontal): o exame em volume aparece uma vez, com
//   o selo "TC · N" (N = cortes); radiografias sem selo;
// - aviso da ficha (AvisoTextoNaImagem): explica que a ficha vale para o
//   exame inteiro e que a verificacao de texto olhou todos os cortes.
// 23/11/2026 (pedido do Luciano): o aviso "Confira a imagem antes de
// validar" ocupava a altura das caixas da curadoria. Agora ele APARECE AO
// ABRIR o exame, numa janela, e o curador marca que esta CIENTE de que tem
// de conferir se ha dados na imagem; depois disso o aviso some da tela.
// Sem texto achado, nada aparece (nem a faixa azul da tomografia).
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FilaCuradoriaHorizontal, { type ImagemPendente } from '../../../../frontend/src/components/curadoria/FilaCuradoriaHorizontal'
import AvisoTextoNaImagem from '../../../../frontend/src/components/curadoria/AvisoTextoNaImagem'
import { comIdioma, montarTela } from './apoio/montar'

vi.mock('../../../../frontend/src/components/MiniaturaFila', () => ({ default: () => null }))

afterEach(cleanup)

const item = (id: number, extra: Partial<ImagemPendente> = {}): ImagemPendente => ({
  orthanc_reference_id: id, orthanc_id: `oid-${id}`, resource_type: 'instance', dicomweb_url: null, ...extra,
})

function fila(itens: ImagemPendente[]) {
  return montarTela(
    <FilaCuradoriaHorizontal fila={itens} carregando={false} erro="" criandoId={null} onSelecionar={() => {}} />
  )
}

describe('fila de curadoria', () => {
  it('tomografia aparece com o selo de cortes; periapical sem selo', () => {
    fila([item(1, { em_volume: true, cortes: 120 }), item(2)])
    const selos = screen.getAllByText('TC · 120')
    expect(selos).toHaveLength(1)
    expect(selos[0].getAttribute('title')).toBe('Tomografia: 120 cortes, um exame só')
  })

  // 24/11/2026 (opcao A): o administrador ve a ficha em andamento de outro
  // curador com o nome de quem esta com ela; abrir = assumir
  it('ficha em andamento de outro curador: selo com o nome, avisando que abrir assume', () => {
    fila([item(1, { em_volume: true, cortes: 400, curation_id: 9, em_andamento_de: 'Curador Demonstração' }), item(2)])
    const selo = screen.getByText('Com Curador Demonstração')
    expect(selo.getAttribute('title')).toBe('Em andamento com Curador Demonstração. Ao abrir, você assume a ficha (fica registrado).')
    expect(screen.getAllByText(/^Com /)).toHaveLength(1)
  })

  it('sem a informacao de volume (servidor antigo) nada muda', () => {
    fila([item(1), item(2, { em_volume: false, cortes: 1 })])
    expect(screen.queryByText(/^TC ·/)).toBeNull()
  })
})

describe('aviso da ficha', () => {
  const ciente = () => screen.getByRole('checkbox', { name: /Estou ciente/ }) as HTMLInputElement
  const continuar = () => screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement

  it('tomografia tarjada: abre a janela de aviso; so continua depois de marcar "Estou ciente"', () => {
    const aoCiente = vi.fn()
    montarTela(<AvisoTextoNaImagem situacao="tarjado" regioes={2} cortes={3} onCiente={aoCiente} />)
    const janela = screen.getByRole('dialog', { name: 'Confira a imagem antes de validar.' })
    expect(janela.textContent).toMatch(/coberto automaticamente com tarja preta \(2 trechos\)/)
    expect(janela.textContent).toMatch(/Verificação feita nos 3 cortes do exame/)
    expect(continuar().disabled).toBe(true)
    fireEvent.click(continuar())
    expect(aoCiente).not.toHaveBeenCalled()
    fireEvent.click(ciente())
    fireEvent.click(continuar())
    expect(aoCiente).toHaveBeenCalledTimes(1)
  })

  it('RDX-338: as teclas ficam no aviso, mesmo com o foco atras dele; com outra janela por cima, sao dela', () => {
    const atras = vi.fn()
    document.addEventListener('keydown', atras)
    const { rerender } = montarTela(<><button type="button">ficha</button><AvisoTextoNaImagem situacao="nao_verificado" regioes={null} onCiente={vi.fn()} /></>)
    screen.getByRole('button', { name: 'ficha' }).focus()
    for (const key of ['Enter', 'ArrowRight', 'Tab', 'm', 'v']) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect(document.activeElement, key).toBe(ciente())
    }
    fireEvent.click(ciente())
    fireEvent.keyDown(ciente(), { key: 'Tab' })
    expect(document.activeElement).toBe(continuar())
    fireEvent.keyDown(continuar(), { key: 'Tab' })
    expect(document.activeElement).toBe(ciente())
    expect(atras).not.toHaveBeenCalled()
    rerender(comIdioma(<><AvisoTextoNaImagem situacao="nao_verificado" regioes={null} onCiente={vi.fn()} /><div role="alertdialog" aria-modal="true"><button type="button">sessão</button></div></>))
    const sessao = screen.getByRole('button', { name: 'sessão' })
    // aberta atras do aviso (o guia da Estacao, no primeiro acesso): nao leva as teclas
    sessao.focus()
    fireEvent.keyDown(sessao, { key: 'Enter' })
    expect(atras).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(ciente())
    // na frente: as teclas sao dela, e o foco que sair volta para ela
    Object.assign(document, { elementFromPoint: () => sessao })
    fireEvent.keyDown(ciente(), { key: 'Enter' })
    expect(atras).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(sessao)
    fireEvent.keyDown(sessao, { key: 'Enter' })
    expect(atras).toHaveBeenCalledTimes(1)
    delete (document as { elementFromPoint?: unknown }).elementFromPoint
    document.removeEventListener('keydown', atras)
  })
})
