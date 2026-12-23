// @vitest-environment jsdom
//
// TOMOGRAFIA CURADA PARA QUEM ESTUDA (pedido do Luciano, 24/11/2026:
// "Lesões marcadas" e "Régua e ângulo"). Na tela da imagem aprovada
// (/visualizar/[id]), abaixo do visualizador:
// - so aparece se a imagem for tomografia (a geometria responde; 422 = nao);
// - lista "Lesões deste exame" (marcacoes com plano + corte); abre na
//   primeira lesao; cada uma leva ao corte dela;
// - o corte vem de GET /search/{id}/tomografia/plano.png, com as marcacoes
//   DAQUELE corte desenhadas por cima; planos, barra, roda e setas passam
//   os cortes; miniatura localizadora;
// - regua (mm) e angulo (graus), como na curadoria; aviso de medida duvidosa.
// frontend/src/components/detalhe/LeituraTomografia.tsx
import type { ReactNode } from 'react'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LeituraTomografia from '../../../../frontend/src/components/detalhe/LeituraTomografia'
import type { Marcacao } from '../../../../frontend/src/lib/marcacoes'
import { montarTela, servidorFalso } from './apoio/montar'

vi.mock('../../../../frontend/src/components/detalhe/CamadaMarcacoes', () => ({
  default: (p: { marcacoes: Marcacao[]; corteAberto?: boolean; children?: ReactNode }) => (
    <div data-testid="camada" data-corte-aberto={String(!!p.corteAberto)}>
      {p.marcacoes.length} marcações neste corte
    </div>
  ),
}))

const GEOMETRIA = { cortes: 200, linhas: 400, colunas: 500, espacamento_mm: [0.3, 0.3, 0.3] }
const LESAO_1: Marcacao = { id: 'm1', tipo: 'oval', x: 0.4, y: 0.2, largura: 0.2, altura: 0.2, plano: 'sagital', corte: 120, achado: 'lesao_periapical' }
const LESAO_2: Marcacao = { id: 'm2', tipo: 'seta', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3, plano: 'axial', corte: 50 }
const RX: Marcacao = { id: 'r', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.1, altura: 0.1 }

