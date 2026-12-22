// @vitest-environment jsdom
//
// MODO EXERCICIO da Aula guiada (Estacao) - Fase A (08/12/2026):
// 1) o aluno tem N tentativas por questao (o professor define);
// 2) durante a atividade a marcacao certa NAO aparece (so "ainda nao" + restam);
// 3) ao esgotar, a questao trava sem revelar;
// 4) no FIM (Finalizar) busca o gabarito e so entao mostra a marcacao e o X de N.
// Dados inventados. Nada da resposta do aluno e guardado.
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AulaGuiada, { type EstadoTela } from '../../../../frontend/src/components/estacao/AulaGuiada'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const ESTADO: EstadoTela = { layout: 'quatro', quadro: 'axial', janela: 'osso', espessura_mm: 1, modo: 'media' }
const COMUM = { ...ESTADO, texto: '', centro: [0, 0, 0] }
const CENA = { ...COMUM, tipo: 'cena', titulo: 'Cena 1' }
const PERGUNTA = { ...COMUM, tipo: 'pergunta', pergunta: true, titulo: 'Ache a lesão', tentativas: 2 }
const ROTEIRO = { id: 7, titulo: 'Aula T', serie_uid: 'S1', e_dono: false, passos: [CENA, PERGUNTA], grupos: [] }
const GABARITO = { perguntas: [{ numero: 2, resposta: 'Forame mentual', alvo: [12, 22, 30], raio_mm: 4 }] }

function montar(rotas: Record<string, Rota>, extra: Record<string, unknown> = {}) {
  let aoPonto: ((m: number[]) => void) | null = null
  const irPara = vi.fn()
  const capturarClique = vi.fn((cb: ((m: number[]) => void) | null) => { aoPonto = cb })
  const servidor = servidorFalso(rotas)
  montarTela(
    <AulaGuiada
      serie="S1"
      centroAtual={() => [0, 0, 0]}
      estadoAtual={() => ESTADO}
      aplicarPasso={vi.fn()}
      irPara={irPara}
      capturarClique={capturarClique}
      {...extra}
    />,
  )
  return { servidor, irPara, clicar: async (p: number[]) => { await act(async () => { aoPonto?.(p) }) } }
}

afterEach(cleanup)

describe('modo exercício: tentativas e revelar só no fim', () => {
  it('erra até esgotar sem revelar; no fim mostra o resultado e a marcação', async () => {
    const usuario = userEvent.setup()
    const { servidor, irPara, clicar } = montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO] } },
      'GET /grupos': { status: 403 }, // aluno nao cria aulas
      'GET /aulas/7': { corpo: ROTEIRO },
      'GET /aulas/7/gabarito': { corpo: GABARITO },
      'POST /aulas/7/passos/2/responder': { corpo: { acerto: false } },
    })
    // abre a aula compartilhada e vai ate a pergunta
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    await usuario.click(await screen.findByRole('button', { name: /Próximo/ }))
    expect(await screen.findByText('Ache a lesão')).toBeTruthy()

    // 1a tentativa errada: avisa quantas restam, SEM revelar a estrutura
    await clicar([99, 99, 99])
    expect(await screen.findByText(/Ainda não\. Resta 1 tentativa/)).toBeTruthy()
    expect(screen.queryByText('Forame mentual')).toBeNull()

    // 2a tentativa errada: esgota e trava, ainda sem revelar
    await clicar([99, 99, 99])
    expect(await screen.findByText(/Sem mais tentativas/)).toBeTruthy()
    expect(screen.queryByText('Forame mentual')).toBeNull()
    // o gabarito ainda NAO foi pedido
    expect(servidor.pedidos.some((p) => p.caminho.includes('/gabarito'))).toBe(false)

    // finaliza: so agora o gabarito e a marcacao aparecem
    await usuario.click(screen.getByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByText('Você acertou 0 de 1.')).toBeTruthy()
    expect(screen.getByText('Forame mentual')).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho.includes('/gabarito'))).toBe(true)

    // "ver a marcacao" leva o visualizador ao ponto certo
    await usuario.click(screen.getByRole('button', { name: /Ver a marcação/ }))
    expect(irPara).toHaveBeenCalledWith([12, 22, 30])
  })

  it('acertar de primeira mostra "Acertou!" e conta 1 de 1 no fim', async () => {
    const usuario = userEvent.setup()
    const { clicar } = montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO] } },
      'GET /grupos': { status: 403 },
      'GET /aulas/7': { corpo: ROTEIRO },
      'GET /aulas/7/gabarito': { corpo: GABARITO },
      'POST /aulas/7/passos/2/responder': { corpo: { acerto: true } },
    })
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    await usuario.click(await screen.findByRole('button', { name: /Próximo/ }))
    await clicar([12, 22, 30])
    expect(await screen.findByText('Acertou!')).toBeTruthy()
    expect(screen.queryByText('Forame mentual')).toBeNull() // so no fim
    await usuario.click(screen.getByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByText('Você acertou 1 de 1.')).toBeTruthy()
  })
})

