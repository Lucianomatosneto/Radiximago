// @vitest-environment jsdom
//
// VISUALIZADOR DA SEGUNDA OPINIAO (frontend/src/components/segundaOpiniao/
// VisualizadorRevisao.tsx) - pedidos do video (22/11/2026):
//  - o icone "marcações do curador" aparece SEMPRE nesta tela (antes so
//    aparecia quando a ficha tinha marcacoes);
//  - as marcacoes sugeridas pelo revisor vao ao visor separadas das do curador
//    (tracejadas em rosa: ver camada-marcacoes-nativo.test.tsx).
// Dados inventados: nenhuma imagem real.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VisualizadorRevisao from '../../../../frontend/src/components/segundaOpiniao/VisualizadorRevisao'
import type { Marcacao } from '../../../../frontend/src/lib/marcacoes'
import { montarTela } from './apoio/montar'

vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', () => ({
  default: ({ estudo, serie, imagemId, marcacoes, marcacoesSugeridas, mostrarMarcacoes }: { estudo: string; serie?: string | null; imagemId?: number; marcacoes?: unknown[]; marcacoesSugeridas?: unknown[]; mostrarMarcacoes?: boolean }) => (
    <div data-testid="stub-nativo" data-serie={serie} data-imagem={imagemId}>{`${estudo} n:${marcacoes?.length ?? 0}/${marcacoesSugeridas?.length ?? 0}/${mostrarMarcacoes}`}</div>
  ),
}))

const VIEWER = { abrivel: true, study_instance_uid: '1.2.3' }
const DO_CURADOR: Marcacao[] = [{ id: 'c1', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2, achado: 'carie' }]
const SUGERIDAS: Marcacao[] = [{ id: 's1', tipo: 'seta', x1: 0.4, y1: 0.4, x2: 0.5, y2: 0.5 }]

function montar(props: Partial<Parameters<typeof VisualizadorRevisao>[0]> = {}) {
  const alternar = vi.fn()
  montarTela(
    <VisualizadorRevisao
      carregando={false}
      viewerInfo={VIEWER}
      marcacoes={DO_CURADOR}
      mostrarMarcacoes
      onAlternarMarcacoes={alternar}
      {...props}
    />,
  )
  return alternar
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('icone das marcacoes do curador', () => {
  it('aparece mesmo quando o curador nao fez marcacoes (texto que explica, e nao um botao desligado)', () => {
    montar({ marcacoes: [] })
    expect(screen.getByText(/O curador não fez marcações/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /marcações/ })).toBeNull()
  })

  it('com marcacoes: liga e desliga', () => {
    const alternar = montar()
    screen.getByRole('button', { name: 'Esconder marcações do curador (1)' }).click()
    expect(alternar).toHaveBeenCalledTimes(1)
  })
})

describe('marcacoes sugeridas pelo revisor', () => {
  it('vao ao visor junto com as do curador, mas separadas delas', () => {
    montar({ marcacoesSugeridas: SUGERIDAS })
    expect(screen.getByTestId('stub-nativo').textContent).toBe('1.2.3 n:1/1/true')
  })

  it('com as do curador escondidas, as sugeridas continuam na imagem', () => {
    montar({ marcacoesSugeridas: SUGERIDAS, mostrarMarcacoes: false })
    expect(screen.getByTestId('stub-nativo').textContent).toBe('1.2.3 n:1/1/false')
  })

  it('legenda explica o destaque', () => {
    montar({ marcacoesSugeridas: SUGERIDAS })
    expect(screen.getByText('Tracejado rosa: sugestões do revisor (1)')).toBeTruthy()
  })
})

describe('um visor so (RDX-312)', () => {
  it('nenhum botao, moldura ou texto do OHIF', () => {
    montar({ marcacoesSugeridas: SUGERIDAS })
    expect(document.querySelector('iframe')).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/OHIF/i)
  })
  it('abre a serie que o servidor informa; sem ela, o visor sabe qual e a imagem (RDX-327)', () => {
    montar({ viewerInfo: { ...VIEWER, series_instance_uid: '1.2.3.80', orthanc_reference_id: 41 } })
    expect(screen.getByTestId('stub-nativo').dataset).toMatchObject({ serie: '1.2.3.80', imagem: '41' })
  })
  it('sem o numero do estudo: o motivo que o servidor deu', () => {
    montar({ viewerInfo: { abrivel: false, motivo: 'Motivo do servidor.' } })
    expect(screen.getByText('Motivo do servidor.')).toBeTruthy()
    expect(screen.queryByTestId('stub-nativo')).toBeNull()
  })
})

// RDX-318: o servidor diz que a imagem saiu do acervo; antes a tela mandava "tentar de novo" para sempre
describe('imagem retirada do acervo', () => {
  const RETIRADA = { abrivel: false, codigo: 'imagem_retirada' as const, motivo: 'Esta imagem foi retirada do acervo.' }
  it('pedido esperando parecer: diz o motivo e o que acontece com o pedido, sem nova tentativa', () => {
    montar({ viewerInfo: RETIRADA, aguardandoParecer: true })
    expect(screen.getByText('Esta imagem foi retirada do acervo e não pode ser aberta.')).toBeTruthy()
    expect(screen.getByText(/volta para a fila de quem revisa/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByTestId('stub-nativo')).toBeNull()
  })
  it('parecer já recebido: só o motivo', () => {
    montar({ viewerInfo: RETIRADA })
    expect(screen.getByText('Esta imagem foi retirada do acervo e não pode ser aberta.')).toBeTruthy()
    expect(screen.queryByText(/fila de quem revisa/)).toBeNull()
  })
})