async function abrir(marcacoes: Marcacao[] = [LESAO_1, LESAO_2, RX], geometria: object = GEOMETRIA) {
  servidorFalso({ 'GET /search/7/tomografia/geometria': { corpo: geometria } })
  const tela = montarTela(<LeituraTomografia curationId={7} marcacoes={marcacoes} />)
  await screen.findByRole('img', { name: /Corte da tomografia/ })
  return tela
}
const corte = () => screen.getByRole('img', { name: /Corte da tomografia/ }).getAttribute('src') ?? ''
const caixa100 = (el: Element) => {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

describe('quando aparece', () => {
  it('imagem que nao e tomografia (422): nada aparece', async () => {
    servidorFalso({ 'GET /search/7/tomografia/geometria': { status: 422, corpo: { detail: 'nao e tomografia' } } })
    const { container } = montarTela(<LeituraTomografia curationId={7} marcacoes={[RX]} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container.textContent).toBe('')
  })

  // N2-08 (22/12/2026): a geometria às vezes falha por rede/CORS (1 em 5). Antes
  // o painel sumia calado; agora tenta 3 vezes e mostra erro com botão de recarregar.
  it('geometria falha por rede: tenta 3x, mostra erro e o botão recarrega (N2-08)', async () => {
    let chamadas = 0
    servidorFalso({
      'GET /search/7/tomografia/geometria': () => {
        chamadas += 1
        return chamadas <= 3 ? 'SEM_CONEXAO' : { corpo: GEOMETRIA }
      },
    })
    montarTela(<LeituraTomografia curationId={7} marcacoes={[RX]} />)
    // depois das 3 falhas, aparece o aviso com o botão (as esperas somam ~1,2 s)
    const aviso = await screen.findByRole('alert', {}, { timeout: 4000 })
    expect(aviso).toBeTruthy()
    expect(chamadas).toBe(3)
    // "Tentar de novo" refaz a chamada; agora ela sucede e o visor aparece
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await screen.findByRole('img', { name: /Corte da tomografia/ })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(chamadas).toBe(4)
  })

  // N2-08, segunda metade (22/12/2026): com o CORS nos erros, o 500/502/503 passou
  // a CHEGAR na tela. Ele também é falha, e não "este exame não é tomografia".
  it.each([500, 502, 503])('geometria responde %i: tenta 3x e avisa, em vez de sumir calado (N2-08)', async (status) => {
    let chamadas = 0
    servidorFalso({
      'GET /search/7/tomografia/geometria': () => {
        chamadas += 1
        return { status, corpo: { detail: 'falha' } }
      },
    })
    montarTela(<LeituraTomografia curationId={7} marcacoes={[RX]} />)
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toBeTruthy()
    expect(chamadas).toBe(3)
  })

  it('tomografia: titulo, lista das lesoes (so as com corte) e abre na primeira', async () => {
    await abrir()
    expect(screen.getByRole('heading', { name: 'Lesões deste exame' })).toBeTruthy()
    const lista = screen.getByRole('list', { name: 'Lesões deste exame' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2)
    expect(within(lista).getByText(/Sagital · corte 121/)).toBeTruthy()
    expect(within(lista).getByText(/Lesão periapical/)).toBeTruthy()
    expect(corte()).toContain('/search/7/tomografia/plano.png?plano=sagital&indice=120')
    expect(screen.getByText('1 marcações neste corte')).toBeTruthy()
    expect(screen.getByTestId('camada').getAttribute('data-corte-aberto')).toBe('true')
  })

  it('sem lesoes marcadas: abre o axial do meio e avisa', async () => {
    await abrir([])
    expect(corte()).toContain('plano=axial&indice=100')
    expect(screen.getByText('O curador não marcou lesões nos cortes deste exame.')).toBeTruthy()
  })
})

describe('passar os cortes', () => {
  it('clicar numa lesao leva ao corte dela', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: /Lesão 2/ }))
    expect(corte()).toContain('plano=axial&indice=50')
    expect(screen.getByRole('button', { name: /Lesão 2/ }).getAttribute('aria-current')).toBe('true')
  })

  it('planos, roda, setas, PageUp e atalhos; as marcacoes acompanham o corte', async () => {
    await abrir()
    const area = screen.getByTestId('area-leitura-tomografia')
    fireEvent.wheel(area, { deltaY: -100 })
    expect(corte()).toContain('indice=121')
    expect(screen.getByText('0 marcações neste corte')).toBeTruthy()
    fireEvent.keyDown(area, { key: 'ArrowDown' })
    expect(corte()).toContain('indice=120')
    fireEvent.keyDown(area, { key: 'PageUp' })
    expect(corte()).toContain('indice=130')
    fireEvent.click(screen.getByRole('button', { name: 'Coronal' }))
    expect(corte()).toContain('plano=coronal&indice=200')
    fireEvent.keyDown(area, { key: 'a' })
    expect(corte()).toContain('plano=axial&indice=100')
  })

  it('miniatura localizadora pela rota da pesquisa', async () => {
    await abrir()
    const mini = screen.getByRole('img', { name: /Localizador/ })
    expect(mini.getAttribute('src')).toContain('/search/7/tomografia/plano.png?plano=axial&indice=100')
  })
})

