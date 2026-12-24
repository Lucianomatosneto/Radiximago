// @vitest-environment jsdom
//
// PASTA PESSOAL NA ESTACAO (01/12/2026): frontend/src/components/estacao/PastaPessoal.tsx
// Aquisicao em rotacao do 3D (quantas fotos para cada lado, passo em graus),
// lista "Pasta do exame" (espaco usado, ver, abrir, ZIP, apagar) e o
// passador de imagens. O giro do 3D (WebGL) e trocado por uma funcao falsa.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PastaPessoal, { dataCurta, tamanhoLegivel, type ItemPasta } from '../../../../frontend/src/components/estacao/PastaPessoal'
import { montarTela, servidorFalso } from './apoio/montar'

// a montagem do PNG usa canvas (testada à parte em vitest/estacao-filme.test.ts);
// aqui trocamos por uma função falsa para focar no fluxo de salvar.
vi.mock('../../../../frontend/src/lib/estacao/filme', () => ({
  comporFilmePng: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}))

const ROT: ItemPasta = {
  id: 7, tipo: 'rotacao3d', nome: 'Giro do 36', estudo_uid: '9.9.1', serie_uid: '9.9.1.1', numero_serie: 9901,
  total_imagens: 3, bytes: 3 * 1024 * 1024, criado_em: '2026-12-01T10:00:00Z', expira_em: '2027-12-01T10:00:00Z',
  parametros: { rotulos: ['Esquerda 10°', 'Frente', 'Direita 10°'], passo_graus: 10 },
}
const REF: ItemPasta = {
  id: 8, tipo: 'reformatacao', nome: '', estudo_uid: '9.9.1', serie_uid: '9.9.1.2', numero_serie: 9902,
  total_imagens: 21, bytes: 10 * 1024 * 1024, criado_em: null, parametros: { intervalo_mm: 1 },
}
const POUCOS: ItemPasta = { ...REF, id: 9, nome: 'Curta', serie_uid: '9.9.1.3', total_imagens: 3 }
const LIMITE = 1024 ** 3

function lista(itens: ItemPasta[], usados = 13 * 1024 * 1024) {
  return { corpo: { itens, bytes_usados: usados, limite_bytes: LIMITE, itens_usados: itens.length, limite_itens: 300, dias_guarda: 365 } }
}

