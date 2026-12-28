// @vitest-environment jsdom
//
// GRAVAR UMA REGIAO DO VOLUME (RDX-042): frontend/src/components/estacao/useGravarNoVolume.tsx.
// Em exame maior que a mascara (1024), a borda da linha escudo e outra: a conta e refeita no
// tamanho da mascara, em TODOS os cortes, senao o servidor recusa o lote inteiro (RDX-167).
// SIMULADO: o servidor e o PNG da mascara (vira "m" + os lugares pintados).
import { act, cleanup, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useGravarNoVolume } from '../../../../frontend/src/components/estacao/useGravarNoVolume'
import { segurarRegiao, tuboNoCorte } from '../../../../frontend/src/lib/linhaEscudo'
import { useComumDaPintura } from '../../../../frontend/src/lib/pinturaNoQuadro'
import type { Escudo } from '../../../../frontend/src/lib/segmentacoes'
import { noPlano, type Regiao3d } from '../../../../frontend/src/lib/sementes3d'
import { montarTela, servidorFalso } from './apoio/montar'

vi.mock('../../../../frontend/src/lib/mascaraPng', () => ({
  codificar: (m: Uint8Array) => `m${Array.from(m.keys()).filter((i) => m[i]).join(',')}`,
  decodificarOuNulo: async () => null,
}))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const exame = { colunas: 3000, linhas: 90, cortes: 4 }
const [largura, altura] = [1024, 31]
const escudo = {
  nome: 'Dente', ligada: true, corte_inicial: 0, corte_final: 3, cortes: 4, linhas: 90, colunas: 3000, atualizado_em: null,
  pontos: [[0.1, 0.05], [0.1101, 0.05], [0.1101, 0.9], [0.1, 0.9]],
} as unknown as Escudo

it('nenhum corte do lote passa da linha escudo no tamanho da máscara', async () => {
  const caixa = { coluna: 250, linha: 0, corte: 0, colunas: 150, linhas: 90, cortes: 4 }
  const regiao: Regiao3d = { caixa, mascara: new Uint8Array(150 * 90 * 4).fill(1), voxels: 150 * 90 * 4, aviso: null }
  segurarRegiao(regiao, escudo, exame) // como a previa: ja sem o que passou, na conta do exame
  const fora = (m: Uint8Array | null, corte: number) => { const tubo = tuboNoCorte(escudo, 'axial', corte, largura, altura); return m!.filter((v, i) => v && !tubo[i]).length }
  // o caso do teste: no tamanho da mascara, ainda sobra tinta fora em todos os cortes
  for (let k = 0; k < 4; k++) expect(fora(noPlano(regiao, exame, 'axial', k, largura, altura), k)).toBeGreaterThan(0)

  let gravar!: ReturnType<typeof useGravarNoVolume>['gravar']
  function Tela() {
    gravar = useGravarNoVolume({ curationId: 1, comum: useComumDaPintura(), quem: 'semente' }).gravar
    return null
  }
  const s = servidorFalso({
    'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [] } },
    'POST /segmentacoes-pessoais/ficha/1/lote': { corpo: { itens: [] } },
  })
  montarTela(<Tela />)
  await act(async () => { await gravar({ regiao, exame, estrutura: { nome: 'Dente', dente: null, cor: '#ffffff' } }, escudo) })
  await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
  const { cortes } = s.alteracoes()[0].corpo as { cortes: { corte: number; mascara: string }[] }
  expect(cortes.map((c) => c.corte)).toEqual([0, 1, 2, 3])
  for (const c of cortes) {
    const m = new Uint8Array(largura * altura)
    for (const i of c.mascara.slice(1).split(',').filter(Boolean)) m[Number(i)] = 1
    expect(fora(m, c.corte), `corte ${c.corte}`).toBe(0)
    expect(m.includes(1)).toBe(true)
  }
})