describe('medidas', () => {
  it('regua: dois cliques medem em mm (no sagital: 400 linhas x 0,3 = 120 mm de largura)', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Régua' }))
    const camada = screen.getByTestId('camada-medida')
    caixa100(camada)
    fireEvent.click(camada, { clientX: 0, clientY: 50 })
    fireEvent.click(camada, { clientX: 50, clientY: 50 })
    expect(within(camada).getByText('60,0 mm')).toBeTruthy()
  })

  it.each([[false, '60,0 mm (não calibrado)'], [true, '60,0 mm'], [null, '60,0 mm']])('N1-04: regua com calibrado=%s', async (calibrado, texto) => {
    await abrir(undefined, { ...GEOMETRIA, calibrado })
    fireEvent.click(screen.getByRole('button', { name: 'Régua' }))
    const camada = screen.getByTestId('camada-medida')
    caixa100(camada)
    fireEvent.click(camada, { clientX: 0, clientY: 50 })
    fireEvent.click(camada, { clientX: 50, clientY: 50 })
    expect(within(camada).getByText(texto)).toBeTruthy()
  })

  it('angulo: tres cliques', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Ângulo' }))
    const camada = screen.getByTestId('camada-medida')
    caixa100(camada)
    fireEvent.click(camada, { clientX: 60, clientY: 40 })
    fireEvent.click(camada, { clientX: 40, clientY: 40 })
    fireEvent.click(camada, { clientX: 60, clientY: 40 })
    expect(within(camada).getByText('0,0°')).toBeTruthy()
  })

  it('medida duvidosa (campo de 51 cm): aviso', async () => {
    await abrir([LESAO_2], { cortes: 400, linhas: 512, colunas: 512, espacamento_mm: [1, 1, 1] })
    expect(screen.getByRole('note', { name: 'Medida duvidosa' }).textContent).toMatch(/51 cm/)
  })
})