// N2-11 (22/12/2026): Esc fecha a apresentação (antes só o X, que podia ficar
// coberto pela ficha de dentes).
describe('fechar a apresentação (N2-11)', () => {
  it('Esc fecha a apresentação da aula', async () => {
    const usuario = userEvent.setup()
    montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO] } },
      'GET /grupos': { status: 403 },
      'GET /aulas/7': { corpo: ROTEIRO },
    })
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    expect(await screen.findByRole('dialog', { name: 'Apresentação: Aula T' })).toBeTruthy()
    await usuario.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Apresentação: Aula T' })).toBeNull())
  })

  it('o Esc que fecha a aula não chega ao atalho da Estação (que trocaria a ferramenta)', async () => {
    const usuario = userEvent.setup()
    // a Estação escuta o teclado na mesma janela, e começou a escutar antes da aula
    const atalhoDaEstacao = vi.fn()
    window.addEventListener('keydown', atalhoDaEstacao)
    try {
      montar({
        'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO] } },
        'GET /grupos': { status: 403 },
        'GET /aulas/7': { corpo: ROTEIRO },
      })
      await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
      await screen.findByRole('dialog', { name: 'Apresentação: Aula T' })
      await usuario.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Apresentação: Aula T' })).toBeNull())
      expect(atalhoDaEstacao).not.toHaveBeenCalled()
      // com a aula fechada, o Esc volta a ser da Estação
      await usuario.keyboard('{Escape}')
      expect(atalhoDaEstacao).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('keydown', atalhoDaEstacao)
    }
  })

  it('com a pergunta de apagar por cima, o Esc fecha a pergunta e a aula continua', async () => {
    const usuario = userEvent.setup()
    const minha = { ...ROTEIRO, e_dono: true }
    montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [minha], compartilhadas: [] } },
      'GET /grupos': { corpo: [] },
      'GET /aulas/7': { corpo: minha },
    })
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    await screen.findByRole('dialog', { name: 'Apresentação: Aula T' })
    await usuario.click(screen.getByRole('button', { name: 'Apagar Aula T' }))
    await screen.findByRole('alertdialog')
    await usuario.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Apresentação: Aula T' })).toBeTruthy()
  })

  it('Esc dentro de um campo de texto é do campo: a aula continua aberta', async () => {
    const usuario = userEvent.setup()
    montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO] } },
      'GET /grupos': { status: 403 },
      'GET /aulas/7': { corpo: ROTEIRO },
    })
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    await screen.findByRole('dialog', { name: 'Apresentação: Aula T' })
    const campo = document.body.appendChild(document.createElement('input'))
    try {
      campo.focus()
      await usuario.keyboard('{Escape}')
      expect(screen.getByRole('dialog', { name: 'Apresentação: Aula T' })).toBeTruthy()
    } finally {
      campo.remove()
    }
  })
})

