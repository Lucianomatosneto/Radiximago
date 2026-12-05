// @vitest-environment jsdom
//
// MELHORES MOMENTOS NA ESTACAO (05/12/2026, Documento Mestre 6.1):
// registrar o quadro (plano, corte, posicao, textos), listar e apagar.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MelhoresMomentos from '../../../../frontend/src/components/estacao/MelhoresMomentos'
import { montarTela, servidorFalso } from './apoio/montar'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const ITEM = { id: 5, plano: 'axial', corte: 63, total_cortes: 128, estrutura: 'Canal mandibular', descricao: 'Bem visível' }

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:miniatura')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('registra o quadro com plano, corte, posicao e textos; lista e apaga', async () => {
  const usuario = userEvent.setup()
  let lista: unknown[] = []
  const servidor = servidorFalso({
    'GET /momentos?serie=1.2.3': () => ({ corpo: { itens: lista } }),
    'POST /momentos': () => {
      lista = [ITEM]
      return { status: 201, corpo: ITEM }
    },
    'GET /momentos/5/imagem': { corpo: {} },
    'DELETE /momentos/5': () => {
      lista = []
      return { corpo: {} }
    },
  })
  const capturar = vi.fn(() => ({ plano: 'axial', png: PNG, corte: 63, total: 128, posicao: [1, 2, 3] }))
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={capturar} />)
  await usuario.click(screen.getByRole('button', { name: /Registrar este momento/ }))
  expect(screen.getByRole('group', { name: 'Novo melhor momento' }).textContent).toMatch(/corte 64 de 128/)
  await usuario.type(screen.getByRole('textbox', { name: 'Estrutura anatômica' }), 'Canal mandibular')
  await usuario.type(screen.getByRole('textbox', { name: 'Descrição' }), 'Bem visível')
  await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  const envio = servidor.alteracoes().find((p) => p.caminho === '/momentos')!
  expect(envio.corpo).toMatchObject({ serie_uid: '1.2.3', plano: 'axial', corte: '63', total_cortes: '128', posicao_mm: '[1,2,3]', estrutura: 'Canal mandibular', descricao: 'Bem visível' })
  expect(String((envio.corpo as Record<string, string>).imagem)).toMatch(/^arquivo:momento\.png/)
  expect(await screen.findByText('Canal mandibular')).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Apagar este momento' }))
  await waitFor(() => expect(screen.queryByText('Canal mandibular')).toBeNull())
})

it('sem captura avisa; erro do servidor aparece; cancelar descarta', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [] } },
    'POST /momentos': { status: 409, corpo: { detail: 'Limite de 200 melhores momentos.' } },
  })
  const capturar = vi.fn()
  capturar.mockReturnValueOnce(null).mockReturnValue({ plano: 'tresD', png: PNG })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={capturar} />)
  await usuario.click(screen.getByRole('button', { name: /Registrar este momento/ }))
  expect(screen.getByRole('alert').textContent).toMatch(/Não foi possível capturar/)
  await usuario.click(screen.getByRole('button', { name: /Registrar este momento/ }))
  await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Limite de 200/)
  await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByRole('group', { name: 'Novo melhor momento' })).toBeNull()
})