// MODO DESAFIO (24/11/2026, pedido do Luciano): o estudante passa os cortes
// SEM ver as marcacoes, clica onde acha que esta cada lesao e depois o Radix
// revela a resposta do curador, dizendo quantas encontrou. Fica so na tela.
describe('modo desafio', () => {
  async function desafio() {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Modo desafio' }))
  }

  it('esconde as marcacoes e a lista; diz quantas lesoes procurar', async () => {
    await desafio()
    expect(screen.queryByTestId('camada')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Lesões deste exame' })).toBeNull()
    expect(screen.getByText('Encontre as 2 lesões marcadas pelo curador: passe os cortes e clique onde está cada uma.')).toBeTruthy()
    // abre no axial do meio (nao entrega a primeira lesao)
    expect(corte()).toContain('plano=axial&indice=100')
  })

  // P3-11 (22/12/2026): com 1 lesão o texto dizia "Encontre as 1 lesões".
  // Agora usa plural e concorda no singular.
  it('com uma única lesão, usa o singular', async () => {
    await abrir([LESAO_1, RX])
    fireEvent.click(screen.getByRole('button', { name: 'Modo desafio' }))
    expect(
      screen.getByText('Encontre a lesão marcada pelo curador: passe os cortes e clique onde está cada uma.'),
    ).toBeTruthy()
  })

  it('palpites, revelar e tentar de novo', async () => {
    await desafio()
    const alvo = screen.getByTestId('camada-desafio')
    caixa100(alvo)
    // lesao 2: seta no axial 50, ponta em (0,3; 0,3)
    fireEvent.change(screen.getByRole('slider', { name: 'Corte' }), { target: { value: '50' } })
    fireEvent.click(alvo, { clientX: 30, clientY: 30 })
    // um palpite longe
    fireEvent.click(alvo, { clientX: 90, clientY: 90 })
    const palpites = screen.getByRole('list', { name: 'Seus palpites' })
    expect(within(palpites).getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Revelar resposta' }))
    expect(screen.getByRole('status').textContent).toMatch(/Você encontrou 1 de 2 lesões/)
    // a resposta aparece: lista e marcacoes de novo
    const lista = screen.getByRole('list', { name: 'Lesões deste exame' })
    expect(within(lista).getByText(/✓/)).toBeTruthy()
    expect(within(lista).getByText(/✗/)).toBeTruthy()
    expect(screen.getByTestId('camada')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Seus palpites' })).toBeNull()
    expect(screen.queryByTestId('camada')).toBeNull()
  })

  it('no maximo lesoes + 2 palpites (nao vale clicar em tudo)', async () => {
    await desafio()
    const alvo = screen.getByTestId('camada-desafio')
    caixa100(alvo)
    for (let i = 0; i < 6; i++) fireEvent.click(alvo, { clientX: 10 + i, clientY: 10 })
    expect(within(screen.getByRole('list', { name: 'Seus palpites' })).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Você usou todos os palpites (4). Revele a resposta.')).toBeTruthy()
  })

  // 24/11/2026 (pedido do Luciano): ao revelar, a tela envia as CONTAGENS
  // ao servidor (POST /desafio/{id}/resultado). O SERVIDOR decide se guarda
  // (so com o registro ligado, o TCLE aprovado e o consentimento do
  // estudante); para o estudante nada muda.
  it('ao revelar, envia so as contagens ao servidor (ele decide se guarda)', async () => {
    servidorFalso({
      'GET /search/7/tomografia/geometria': { corpo: GEOMETRIA },
      'POST /desafio/7/resultado': { corpo: { registrado: false, motivo: 'registro_desligado' } },
    })
    montarTela(<LeituraTomografia curationId={7} marcacoes={[LESAO_1, LESAO_2, RX]} />)
    await screen.findByRole('img', { name: /Corte da tomografia/ })
    const s = servidorFalso({
      'GET /search/7/tomografia/geometria': { corpo: GEOMETRIA },
      'POST /desafio/7/resultado': { corpo: { registrado: false, motivo: 'registro_desligado' } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Modo desafio' }))
    const alvo = screen.getByTestId('camada-desafio')
    caixa100(alvo)
    fireEvent.change(screen.getByRole('slider', { name: 'Corte' }), { target: { value: '50' } })
    fireEvent.click(alvo, { clientX: 30, clientY: 30 })
    fireEvent.click(alvo, { clientX: 90, clientY: 90 })
    fireEvent.click(screen.getByRole('button', { name: 'Revelar resposta' }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/desafio/7/resultado', corpo: { total_lesoes: 2, encontradas: 1, palpites: 2 } })
    expect(screen.getByRole('status').textContent).toMatch(/Você encontrou 1 de 2 lesões/)
  })

  it('sair do modo desafio volta a mostrar tudo', async () => {
    await desafio()
    fireEvent.click(screen.getByRole('button', { name: 'Modo desafio' }))
    expect(screen.getByTestId('camada')).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Lesões deste exame' })).toBeTruthy()
  })

  it('sem lesoes marcadas, o modo desafio nao aparece', async () => {
    await abrir([])
    expect(screen.queryByRole('button', { name: 'Modo desafio' })).toBeNull()
  })
})

// QUEM ESTUDA VE AS MEDIDAS E A PINTURA DO CURADOR (24/11/2026, pedido do
// Luciano): no corte aberto aparecem as medidas gravadas na ficha (regua e
// angulo, com o valor calculado pela geometria) e as estruturas pintadas
// naquele corte (GET /segmentacoes/ficha/{id}, ficha aprovada). No modo
// desafio, enquanto a resposta nao e revelada, as duas ficam escondidas.
describe('medidas e pintura do curador', () => {
  // sagital: 400 linhas x 0,3 mm = 120 mm de largura
  const MEDIDA = { id: 'g1', tipo: 'regua' as const, plano: 'sagital' as const, corte: 120, pontos: [{ x: 0, y: 0.5 }, { x: 0.25, y: 0.5 }] }
  const OUTRA_MEDIDA = { ...MEDIDA, id: 'g2', corte: 3 }
  const PINTURA = { id: 21, curation_id: 7, nome: 'Lesão', dente: null, cor: '#56b4e9', largura: 100, altura: 100, mascara: 'data:image/png;base64,AAA', atualizado_em: null, plano: 'sagital', corte: 120 }
  const PINTURA_OUTRO = { ...PINTURA, id: 22, corte: 3 }
  const PINTURA_RX = { ...PINTURA, id: 23, plano: null, corte: null }

  async function abrirCom() {
    servidorFalso({
      'GET /search/7/tomografia/geometria': { corpo: GEOMETRIA },
      'GET /segmentacoes/ficha/7': { corpo: { curation_id: 7, itens: [PINTURA, PINTURA_OUTRO, PINTURA_RX] } },
    })
    montarTela(<LeituraTomografia curationId={7} marcacoes={[LESAO_1, LESAO_2]} medidas={[MEDIDA, OUTRA_MEDIDA]} />)
    await screen.findByRole('img', { name: /Corte da tomografia/ })
    await screen.findByTestId('pintura-do-curador')
  }

  it('as medidas do corte aberto, com o valor calculado', async () => {
    await abrirCom()
    const lista = screen.getByRole('list', { name: 'Medidas do curador neste corte' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1)
    expect(within(lista).getByText('Régua: 30,0 mm')).toBeTruthy()
    expect(within(screen.getByTestId('medidas-desenhadas')).getByText('30,0 mm')).toBeTruthy()
  })

  it('a pintura do corte aberto; a caixa esconde e mostra', async () => {
    await abrirCom()
    expect(screen.getByTestId('pintura-do-curador').children).toHaveLength(1)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar pintura do curador' }))
    expect(screen.queryByTestId('pintura-do-curador')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar pintura do curador' }))
    fireEvent.keyDown(screen.getByTestId('area-leitura-tomografia'), { key: 'ArrowUp' })
    // outro corte: nada pintado nem medido
    expect(screen.getByTestId('pintura-do-curador').children).toHaveLength(0)
    expect(screen.queryByRole('list', { name: 'Medidas do curador neste corte' })).toBeNull()
  })

  it('no modo desafio ficam escondidas ate revelar', async () => {
    await abrirCom()
    fireEvent.click(screen.getByRole('button', { name: 'Modo desafio' }))
    // volta ao corte com medida e pintura (sagital 120)
    fireEvent.click(screen.getByRole('button', { name: 'Sagital' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Corte' }), { target: { value: '120' } })
    expect(screen.queryByTestId('pintura-do-curador')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Medidas do curador neste corte' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Revelar resposta' }))
    expect(screen.getByTestId('pintura-do-curador').children).toHaveLength(1)
    expect(screen.getByRole('list', { name: 'Medidas do curador neste corte' })).toBeTruthy()
  })
})

// ------------------------------------------------------------------ N1-03 (22/12/2026)
// Numa rede lenta, o rotulo "Coronal" ficava mais de 5 segundos sobre a imagem axial.
describe('trocar de plano com a imagem demorando (N1-03)', () => {
  const imagem = () => screen.getByRole('img', { name: /Corte da tomografia/ })
  const escondida = () => imagem().closest('.invisible') !== null

  it('esconde a imagem anterior e avisa; a nova aparece junto com o rótulo', async () => {
    await abrir([LESAO_2])
    fireEvent.load(imagem())
    expect(escondida()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Coronal' }))
    expect(escondida()).toBe(true)
    expect(screen.getByText('Carregando Coronal…')).toBeTruthy()
    fireEvent.load(imagem())
    expect(escondida()).toBe(false)
    expect(screen.queryByText(/^Carregando/)).toBeNull()
  })

  it('passar o corte no mesmo plano não pisca; só esconde se demorar', async () => {
    await abrir([LESAO_2])
    fireEvent.load(imagem())
    fireEvent.keyDown(screen.getByTestId('area-leitura-tomografia'), { key: 'ArrowUp' })
    expect(escondida()).toBe(false)
    await waitFor(() => expect(escondida()).toBe(true))
    expect(screen.getByText('Carregando Axial…')).toBeTruthy()
  })

  it('se o corte não carregar, avisa, e o próximo corte volta a aparecer', async () => {
    await abrir([LESAO_2])
    fireEvent.load(imagem())
    fireEvent.click(screen.getByRole('button', { name: 'Coronal' }))
    fireEvent.error(imagem())
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível carregar este corte.')
    expect(escondida()).toBe(true)
    fireEvent.keyDown(screen.getByTestId('area-leitura-tomografia'), { key: 'ArrowUp' })
    fireEvent.load(imagem())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(escondida()).toBe(false)
  })

  it('voltar ao corte que falhou: o aviso sai já na nova tentativa e não fica sobre a imagem', async () => {
    await abrir([LESAO_2])
    fireEvent.load(imagem())
    const area = screen.getByTestId('area-leitura-tomografia')
    fireEvent.keyDown(area, { key: 'ArrowUp' })
    fireEvent.error(imagem())
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.keyDown(area, { key: 'ArrowDown' })
    fireEvent.load(imagem())
    fireEvent.keyDown(area, { key: 'ArrowUp' })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.load(imagem())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(escondida()).toBe(false)
  })
})