describe('montador: campo de tentativas na pergunta', () => {
  it('o professor vê o campo "Tentativas" ao acrescentar uma pergunta', async () => {
    const usuario = userEvent.setup()
    montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [] } },
      'GET /grupos': { corpo: [{ id: 1, nome: 'Turma' }] }, // perfil que cria aulas
    })
    await usuario.click(await screen.findByRole('button', { name: /Nova aula/ }))
    await usuario.click(screen.getByRole('button', { name: '+ Pergunta' }))
    expect(screen.getByText('Tentativas')).toBeTruthy()
  })

  it('marcação da lesão: método, forma e "Marcar na imagem" (Fase B)', async () => {
    const usuario = userEvent.setup()
    let aoMarcar: ((g: unknown) => void) | null = null
    const marcarLesao = vi.fn((_forma: string, cb: (g: unknown) => void) => { aoMarcar = cb })
    montar(
      { 'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [] } }, 'GET /grupos': { corpo: [{ id: 1, nome: 'Turma' }] } },
      { marcarLesao, mostrarMarcacao: vi.fn(), centroAtual: () => [1, 2, 3] },
    )
    await usuario.click(await screen.findByRole('button', { name: /Nova aula/ }))
    await usuario.click(screen.getByRole('button', { name: '+ Pergunta' }))
    // método e forma no padrão da Estação; ainda sem marca
    expect(screen.getByRole('button', { name: 'Centro' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Círculo' })).toBeTruthy()
    expect(screen.getByText(/Sem marca/)).toBeTruthy()
    // início-fim mostra os botões de corte
    await usuario.click(screen.getByRole('button', { name: 'Início–fim' }))
    expect(screen.getByRole('button', { name: /Primeiro corte/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Último corte/ })).toBeTruthy()
    // escolhe seta e marca na imagem
    await usuario.click(screen.getByRole('button', { name: 'Seta' }))
    await usuario.click(screen.getByRole('button', { name: /Marcar na imagem/ }))
    expect(marcarLesao).toHaveBeenCalled()
    expect(marcarLesao.mock.calls[0][0]).toBe('seta')
    // a Estação devolve a geometria -> fica "Lesão marcada."
    act(() => aoMarcar!({ alvo: [0, 0, 10], raio_mm: 5, raio_b_mm: 5, seta_cauda: [5, 0, 10], normal: [0, 0, 1], cima: [0, 1, 0], plano_lesao: 'axial' }))
    expect(await screen.findByText('Lesão marcada.')).toBeTruthy()
  })

  it('método Caixa 3D: retângulo + primeiro/último corte fecham os seis limites e salvam', async () => {
    const usuario = userEvent.setup()
    let aoMarcar: ((g: unknown) => void) | null = null
    const marcarLesao = vi.fn((_forma: string, cb: (g: unknown) => void) => { aoMarcar = cb })
    const { servidor } = montar(
      {
        'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [] } },
        'GET /grupos': { corpo: [{ id: 1, nome: 'Turma' }] },
        'POST /aulas': { corpo: { id: 10 } },
      },
      { marcarLesao, mostrarMarcacao: vi.fn(), centroAtual: () => [1, 2, 3] },
    )
    await usuario.click(await screen.findByRole('button', { name: /Nova aula/ }))
    await usuario.type(screen.getByLabelText('Título da aula'), 'Aula caixa')
    await usuario.click(screen.getByRole('button', { name: '+ Pergunta' }))
    await usuario.type(screen.getByLabelText(/Estrutura \(resposta\)/), 'Cisto')

    // método Caixa 3D: a forma vira retângulo e aparecem a dica e os cortes "da caixa"
    await usuario.click(screen.getByRole('button', { name: /Caixa 3D/ }))
    expect(screen.getByText(/fecha a caixa/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /1º corte da caixa/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Último corte da caixa/ })).toBeTruthy()

    // marca o retângulo na imagem (a Estação devolve a geometria)
    await usuario.click(screen.getByRole('button', { name: /Marcar na imagem/ }))
    expect(marcarLesao.mock.calls[0][0]).toBe('retangulo')
    act(() => aoMarcar!({ alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3, seta_cauda: null, normal: [0, 0, 1], cima: [0, 1, 0], plano_lesao: 'axial' }))
    // primeiro e último corte da caixa
    await usuario.click(screen.getByRole('button', { name: /1º corte da caixa/ }))
    await usuario.click(screen.getByRole('button', { name: /Último corte da caixa/ }))

    // estrutura por dente (Atlas): escolhe o dente 11
    await usuario.selectOptions(screen.getByLabelText(/Estrutura \(dente, Atlas\)/), '11')

    // salva: o passo vai como caixa 3D com os seis limites calculados + a estrutura
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(servidor.pedidos.some((p) => p.metodo === 'POST' && p.caminho === '/aulas')).toBe(true))
    const post = servidor.pedidos.find((p) => p.metodo === 'POST' && p.caminho === '/aulas')!
    const passo = (post.corpo as { passos: Array<Record<string, unknown>> }).passos[0]
    expect(passo.metodo).toBe('caixa')
    expect(passo.forma).toBe('retangulo')
    expect(Array.isArray(passo.caixa_min)).toBe(true)
    expect(Array.isArray(passo.caixa_max)).toBe(true)
    expect(passo.estrutura).toBe('11')
  })
})

describe('resposta do aluno: descritor + ficha do Atlas no fim', () => {
  const ROTEIRO_FICHA = {
    id: 8, titulo: 'Aula T', serie_uid: 'S1', e_dono: false,
    passos: [CENA, { ...PERGUNTA, estrutura: '11', descritor: 'Cisto' }], grupos: [],
  }
  const GABARITO_FICHA = { perguntas: [{ numero: 2, resposta: 'Forame mentual', alvo: [12, 22, 30], raio_mm: 4, descritor: 'Cisto', estrutura: '11' }] }

  it('ao finalizar, o "?" abre o descritor e a anatomia do dente (Atlas)', async () => {
    const usuario = userEvent.setup()
    const { clicar } = montar({
      'GET /aulas?serie=S1': { corpo: { minhas: [], compartilhadas: [ROTEIRO_FICHA] } },
      'GET /grupos': { status: 403 },
      'GET /aulas/8': { corpo: ROTEIRO_FICHA },
      'GET /aulas/8/gabarito': { corpo: GABARITO_FICHA },
      'POST /aulas/8/passos/2/responder': { corpo: { acerto: true } },
      'GET /anatomia/dentes/11': { corpo: { descricao: 'Texto anatômico de teste do Atlas.', tem_imagem: false } },
    })
    await usuario.click(await screen.findByRole('button', { name: 'Apresentar Aula T' }))
    await usuario.click(await screen.findByRole('button', { name: /Próximo/ }))
    await clicar([12, 22, 30])
    await usuario.click(screen.getByRole('button', { name: 'Finalizar' }))
    // o "?" do descritor aparece no resultado; clicar traz a ficha do Atlas
    await usuario.click(await screen.findByRole('button', { name: 'O que é Cisto?' }))
    expect(await screen.findByText(/Texto anatômico de teste do Atlas/, {}, { timeout: 3000 })).toBeTruthy()
  })
})
