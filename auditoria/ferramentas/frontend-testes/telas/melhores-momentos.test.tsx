// @vitest-environment jsdom
//
// MELHORES MOMENTOS NA ESTACAO (05/12/2026, Documento Mestre 6.1):
// registrar o quadro (plano, corte, posicao, textos), listar e apagar.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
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
  const capturar = vi.fn(() => ({ plano: 'axial', png: PNG, corte: 63, total: 128, posicao: [1, 2, 3], pixelMm: 0.25 }))
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={capturar} />)
  await usuario.click(screen.getByRole('button', { name: /Registrar este momento/ }))
  expect(screen.getByRole('group', { name: 'Novo melhor momento' }).textContent).toMatch(/corte 64 de 128/)
  await usuario.type(screen.getByRole('textbox', { name: 'Estrutura anatômica' }), 'Canal mandibular')
  await usuario.type(screen.getByRole('textbox', { name: 'Descrição' }), 'Bem visível')
  await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  const envio = servidor.alteracoes().find((p) => p.caminho === '/momentos')!
  expect(envio.corpo).toMatchObject({ serie_uid: '1.2.3', plano: 'axial', corte: '63', total_cortes: '128', posicao_mm: '[1,2,3]', pixel_mm: '0.25', estrutura: 'Canal mandibular', descricao: 'Bem visível' })
  expect(String((envio.corpo as Record<string, string>).imagem)).toMatch(/^arquivo:momento\.png/)
  expect(await screen.findByText('Canal mandibular')).toBeTruthy()
  // 07/12/2026 (reconferencia de 06/12, achado N-9): apagar um momento salvo
  // pede confirmacao - antes apagava no primeiro clique, e nao tem volta.
  const apagados = () => servidor.alteracoes().filter((p) => p.metodo === 'DELETE').map((p) => p.caminho)
  await usuario.click(screen.getByRole('button', { name: 'Apagar este momento' }))
  const pergunta = await screen.findByRole('alertdialog', { name: 'Apagar este momento?' })
  expect(pergunta.textContent).toContain('Canal mandibular') // diz qual momento
  expect(apagados()).toEqual([]) // ainda nao apagou
  await usuario.click(within(pergunta).getByText('Cancelar', { selector: 'button[data-acao="cancelar"]' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(apagados()).toEqual([])
  expect(screen.getByText('Canal mandibular')).toBeTruthy() // continua na lista

  await usuario.click(screen.getByRole('button', { name: 'Apagar este momento' }))
  await usuario.click(within(await screen.findByRole('alertdialog')).getByText('Apagar', { selector: 'button[data-acao="confirmar"]' }))
  await waitFor(() => expect(screen.queryByText('Canal mandibular')).toBeNull())
  expect(apagados()).toEqual(['/momentos/5'])
})

it('momento sem estrutura escrita: a pergunta usa o nome do plano; Esc nao apaga', async () => {
  const usuario = userEvent.setup()
  const servidor = servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [{ ...ITEM, estrutura: '', descricao: '' }] } },
    'GET /momentos/5/imagem': { corpo: {} },
    'DELETE /momentos/5': { corpo: {} },
  })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={vi.fn()} />)
  await usuario.click(await screen.findByRole('button', { name: 'Apagar este momento' }))
  const pergunta = await screen.findByRole('alertdialog', { name: 'Apagar este momento?' })
  expect(pergunta.textContent).toContain('Axial')
  await usuario.keyboard('{Escape}')
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(servidor.alteracoes().filter((p) => p.metodo === 'DELETE')).toHaveLength(0)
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

it('salva os angulos escolhidos na Pasta do exame (Fase 3)', async () => {
  const usuario = userEvent.setup()
  const aoSalvar = vi.fn()
  const servidor = servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [ITEM] } },
    'GET /momentos/5/imagem': { corpo: {} },
    'POST /pasta/angulos-3d': { status: 201, corpo: { id: 9, total_imagens: 1 } },
  })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={vi.fn()} aoSalvarNaPasta={aoSalvar} />)
  await usuario.click(await screen.findByRole('button', { name: 'Salvar na Pasta do exame' }))
  await screen.findByRole('status')
  const envio = servidor.alteracoes().find((p) => p.caminho === '/pasta/angulos-3d')!
  expect(envio.corpo).toMatchObject({ serie_uid: '1.2.3', momento_ids: [5] })
  expect(aoSalvar).toHaveBeenCalled()
})

it('erro ao salvar na Pasta do exame aparece', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [ITEM] } },
    'GET /momentos/5/imagem': { corpo: {} },
    'POST /pasta/angulos-3d': { status: 409, corpo: { detail: 'Limite de 300 itens na pasta.' } },
  })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={vi.fn()} />)
  await usuario.click(await screen.findByRole('button', { name: 'Salvar na Pasta do exame' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Limite de 300/)
})

it('salvar na pasta: sem callback e sem total no corpo usa a contagem local', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [ITEM] } },
    'GET /momentos/5/imagem': { corpo: {} },
    'POST /pasta/angulos-3d': { status: 201, corpo: { id: 9 } }, // sem total_imagens
  })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={vi.fn()} />) // sem aoSalvarNaPasta
  await usuario.click(await screen.findByRole('button', { name: 'Salvar na Pasta do exame' }))
  expect((await screen.findByRole('status')).textContent).toMatch(/1 ângulo salvo/)
})

it('salvar na pasta: erro sem detalhe de texto usa a mensagem padrao', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /momentos?serie=1.2.3': { corpo: { itens: [ITEM] } },
    'GET /momentos/5/imagem': { corpo: {} },
    'POST /pasta/angulos-3d': { status: 500, corpo: {} }, // detail ausente
  })
  montarTela(<MelhoresMomentos serie="1.2.3" pronto capturar={vi.fn()} />)
  await usuario.click(await screen.findByRole('button', { name: 'Salvar na Pasta do exame' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível salvar na Pasta do exame/)
})
