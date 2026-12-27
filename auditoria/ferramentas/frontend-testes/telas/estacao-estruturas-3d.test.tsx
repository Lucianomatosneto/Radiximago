// @vitest-environment jsdom
//
// ESTRUTURAS PINTADAS DENTRO DO 3D DA ESTACAO (05/12/2026, Documento Mestre
// 5.3): frontend/src/components/estacao/EstruturasNo3d.tsx
// A superficie (vtk.js) e a janela 3D sao trocadas por falsas; a cena da
// Estacao e um "palco" que anota o que entrou e saiu. Conferido no Chrome
// com o volume sintetico: a estrutura fica em cima do dente certo.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EstruturasNo3d from '../../../../frontend/src/components/estacao/EstruturasNo3d'
import { montarTela, servidorFalso } from './apoio/montar'

const superficie = vi.hoisted(() => ({ atorDaEstrutura: vi.fn((e: { grade_paciente_mm?: unknown }) => (e.grade_paciente_mm ? { ator: 'superficie' } : null)) }))
vi.mock('../../../../frontend/src/components/segmentacao/cena3dEstrutura', () => superficie)
vi.mock('../../../../frontend/src/components/segmentacao/Estrutura3d', () => ({
  default: ({ nome, onFechar, aoCalibrar }: { nome: string; onFechar: () => void; aoCalibrar?: () => void }) => (
    <div role="dialog" aria-label={`3D de ${nome}`}><button type="button" onClick={onFechar}>fechar 3D</button>{aoCalibrar && <button type="button" onClick={aoCalibrar}>calibrar antes</button>}</div>
  ),
}))

const SEG = { id: 1, curation_id: 5, nome: 'Dente 11', dente: 11, cor: '#e69f00', largura: 10, altura: 10, mascara: 'data:,', atualizado_em: null, plano: 'axial', corte: 3 }
const DADOS = { nome: 'Dente 11', dimensoes: [1, 1, 1], espacamento_mm: [1, 1, 1], origem_mm: [0, 0, 0], dados: 'AQ==', grade_paciente_mm: [0, 0, 0] }

function palcoFalso() {
  const palco = { no3d: [] as string[], mostrarAtor3d: vi.fn((uid: string) => (palco.no3d = [...palco.no3d.filter((u) => u !== uid), uid], true)), tirarAtor3d: vi.fn((uid: string) => { palco.no3d = palco.no3d.filter((u) => u !== uid) }) }
  return palco
}

// troca o volume (outra serie/recarga) com um botao
function ComVolume({ palco }: { palco: ReturnType<typeof palcoFalso> }) {
  const [v, setV] = useState(1)
  return (
    <>
      <button type="button" onClick={() => setV(v + 1)}>novo volume</button>
      <EstruturasNo3d curationId={5} palco={() => palco} volumePronto={{ v }} />
    </>
  )
}

afterEach(() => {
  cleanup()
  superficie.atorDaEstrutura.mockClear()
})