let urls = 0
beforeEach(() => {
  urls = 0
  URL.createObjectURL = vi.fn(() => `blob:teste-${++urls}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function abrir(props: Partial<Parameters<typeof PastaPessoal>[0]> = {}) {
  const capturar = vi.fn(async (tomadas: unknown[], aoProgresso: (n: number) => void) => {
    tomadas.forEach((_, i) => aoProgresso(i + 1))
    return tomadas.map(() => new Blob(['png'], { type: 'image/png' }))
  })
  const abrirSerie = vi.fn()
  montarTela(
    <PastaPessoal estudo="1.2.3" serie="1.2.3.1" pronto capturar={capturar} versao={0} onAbrirSerie={abrirSerie} {...props} />,
  )
  return { capturar, abrirSerie }
}

async function confirmar(nome: string) {
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }))
}

it('tamanho legivel', () => {
  expect(tamanhoLegivel(512)).toBe('512 B')
  expect(tamanhoLegivel(1536)).toBe('1,5 KB')
  expect(tamanhoLegivel(250 * 1024 * 1024)).toBe('250 MB')
  expect(tamanhoLegivel(LIMITE, 'en')).toBe('1 GB')
  expect(tamanhoLegivel(1.25 * 1024 ** 3, 'en')).toBe('1.3 GB')
  expect(tamanhoLegivel(-5)).toBe('0 B')
})

it('aquisicao em rotacao: quantidades, resumo, confirmacao, fotos e envio', async () => {
  let itens: ItemPasta[] = []
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': () => lista(itens),
    'POST /pasta/rotacao': () => {
      itens = [ROT]
      return { status: 201, corpo: { ...ROT, total_imagens: 5 } }
    },
  })
  const { capturar } = abrir()
  expect(await screen.findByText(/Nada salvo ainda/)).toBeTruthy()
  expect(screen.getByText('13 MB de 1 GB usados')).toBeTruthy()
  // padrao: 3 para cada lado, a cada 10 graus
  expect(screen.getByText('7 imagens (com a da frente) · a cada 10° · até 30° à esquerda e 30° à direita')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Para a esquerda'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Para a direita'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Para cima'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Para baixo'), { target: { value: '99' } }) // vira 18
  fireEvent.change(screen.getByLabelText('Passo (graus)'), { target: { value: '15' } })
  fireEvent.change(screen.getByLabelText('Nome (opcional)'), { target: { value: ' Giro ' } })
  expect(screen.getByText(/22 imagens .* a cada 15° · até 15° à esquerda e 15° à direita/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Para baixo'), { target: { value: '1' } })

  // cancelar: nada acontece
  const botao = screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' })
  fireEvent.click(botao)
  const pergunta = await screen.findByRole('alertdialog', { name: 'Gerar a aquisição em rotação?' })
  expect(pergunta.textContent).toMatch(/tirar 5 fotos, a cada 15°/)
  // 07/12/2026 (reconferencia, achado N-1): a pergunta nao fica presa no painel
  // com rolagem - vai para o fim da pagina, com o tema escuro da Estacao
  expect(pergunta.parentElement).toBe(document.body)
  expect(pergunta.classList.contains('tela-estacao')).toBe(true)
  fireEvent.click(within(pergunta).getAllByRole('button', { name: 'Cancelar' }).at(-1)!)
  expect(capturar).not.toHaveBeenCalled()

  fireEvent.click(botao)
  await confirmar('Gerar')
  expect(await screen.findByText('Salvo na sua pasta: 5 imagens.')).toBeTruthy()
  expect(capturar.mock.calls[0][0]).toEqual([
    { direcao: 'esquerda', graus: 15 }, { direcao: 'frente', graus: 0 }, { direcao: 'direita', graus: 15 },
    { direcao: 'cima', graus: 15 }, { direcao: 'baixo', graus: 15 },
  ])
  const post = s.pedidos.find((p) => p.metodo === 'POST')!
  const corpo = post.corpo as Record<string, string>
  expect(JSON.parse(corpo.dados)).toEqual({
    serie_uid: '1.2.3.1', nome: 'Giro', passo_graus: 15, esquerda: 1, direita: 1, cima: 1, baixo: 1,
    rotulos: ['Esquerda 15°', 'Frente', 'Direita 15°', 'Cima 15°', 'Baixo 15°'],
  })
  expect(corpo.imagens).toBe('arquivo:rotacao-005.png:image/png') // o ultimo arquivo do formulario
  // a lista recarregou com o item novo
  expect(await screen.findByText('Rotação 3D · Giro do 36 · 3 imagens')).toBeTruthy()
})

it('aquisicao: erro do servidor, erro na captura e botao desligado sem volume', async () => {
  let resposta: unknown = { status: 409, corpo: { detail: 'Sua pasta está cheia.' } }
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([]), 'POST /pasta/rotacao': () => resposta as never })
  const { capturar } = abrir()
  await screen.findByText(/Nada salvo ainda/)
  const botao = screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' })
  fireEvent.click(botao)
  await confirmar('Gerar')
  expect((await screen.findByText('Sua pasta está cheia.')).getAttribute('role')).toBe('alert')
  resposta = { status: 500, corpo: {} }
  fireEvent.click(botao)
  await confirmar('Gerar')
  expect(await screen.findByText('Não foi possível salvar na pasta. Tente de novo.')).toBeTruthy()
  capturar.mockRejectedValueOnce(new Error('webgl'))
  fireEvent.click(botao)
  await confirmar('Gerar')
  await waitFor(() => expect(capturar).toHaveBeenCalledTimes(3))
  cleanup()
  abrir({ pronto: false })
  expect((screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' }) as HTMLButtonElement).disabled).toBe(true)
  cleanup()
  abrir({ serie: null })
  expect((screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' }) as HTMLButtonElement).disabled).toBe(true)
})

it('mostra o progresso enquanto fotografa e enquanto envia', async () => {
  let soltarEnvio: (v: unknown) => void = () => undefined
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([]) })
  const fetchLista = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
    init?.method === 'POST' ? new Promise((ok) => { soltarEnvio = ok }) : fetchLista(url, init)))
  let avancar: (n: number) => void = () => undefined
  let soltarFotos: (b: Blob[]) => void = () => undefined
  abrir({
    capturar: vi.fn((_t, aoProgresso) => {
      avancar = aoProgresso
      return new Promise<Blob[]>((ok) => { soltarFotos = ok })
    }),
  })
  await screen.findByText(/Nada salvo ainda/)
  fireEvent.click(screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' }))
  await confirmar('Gerar')
  expect(await screen.findByRole('button', { name: 'Fotografando 0/7…' })).toBeTruthy()
  act(() => avancar(3))
  expect(screen.getByRole('button', { name: 'Fotografando 3/7…' })).toBeTruthy()
  await act(async () => soltarFotos([]))
  expect(await screen.findByRole('button', { name: 'Salvando na pasta…' })).toBeTruthy()
  await act(async () => soltarEnvio(new Response(JSON.stringify({ total_imagens: 7 }), { status: 201 })))
  expect(await screen.findByText('Salvo na sua pasta: 7 imagens.')).toBeTruthy()
})

it('lista: espaco quase cheio, ver, abrir na Estacao, baixar e apagar', async () => {
  let itens = [ROT, REF, POUCOS]
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': () => lista(itens, 0.95 * LIMITE),
    'GET /pasta/8/zip': { corpo: {} },
    'GET /pasta/7/zip': { status: 500 },
    'GET /pasta/8/prancha?por_folha=12': { corpo: {} },
    'DELETE /pasta/8': () => {
      itens = [ROT, POUCOS]
      return { corpo: { ok: true } }
    },
    'DELETE /pasta/9': { status: 500 },
    'GET /pasta/7/imagem/*': { corpo: {} },
  })
  const { abrirSerie } = abrir()
  await screen.findByText('Pasta do exame (3)')
  expect(screen.getByRole('progressbar', { name: 'Espaço usado na pasta' }).getAttribute('aria-valuenow')).toBe('95')
  // 11/12/2026: itens em subpastas por tipo. Ordem na tela: Reformatacoes (REF, POUCOS) e depois 3D (ROT).
  const linhas = screen.getAllByRole('listitem')
  expect(linhas[0].textContent).toMatch(/Reformatação · sem nome · 21 imagens/)
  // so reformatacao com 10 imagens ou mais abre na Estacao (POUCOS e ROT nao)
  expect(within(linhas[1]).queryByRole('button', { name: 'Abrir na Estação' })).toBeNull()
  expect(within(linhas[2]).queryByRole('button', { name: 'Abrir na Estação' })).toBeNull()
  fireEvent.click(within(linhas[0]).getByRole('button', { name: 'Abrir na Estação' }))
  expect(abrirSerie).toHaveBeenCalledWith('9.9.1', '9.9.1.2')
  // C5 (13/12/2026): item abrível é arrastável e carrega o payload para soltar no centro
  expect(linhas[0].getAttribute('draggable')).toBe('true')
  const payload: Record<string, string> = {}
  fireEvent.dragStart(linhas[0], { dataTransfer: { setData: (t: string, v: string) => { payload[t] = v }, effectAllowed: '' } })
  expect(JSON.parse(payload['application/x-radix-pasta'])).toEqual({ estudo: '9.9.1', serie: '9.9.1.2' })
  // o item que NÃO abre não é arrastável
  expect(linhas[2].getAttribute('draggable')).toBe('false')

  // baixar: ok (REF) e falha (ROT, id 7)
  const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  fireEvent.click(within(linhas[0]).getByRole('button', { name: 'ZIP' }))
  await waitFor(() => expect(clique).toHaveBeenCalled())
  fireEvent.click(within(linhas[2]).getByRole('button', { name: 'ZIP' }))
  expect(await screen.findByText('Não foi possível baixar. Tente de novo.')).toBeTruthy()
  // prancha de cortes em PDF (05/12/2026)
  clique.mockClear()
  fireEvent.click(within(linhas[0]).getByRole('button', { name: 'Prancha PDF' }))
  await waitFor(() => expect(clique).toHaveBeenCalled())
  expect(s.pedidos.some((p) => p.caminho === '/pasta/8/prancha?por_folha=12')).toBe(true)
  clique.mockRestore()

  // apagar: cancelar, confirmar e falha
  fireEvent.click(within(linhas[0]).getByRole('button', { name: 'Apagar Reformatação' }))
  const pergunta = await screen.findByRole('alertdialog', { name: 'Apagar da sua pasta?' })
  expect(pergunta.textContent).toMatch(/"Reformatação" \(21 imagens\) será apagado de vez/)
  fireEvent.click(within(pergunta).getAllByRole('button', { name: 'Cancelar' }).at(-1)!)
  expect(s.alteracoes()).toHaveLength(0)
  fireEvent.click(within(linhas[0]).getByRole('button', { name: 'Apagar Reformatação' }))
  await confirmar('Apagar')
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Curta' }))
  await confirmar('Apagar')
  expect(await screen.findByText('Não foi possível apagar. Tente de novo.')).toBeTruthy()

  // abrir o passador do item de 3D (Giro do 36)
  const liRot = screen.getAllByRole('listitem').find((li) => li.textContent?.includes('Giro do 36'))!
  fireEvent.click(within(liRot).getByRole('button', { name: 'Ver' }))
  expect(await screen.findByRole('dialog', { name: 'Imagens de Giro do 36' })).toBeTruthy()
})

it('apagar o item que esta aberto no passador fecha o passador', async () => {
  servidorFalso({
    'GET /pasta?estudo=1.2.3': lista([ROT]),
    'GET /pasta/7/imagem/*': { corpo: {} },
    'DELETE /pasta/7': { corpo: {} },
  })
  abrir()
  fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Giro do 36' }))
  await confirmar('Apagar')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('lista que nao carrega avisa sem travar a tela; recarrega quando a versao muda', async () => {
  let falhar = true
  const s = servidorFalso({ 'GET /pasta?estudo=1.2.3': () => (falhar ? 'SEM_CONEXAO' : lista([])) })
  function ComVersao() {
    const [v, setV] = useState(0)
    return (
      <>
        <button type="button" onClick={() => setV(v + 1)}>salvou algo</button>
        <PastaPessoal estudo="1.2.3" serie="1.2.3.1" pronto capturar={vi.fn()} versao={v} onAbrirSerie={vi.fn()} />
      </>
    )
  }
  montarTela(<ComVersao />)
  expect(await screen.findByText('Não foi possível carregar a sua pasta.')).toBeTruthy()
  falhar = false
  fireEvent.click(screen.getByRole('button', { name: 'salvou algo' }))
  expect(await screen.findByText(/Nada salvo ainda/)).toBeTruthy()
  expect(screen.queryByText('Não foi possível carregar a sua pasta.')).toBeNull()
  expect(s.pedidos.filter((p) => p.caminho.startsWith('/pasta?'))).toHaveLength(2)
})

it('passador: setas, barra, teclado, tocar e falha de imagem', async () => {
  let falhar = false
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': lista([ROT]),
    'GET /pasta/7/imagem/*': () => (falhar ? { status: 404 } : { corpo: {} }),
  })
  abrir()
  fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
  const caixa = await screen.findByRole('dialog', { name: 'Imagens de Giro do 36' })
  expect(await within(caixa).findByRole('img', { name: /Imagem 1 de 3 Esquerda 10°/ })).toBeTruthy()
  expect(within(caixa).getByText('1/3 · Esquerda 10°')).toBeTruthy()
  fireEvent.click(within(caixa).getByRole('button', { name: 'Próxima imagem' }))
  expect(await within(caixa).findByRole('img', { name: /Imagem 2 de 3 Frente/ })).toBeTruthy()
  fireEvent.keyDown(caixa, { key: 'ArrowRight' })
  fireEvent.keyDown(caixa, { key: 'ArrowRight' }) // nao passa da ultima
  expect(await within(caixa).findByText('3/3 · Direita 10°')).toBeTruthy()
  fireEvent.keyDown(caixa, { key: 'ArrowLeft' })
  expect(await within(caixa).findByText('2/3 · Frente')).toBeTruthy()
  fireEvent.click(within(caixa).getByRole('button', { name: 'Imagem anterior' }))
  fireEvent.click(within(caixa).getByRole('button', { name: 'Imagem anterior' })) // nao passa da primeira
  expect(await within(caixa).findByText('1/3 · Esquerda 10°')).toBeTruthy()
  // voltar a uma imagem ja vista nao pede de novo ao servidor
  const pedidosImagem = () => s.pedidos.filter((p) => p.caminho.startsWith('/pasta/7/imagem/')).length
  expect(pedidosImagem()).toBe(3)
  fireEvent.change(within(caixa).getByRole('slider', { name: 'Qual imagem' }), { target: { value: '3' } })
  expect(await within(caixa).findByText('3/3 · Direita 10°')).toBeTruthy()
  expect(pedidosImagem()).toBe(3)

  // tocar: passa sozinho e volta ao comeco
  vi.useFakeTimers()
  fireEvent.click(within(caixa).getByRole('button', { name: 'Tocar (passar sozinho)' }))
  await act(async () => { vi.advanceTimersByTime(260) })
  expect(within(caixa).getByText('1/3 · Esquerda 10°')).toBeTruthy()
  fireEvent.click(within(caixa).getByRole('button', { name: 'Pausar' }))
  await act(async () => { vi.advanceTimersByTime(1000) })
  expect(within(caixa).getByText('1/3 · Esquerda 10°')).toBeTruthy()
  vi.useRealTimers()

  // fechar pelo Esc e de novo pelo botao; imagem que falha avisa
  fireEvent.keyDown(caixa, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3)
  falhar = true
  fireEvent.click(screen.getByRole('button', { name: 'Ver' }))
  expect(await screen.findByText('Não foi possível mostrar esta imagem.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('item sem nome e sem rotulos: usa o tipo', async () => {
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([{ ...REF, id: 3 }]), 'GET /pasta/3/imagem/*': { corpo: {} } })
  abrir()
  fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
  const caixa = await screen.findByRole('dialog', { name: 'Imagens de Reformatação' })
  expect(await within(caixa).findByText('1/21')).toBeTruthy()
})

it('nome editavel da Pasta do exame (C parte 2, 11/12/2026): carrega e salva', async () => {
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [REF], bytes_usados: 1, limite_bytes: LIMITE, itens_usados: 1, limite_itens: 300, dias_guarda: 365, nome_pasta: 'Nome salvo' } },
    'PUT /pasta/nome': { corpo: { nome_pasta: 'Caso do 36' } },
  })
  abrir()
  const campo = await screen.findByLabelText('Nome desta pasta (opcional)') as HTMLInputElement
  await waitFor(() => expect(campo.value).toBe('Nome salvo')) // carrega o valor do servidor (espera o efeito)
  fireEvent.change(campo, { target: { value: 'Caso do 36' } })
  fireEvent.blur(campo)
  await waitFor(() => expect(s.pedidos.some((p) => p.metodo === 'PUT' && p.caminho === '/pasta/nome')).toBe(true))
  expect(s.pedidos.find((p) => p.caminho === '/pasta/nome')!.corpo).toEqual({ estudo: '1.2.3', nome: 'Caso do 36' })
})


it('montador de filme (Grupo E, 13/12/2026): escolhe imagens + layout e baixa o PDF', async () => {
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': lista([REF, POUCOS]),
    'GET /pasta/filme?item=8&colunas=1&linhas=2': { corpo: {} },
    'GET /pasta/8/imagem/*': { corpo: {} },
  })
  const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  abrir()
  // abre o montador
  fireEvent.click(await screen.findByRole('button', { name: 'Montar filme (impressão)' }))
  const caixa = await screen.findByRole('dialog', { name: 'Montar filme de impressão' })
  // sem nenhuma imagem escolhida o botao fica desligado
  const gerar = within(caixa).getByRole('button', { name: /Gerar filme/ })
  expect(gerar.hasAttribute('disabled')).toBe(true)
  // escolhe a primeira reformatacao (id 8) e o layout 1x2
  fireEvent.click(within(caixa).getByRole('checkbox', { name: /Reformatação · sem nome · 21 imagens/ }))
  fireEvent.click(within(caixa).getByRole('button', { name: '1×2' }))
  // Fase 2b: pre-visualiza — 2 quadros (1x2) com as 2 primeiras imagens do item
  fireEvent.click(within(caixa).getByRole('button', { name: 'Pré-visualizar (2 quadros)' }))
  await waitFor(() => expect(within(caixa).getAllByRole('img')).toHaveLength(2))
  expect(s.pedidos.some((p) => p.caminho === '/pasta/8/imagem/1')).toBe(true)
  // trocar o layout limpa a previa (ela nao vale mais) e volta pra 1x2
  fireEvent.click(within(caixa).getByRole('button', { name: '2×2' }))
  expect(within(caixa).queryAllByRole('img')).toHaveLength(0)
  fireEvent.click(within(caixa).getByRole('button', { name: '1×2' }))
  expect(within(caixa).getByRole('button', { name: 'Gerar filme (1)' }).hasAttribute('disabled')).toBe(false)
  fireEvent.click(within(caixa).getByRole('button', { name: 'Gerar filme (1)' }))
  await waitFor(() => expect(clique).toHaveBeenCalled())
  expect(s.pedidos.some((p) => p.caminho === '/pasta/filme?item=8&colunas=1&linhas=2')).toBe(true)
  clique.mockRestore()
})

it('RDX-122: o filme fecha com Esc, com o foco em qualquer lugar; com outra janela por cima, não', async () => {
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([REF, POUCOS]) })
  abrir()
  const montar = await screen.findByRole('button', { name: 'Montar filme (impressão)' })
  fireEvent.click(montar)
  const nome = { name: 'Montar filme de impressão' }
  await screen.findByRole('dialog', nome)
  const outra = document.body.appendChild(document.createElement('div'))
  outra.setAttribute('role', 'dialog')
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(screen.getByRole('dialog', nome)).toBeTruthy()
  outra.remove()
  montar.focus() // o foco ficou atras da janela
  fireEvent.keyDown(montar, { key: 'Escape' })
  expect(screen.queryByRole('dialog', nome)).toBeNull()
})

it('montador de filme (Fase 3): salva como imagem em Minhas imagens', async () => {
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': lista([REF, POUCOS]),
    'GET /pasta/8/imagem/*': { corpo: {} },
    'POST /pasta/filme/salvar': { status: 201, corpo: { ...REF, id: 50, tipo: 'filme', nome: 'Meu filme', total_imagens: 1 } },
  })
  abrir()
  fireEvent.click(await screen.findByRole('button', { name: 'Montar filme (impressão)' }))
  const caixa = await screen.findByRole('dialog', { name: 'Montar filme de impressão' })
  fireEvent.click(within(caixa).getByRole('checkbox', { name: /Reformatação · sem nome · 21 imagens/ }))
  fireEvent.click(within(caixa).getByRole('button', { name: '1×2' }))
  // sem pré-visualizar não dá pra salvar
  expect(within(caixa).getByRole('button', { name: 'Salvar em Minhas imagens' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(within(caixa).getByRole('button', { name: 'Pré-visualizar (2 quadros)' }))
  await waitFor(() => expect(within(caixa).getAllByRole('img')).toHaveLength(2))
  fireEvent.click(within(caixa).getByRole('button', { name: 'Salvar em Minhas imagens' }))
  // avisa que salvou (fora da caixa, que fecha) e envia o POST com os dados certos
  expect(await screen.findByText('Filme salvo em Minhas imagens.')).toBeTruthy()
  const envio = s.pedidos.find((p) => p.caminho === '/pasta/filme/salvar')!
  expect(envio.metodo).toBe('POST')
  expect(JSON.parse((envio.corpo as Record<string, string>).dados)).toMatchObject({
    serie_uid: '1.2.3.1', colunas: 1, linhas: 2, itens: [8],
  })
})

it('montador de filme: erro do servidor mantem a caixa aberta e avisa', async () => {
  servidorFalso({
    'GET /pasta?estudo=1.2.3': lista([REF]),
    'GET /pasta/filme?item=8&colunas=2&linhas=2': { status: 502 },
    'GET /pasta/8/imagem/*': { status: 500 },
  })
  abrir()
  fireEvent.click(await screen.findByRole('button', { name: 'Montar filme (impressão)' }))
  const caixa = await screen.findByRole('dialog', { name: 'Montar filme de impressão' })
  fireEvent.click(within(caixa).getByRole('checkbox', { name: /Reformatação/ }))
  // prévia sem conseguir nenhuma imagem avisa e nao mostra grade
  fireEvent.click(within(caixa).getByRole('button', { name: /Pré-visualizar/ }))
  expect(await within(caixa).findByText('Não foi possível montar a prévia.')).toBeTruthy()
  expect(within(caixa).queryAllByRole('img')).toHaveLength(0)
  // gerar com o servidor fora avisa e mantem a caixa
  fireEvent.click(within(caixa).getByRole('button', { name: 'Gerar filme (1)' }))
  expect(await within(caixa).findByText('Não foi possível gerar o filme.')).toBeTruthy()
  // fechar
  fireEvent.click(within(caixa).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Montar filme de impressão' })).toBeNull())
})

it('C5 (13/12/2026): recorte de tomografia (≥10) também é arrastável; item só-imagem não', async () => {
  const RECORTE: ItemPasta = { ...REF, id: 11, tipo: 'recorte', nome: 'Recorte A', serie_uid: '9.9.1.5', total_imagens: 21 }
  const PANO: ItemPasta = { ...REF, id: 12, tipo: 'panoramica', nome: 'Pano A', serie_uid: '9.9.1.6', total_imagens: 21 }
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([RECORTE, PANO]) })
  abrir()
  await screen.findByText('Pasta do exame (2)')
  const linhas = screen.getAllByRole('listitem')
  const recorteLi = linhas.find((l) => /Recorte A/.test(l.textContent || ''))!
  const panoLi = linhas.find((l) => /Pano A/.test(l.textContent || ''))!
  expect(recorteLi.getAttribute('draggable')).toBe('true')
  const payload: Record<string, string> = {}
  fireEvent.dragStart(recorteLi, { dataTransfer: { setData: (t: string, v: string) => { payload[t] = v }, effectAllowed: '' } })
  expect(JSON.parse(payload['application/x-radix-pasta'])).toEqual({ estudo: '9.9.1', serie: '9.9.1.5' })
  expect(panoLi.getAttribute('draggable')).toBe('false') // só imagem: abre pelo "Ver", não no centro
})

it('prazo de guarda (LGPD, 04/12/2026): a lista diz quanto tempo fica e quando cada item sai', async () => {
  servidorFalso({ 'GET /pasta?estudo=1.2.3': lista([ROT, REF]) })
  abrir()
  expect(await screen.findByText(/Cada item fica 1 ano e depois é apagado sozinho/)).toBeTruthy()
  // 11/12/2026: itens agrupados por subpasta, entao a verificacao e por conteudo
  // (independente da ordem): so o item COM data mostra "Sai da pasta".
  expect(screen.getByText('Sai da pasta em 01/12/2027')).toBeTruthy()
  expect(screen.getAllByText(/Sai da pasta/)).toHaveLength(1)
  expect(dataCurta('2027-12-01T10:00:00Z', 'en')).toBe('01/12/2027')
  expect(dataCurta('nao e data')).toBeNull()
  expect(dataCurta(null)).toBeNull()
})