describe('estruturas pintadas no 3D da Estacao', () => {
  it('lista as estruturas; ligar poe no 3D (uma busca so), desligar tira; volume novo poe de novo', async () => {
    const usuario = userEvent.setup()
    const s = servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG, { ...SEG, id: 2, corte: 4 }, { ...SEG, id: 3, plano: null, corte: null, nome: 'Raio X' }] } },
      'GET /segmentacoes/ficha/5/estrutura3d?*': { corpo: DADOS },
    })
    const palco = palcoFalso()
    montarTela(<ComVolume palco={palco} />)
    const caixa = await screen.findByRole('checkbox', { name: 'Mostrar Dente 11 no 3D' })
    expect(screen.getByText('2 cortes')).toBeTruthy()
    expect(screen.queryByText('Raio X')).toBeNull() // pintura de radiografia nao entra
    await usuario.click(caixa)
    await waitFor(() => expect(palco.no3d).toEqual(['estrutura-pintada-dente 11']))
    expect((caixa as HTMLInputElement).checked).toBe(true)
    expect(superficie.atorDaEstrutura).toHaveBeenCalledWith(expect.objectContaining({ nome: 'Dente 11' }), { opacidade: 0.85 })
    await usuario.click(caixa)
    expect(palco.no3d).toEqual([])
    await usuario.click(caixa)
    await waitFor(() => expect(palco.no3d).toEqual(['estrutura-pintada-dente 11']))
    // a 2a vez usa a superficie ja montada (sem pedir de novo ao servidor)
    expect(s.pedidos.filter((p) => p.caminho.includes('estrutura3d'))).toHaveLength(1)
    await usuario.click(screen.getByRole('button', { name: 'novo volume' }))
    expect(palco.mostrarAtor3d).toHaveBeenCalledTimes(3)
  })

  it('RDX-173: o 3D aberto por esta lista também leva à calibração', async () => {
    const u = userEvent.setup()
    servidorFalso({ 'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } } })
    const aoCalibrar = vi.fn()
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} aoCalibrar={aoCalibrar} />)
    await u.click(await screen.findByRole('button', { name: 'Abrir Dente 11 em 3D (girar, STL, foto)' }))
    await u.click(screen.getByRole('button', { name: 'calibrar antes' }))
    expect(aoCalibrar).toHaveBeenCalledTimes(1)
  })

  it('mede o volume da estrutura sob demanda (C-3, so ensino e pesquisa)', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'GET /segmentacoes/ficha/5/estrutura-volume?*': { corpo: { volume_mm3: 1234.5, volume_cm3: 1.235, uso: 'ensino_pesquisa' } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Volume' }))
    expect(await screen.findByText(/1,235 cm³$/)).toBeTruthy()
  })

  it.each([[false, 'Volume: 1,235 cm³ (não calibrado)'], [true, 'Volume: 1,235 cm³'], [null, 'Volume: 1,235 cm³']])('N1-04: calibrado=%s no volume', async (calibrado, texto) => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'GET /segmentacoes/ficha/5/estrutura-volume?*': { corpo: { volume_mm3: 1234.5, volume_cm3: 1.235, uso: 'ensino_pesquisa', calibrado } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Volume' }))
    expect((await screen.findByText(/cm³/)).textContent).toBe(texto)
  })

  it('volume indisponivel (recurso desligado): mostra "indisponível"', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'GET /segmentacoes/ficha/5/estrutura-volume?*': { status: 404, corpo: { detail: 'indisponível' } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Volume' }))
    expect(await screen.findByText('indisponível')).toBeTruthy()
  })

  it('remove a estrutura do volume (C-3): salva a serie sem a estrutura na pasta', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'POST /segmentacoes/ficha/5/subtrair-estrutura': { status: 201, corpo: { serie_uid: '1.2.9', total_cortes: 10, cortes_alterados: 3, item_id: 7, uso: 'ensino_pesquisa' } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Remover Dente 11 do volume' }))
    expect((await screen.findByRole('status')).textContent).toContain('3 cortes')
  })

  it('extrai só a estrutura (C-3): salva a serie só da estrutura na pasta', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'POST /segmentacoes/ficha/5/extrair-estrutura': { status: 201, corpo: { serie_uid: '1.2.8', total_cortes: 10, cortes_alterados: 2, item_id: 8, uso: 'ensino_pesquisa' } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Gerar série só de Dente 11' }))
    expect((await screen.findByRole('status')).textContent).toContain('só da estrutura')
  })

  it('remover do volume com o recurso desligado: avisa indisponivel', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'POST /segmentacoes/ficha/5/subtrair-estrutura': { status: 404, corpo: { detail: 'Recurso de volumetria indisponível no momento.' } },
    })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    await u.click(await screen.findByRole('button', { name: 'Volumetria' }))
    await u.click(await screen.findByRole('menuitem', { name: 'Remover Dente 11 do volume' }))
    expect((await screen.findByRole('status')).textContent).toContain('indisponível')
  })

  it('cortes inclinados: avisa e nao poe; erro do servidor aparece; abrir a janela 3D', async () => {
    const usuario = userEvent.setup()
    let falhar = false
    servidorFalso({
      'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } },
      'GET /segmentacoes/ficha/5/estrutura3d?*': () => (falhar ? { status: 422, corpo: { detail: 'A estrutura ainda não tem nada pintado.' } } : { corpo: { ...DADOS, grade_paciente_mm: null } }),
    })
    const palco = palcoFalso()
    montarTela(<EstruturasNo3d curationId={5} palco={() => palco} volumePronto={{ v: 1 }} />)
    const caixa = await screen.findByRole('checkbox', { name: 'Mostrar Dente 11 no 3D' })
    await usuario.click(caixa)
    expect((await screen.findByRole('status')).textContent).toContain('inclinados')
    expect(palco.no3d).toEqual([])
    falhar = true
    await usuario.click(caixa)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('A estrutura ainda não tem nada pintado.'))
    await usuario.click(screen.getByRole('button', { name: 'Abrir Dente 11 em 3D (girar, STL, foto)' }))
    expect(screen.getByRole('dialog', { name: '3D de Dente 11' })).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'fechar 3D' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sem estrutura pintada (ou erro na lista) nao mostra nada; sem cena ou sem volume nao liga', async () => {
    servidorFalso({ 'GET /segmentacoes/ficha/5': { status: 500, corpo: {} } })
    const { container } = montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={null} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container.textContent).toBe('')
    cleanup()
    const usuario = userEvent.setup()
    servidorFalso({ 'GET /segmentacoes/ficha/5': { corpo: { itens: [SEG] } } })
    montarTela(<EstruturasNo3d curationId={5} palco={() => null} volumePronto={{ v: 1 }} />)
    const caixa = await screen.findByRole('checkbox', { name: 'Mostrar Dente 11 no 3D' })
    await usuario.click(caixa)
    expect((caixa as HTMLInputElement).checked).toBe(false)
  })
})
