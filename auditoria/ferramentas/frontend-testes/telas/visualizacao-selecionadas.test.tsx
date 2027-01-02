// @vitest-environment jsdom
//
// NOVA TELA DE VISUALIZACAO DAS SELECIONADAS (05/12/2026, Documento Mestre 3 e 6):
// 65/35 com divisoria, grade 1x1/1x2/2x2 e paginas, imagem escolhida, painel
// "Curadoria" e "Estrutura marcada" (identificacao, como reconhecer, dados),
// "Trabalhar com a imagem", teclado e tomografia.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { forwardRef, useEffect, useImperativeHandle } from 'react'
import VisualizacaoSelecionadas from '../../../../frontend/src/components/visualizacao/VisualizacaoSelecionadas'
import { montarTela, servidorFalso } from './apoio/montar'

vi.mock('../../../../frontend/src/components/detalhe/ImagemPrincipalMarcada', () => ({
  default: ({ curationId, marcacoes }: { curationId: number; marcacoes: unknown[] }) => <span data-imagem-marcada={curationId}>{marcacoes.length} marcas</span>,
}))
vi.mock('../../../../frontend/src/components/MiniaturaImagem', () => ({
  default: ({ curationId }: { curationId: number }) => <span data-miniatura={curationId} />,
}))
vi.mock('../../../../frontend/src/components/visualizador/EtiquetaMarcacoes', () => ({
  default: ({ item }: { item: { curation_id: number } }) => <p>ficha da imagem {item.curation_id}</p>,
}))
vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', () => ({
  default: forwardRef<unknown, { estudo: string; aoInfoCalibracao?: (i: unknown) => void; desenhando?: string | null; onCriarMarcacao?: (m: unknown) => void; marcacoesPessoais?: { id?: string }[]; aoClicarMarcacaoPessoal?: (id: string) => void }>(({ estudo, aoInfoCalibracao, desenhando, onCriarMarcacao, marcacoesPessoais, aoClicarMarcacaoPessoal }, ref) => {
    useEffect(() => { aoInfoCalibracao?.({ serie: `serie-de-${estudo}`, calibracao: null, pixelArquivoMm: null }) }, [estudo, aoInfoCalibracao])
    useImperativeHandle(ref, () => ({ girar: () => {}, medidas: () => [{ uid: 'd1', tipo: 'distancia', valor: 200, unidade: 'px' }], recarregar: () => {} }), [])
    return (
      <span data-visor-nativo={estudo}>visor nativo {estudo}
        {desenhando && (
          <button type="button" data-desenhar onClick={() => onCriarMarcacao?.({ id: 'novo', tipo: desenhando, x: 0.2, y: 0.2, largura: 0.2, altura: 0.2 })}>desenhar</button>
        )}
        {(marcacoesPessoais ?? []).map((m) => (
          <button key={m.id} type="button" data-sel-pessoal={m.id} onClick={() => aoClicarMarcacaoPessoal?.(m.id ?? '')}>sel {m.id}</button>
        ))}
      </span>
    )
  }),
}))
vi.mock('../../../../frontend/src/components/segmentacao/PintorSegmentacao', () => ({
  default: forwardRef<unknown, { curationId: number; orthancReferenceId?: number; filtroImagem?: string; modoMover?: boolean; pessoal?: boolean; podePublicar?: boolean }>(({ curationId, orthancReferenceId, filtroImagem, modoMover, pessoal, podePublicar }, ref) => {
    useImperativeHandle(ref, () => ({ mais() {}, menos() {}, ajustarZoom() {} }), [])
    return <div data-pintor={curationId} data-imagem={orthancReferenceId} data-filtro={filtroImagem} data-mover={String(!!modoMover)} data-pessoal={String(!!pessoal)} data-publicar={String(!!podePublicar)}>pintor {curationId}</div>
  }),
}))
vi.mock('../../../../frontend/src/components/estacao/CalibrarMedidas', () => ({
  default: ({ serie, podeCalibrar, unidade }: { serie: string | null; podeCalibrar: boolean; unidade?: string }) =>
    <div data-calibrar={serie ?? ''}>calibrar {serie} · pode={String(podeCalibrar)} · un={unidade}</div>,
}))
vi.mock('../../../../frontend/src/components/pesquisa/AcoesSelecao', () => ({
  default: ({ itens, abrirParaCima }: { itens: { curation_id: number }[]; abrirParaCima?: boolean }) => (
    <div data-acoes data-para-cima={String(!!abrirParaCima)}>{itens.length} acoes</div>
  ),
}))

const MARCAS = [
  { id: 'a', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.1, altura: 0.1, achado: 'carie', achado_rotulo: 'Cárie em dentina', dentes: [36] },
  { id: 'b', tipo: 'seta', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2, achado: 'lesao_periapical' },
]
function item(n: number, extra: object = {}) {
  return { curation_id: 100 + n, numero: n, descricao_didatica: `Caso ${n}`, tipo_radiografia: 'periapical', study_instance_uid: null, marcacoes: MARCAS, dentes: [36], qualidade_tecnica: 'boa', ...extra }
}
const ITENS = [1, 2, 3, 4, 5].map((n) => item(n))

afterEach(() => cleanup())

it('abre em 2x2 com paginas; escolhe imagem; grade 1x1/1x2; Trabalhar com a escolhida; teclado', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  const trabalhar = vi.fn()
  const fechar = vi.fn()
  montarTela(<VisualizacaoSelecionadas itens={ITENS as never} onFechar={fechar} onTrabalhar={trabalhar} />)
  const tela = screen.getByRole('dialog', { name: 'Imagens selecionadas' })
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(4)
  expect(screen.getByText('Página 1 de 2')).toBeTruthy()
  // navegacao na grade com o painel FECHADO (padrao)
  await usuario.click(screen.getByRole('button', { name: /Escolher a imagem 3/ }))
  expect(screen.getByText('Imagem 3 de 5')).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Próxima página' }))
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(1)
  await usuario.click(screen.getByRole('button', { name: 'Uma imagem' }))
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(1)
  expect(screen.getByText('Página 3 de 5')).toBeTruthy() // continua na imagem 3
  await usuario.click(screen.getByRole('button', { name: 'Duas imagens lado a lado' }))
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(2)
  // 2D: nao ha botao "Image Studio" (tudo e inline) e o duplo-clique NAO abre
  // o visor completo (entrada unica, 14/12).
  expect(screen.queryByRole('button', { name: 'Image Studio' })).toBeNull()
  fireEvent.doubleClick(screen.getByRole('button', { name: /Escolher a imagem 4/ }))
  expect(trabalhar).not.toHaveBeenCalled()
  // setas passam a imagem; Esc fecha
  // (o duplo clique so abre o completo; a escolhida continua a 3)
  fireEvent.keyDown(document, { key: 'ArrowRight' })
  expect(screen.getByText('Imagem 4 de 5')).toBeTruthy()
  fireEvent.keyDown(document, { key: 'ArrowLeft' })
  expect(screen.getByText('Imagem 3 de 5')).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(fechar).toHaveBeenCalled()
})

it('o "i" abre a curadoria em 50/50: so a imagem em foco + a ficha ao lado (sem a coluna/grade)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={ITENS as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  const tela = screen.getByRole('dialog', { name: 'Imagens selecionadas' })
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(4) // grade normal com o painel fechado
  await usuario.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  // com o painel aberto: a grade mostra SO a imagem em foco (1 quadro) e a ficha ao lado
  expect(tela.querySelectorAll('[data-celula]')).toHaveLength(1)
  expect(screen.getByText('ficha da imagem 101')).toBeTruthy()
  // com o "i" aberto ainda da para ir a proxima imagem (a navegacao nao fica
  // atras do painel de curadoria, pedido 17/12)
  await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
  expect(screen.getByText('ficha da imagem 102')).toBeTruthy()
})

it('Estrutura marcada: escolhe a marcacao; identificacao, como reconhecer e dados (SEM a radiografia marcada, pedido 14/12)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /descritores/ficha?*': { corpo: { codigo: 'D1', nome: 'Cárie Dental', definicao: 'Doença do esmalte.', achados_radiograficos: ['Área radiolúcida'], fonte: 'Ficha', imagem: null } },
    'GET /vocabulario/definicao?*': { status: 404, corpo: {} },
    'GET /anatomia/dentes/36': { corpo: { descricao: 'Primeiro molar inferior.', fonte: 'Atlas', tem_imagem: false } },
  })
  montarTela(<VisualizacaoSelecionadas itens={ITENS.slice(0, 1) as never} onFechar={() => undefined} onTrabalhar={() => undefined} />)
  await usuario.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  await usuario.click(screen.getByRole('tab', { name: 'Estrutura marcada' }))
  const painel = screen.getByRole('tabpanel', { name: 'Estrutura marcada' })
  expect(within(painel).queryByText('1 marcas')).toBeNull() // a radiografia marcada saiu do painel
  expect(within(painel).getAllByText(/Primeiro molar inferior esquerdo/).length).toBeGreaterThan(0)
  expect(await within(painel).findByText('Área radiolúcida')).toBeTruthy()
  expect(within(painel).getByText(/Informações da curadoria/)).toBeTruthy()
  await usuario.click(within(painel).getByRole('button', { name: 'Marcação 2' }))
  expect(within(painel).getByRole('button', { name: 'Marcação 2' }).getAttribute('aria-pressed')).toBe('true')
})

it('sem marcacoes, tomografia e divisoria ajustavel', async () => {
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item(1, { marcacoes: [] }), item(2, { tipo_radiografia: 'tomografia' })] as never} onFechar={() => undefined} onTrabalhar={() => undefined} />)
  expect(document.querySelectorAll('[data-miniatura]')).toHaveLength(2)
  expect(screen.getByText(/Exame volumétrico — use/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Estrutura marcada' }))
  expect(screen.getByText(/não tem estruturas marcadas/)).toBeTruthy()
  const div = screen.getByRole('separator')
  expect(div.getAttribute('aria-valuenow')).toBe('65')
  fireEvent.keyDown(div, { key: 'ArrowRight' })
  expect(div.getAttribute('aria-valuenow')).toBe('70')
  fireEvent.keyDown(div, { key: 'ArrowLeft' })
  fireEvent.keyDown(div, { key: 'ArrowLeft' })
  expect(div.getAttribute('aria-valuenow')).toBe('60')
  // arrastar: a area tem largura 0 no jsdom, entao so confere que nao quebra
  fireEvent.pointerDown(div)
  fireEvent.pointerMove(window, { clientX: 500 })
  fireEvent.pointerUp(window)
  await waitFor(() => expect(div.getAttribute('aria-valuenow')).toBe('60'))
})

it('quadro em foco com estudo 2D usa o visor nativo; os demais ficam estaticos (fatia 2, 14/12)', async () => {
  servidorFalso({})
  const comEstudo = item(1, { study_instance_uid: '1.2.3', tipo_radiografia: 'panoramica' })
  const semEstudo = item(2) // sem estudo -> fica estatico
  montarTela(<VisualizacaoSelecionadas itens={[comEstudo, semEstudo] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  // foco inicial no primeiro (tem estudo DICOM): visor nativo interativo
  expect(screen.getByText('visor nativo 1.2.3')).toBeTruthy()
  // o quadro em foco tem o botao AMBAR de girar na tela (fatia 2b)
  expect(screen.getByRole('button', { name: 'Girar a imagem na tela' })).toBeTruthy()
  // holofote: aparece (quadro em foco com marcacoes) e alterna
  const holo = screen.getByRole('button', { name: 'Ligar o holofote (destacar a marcação)' })
  expect(holo.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(holo)
  expect(screen.getByRole('button', { name: 'Desligar o holofote' }).getAttribute('aria-pressed')).toBe('true')
  // o segundo (sem estudo, nao focado): segue como botao de escolher
  expect(screen.getByRole('button', { name: /Escolher a imagem 2/ })).toBeTruthy()
  // a "i" da imagem abre a curadoria ao lado, em 50/50 (painel fecha por padrao)
  expect(screen.queryByRole('separator')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Informações da imagem escolhida' }))
  expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('50')
})

it('retrair tudo esconde todos os controles âmbar; "tamanho real" leva a 1x1', async () => {
  servidorFalso({})
  const comEstudo = item(1, { study_instance_uid: '1.2.3', tipo_radiografia: 'panoramica' })
  const semEstudo = item(2)
  montarTela(<VisualizacaoSelecionadas itens={[comEstudo, semEstudo] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  // começa com os controles visíveis e o "tamanho real" (são 2 imagens, não é
  // 1x1); agora cada quadro tem o seu "ampliar", então há mais de um
  expect(screen.getByRole('button', { name: 'Girar a imagem na tela' })).toBeTruthy()
  expect(screen.getAllByRole('button', { name: 'Tamanho real (tela cheia)' }).length).toBeGreaterThan(0)
  // RETRAIR: esconde girar e todos os "ampliar"; o botão vira "Mostrar os controles"
  fireEvent.click(screen.getByRole('button', { name: 'Esconder os controles' }))
  expect(screen.queryByRole('button', { name: 'Girar a imagem na tela' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Tamanho real (tela cheia)' })).toBeNull()
  // MOSTRAR de novo traz os controles
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar os controles' }))
  expect(screen.getByRole('button', { name: 'Girar a imagem na tela' })).toBeTruthy()
  // AMPLIAR leva a 1x1; aí o "ampliar" some e aparece o "minimizar"
  fireEvent.click(screen.getAllByRole('button', { name: 'Tamanho real (tela cheia)' })[0])
  expect(screen.queryByRole('button', { name: 'Tamanho real (tela cheia)' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Minimizar (voltar ao mosaico)' })).toBeTruthy()
  // MINIMIZAR volta ao mosaico (e o "ampliar" reaparece)
  fireEvent.click(screen.getByRole('button', { name: 'Minimizar (voltar ao mosaico)' }))
  expect(screen.getAllByRole('button', { name: 'Tamanho real (tela cheia)' }).length).toBeGreaterThan(0)
})

it('so a tomografia promete o duplo clique para o Image Studio, porque so ela o tem (RDX-370)', () => {
  const trabalhar = vi.fn()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item(1), item(2), item(3, { tipo_radiografia: 'tomografia' })] as never} onFechar={vi.fn()} onTrabalhar={trabalhar} />)
  const radiografia = screen.getByRole('button', { name: 'Escolher a imagem 2' })
  fireEvent.doubleClick(radiografia)
  expect(trabalhar).not.toHaveBeenCalled()
  fireEvent.doubleClick(screen.getByRole('button', { name: 'Escolher a imagem 3 (duplo clique: abrir no Image Studio)' }))
  expect(trabalhar).toHaveBeenCalledWith(2)
})

it('tomografia: o botao Image Studio aparece e abre a Estacao (entrada unica, 14/12)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  const trabalhar = vi.fn()
  montarTela(<VisualizacaoSelecionadas itens={[item(1, { tipo_radiografia: 'tomografia' })] as never} onFechar={vi.fn()} onTrabalhar={trabalhar} />)
  await usuario.click(screen.getByRole('button', { name: 'Image Studio' }))
  expect(trabalhar).toHaveBeenCalledWith(0)
})

it('selecao para impressao: comeca com todas; quadradinho desmarca e o rodape conta (fatia 3)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={ITENS as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  // comeca com as 5 marcadas (rodape + AcoesSelecao simulado)
  expect(screen.getByText('5 selecionadas')).toBeTruthy()
  expect(screen.getByText('5 acoes')).toBeTruthy()
  // no rodape do Studio os menus Salvar/Compartilhar abrem PARA CIMA (senao somem embaixo)
  expect(document.querySelector('[data-acoes]')?.getAttribute('data-para-cima')).toBe('true')
  // desmarca uma pelo quadradinho
  const caixas = screen.getAllByRole('button', { name: 'Selecionar esta imagem para impressão e ações' })
  await usuario.click(caixas[0])
  expect(screen.getByText('4 selecionadas')).toBeTruthy()
  expect(screen.getByText('4 acoes')).toBeTruthy()
})

it('painel: FECHADO por padrao; "Mostrar o painel" abre; "Recolher" fecha; abas sao icones (pedido 14/12)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={ITENS as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  // fechado por padrao: sem divisoria nem abas; ha o botao de mostrar
  expect(screen.queryByRole('separator')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Curadoria' })).toBeNull()
  // abrir pela borda
  await usuario.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  expect(screen.getByRole('separator')).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Curadoria' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Estrutura marcada' })).toBeTruthy()
  // recolher: some a divisoria e as abas
  await usuario.click(screen.getByRole('button', { name: 'Recolher o painel' }))
  expect(screen.queryByRole('separator')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Curadoria' })).toBeNull()
})

// CALIBRACAO 2D (14/12/2026): para curador/admin, uma imagem 2D com estudo
// DICOM mostra o painel "Calibrar medidas" na aba Curadoria. O visor informa a
// serie (aoInfoCalibracao); sem permissao, o painel nao aparece.
function item2d() {
  return item(1, { study_instance_uid: '1.2.est', tipo_radiografia: 'periapical' })
}

it('calibracao 2D: curador ve o painel "Calibrar medidas" com a serie da imagem', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} podeCalibrar onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  await waitFor(() => expect(screen.getByText('Calibrar medidas')).toBeTruthy())
  // sem calibracao nem pixel do arquivo -> unidade px
  expect(screen.getByText(/calibrar serie-de-1\.2\.est · pode=true · un=px/)).toBeTruthy()
})

it('calibracao 2D: sem permissao, o painel nao aparece', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Mostrar o painel' }))
  expect(screen.getByText('ficha da imagem 101')).toBeTruthy()
  expect(screen.queryByText('Calibrar medidas')).toBeNull()
})

it('Marcacoes virou icone ambar ao lado do "i" no quadro 2D (saiu do cabecalho)', async () => {
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  // o botao de marcacoes agora e um icone no quadro da imagem (nao mais no topo)
  const marcacoes = screen.getByRole('button', { name: 'Marcações' })
  expect(marcacoes).toBeTruthy()
  // comeca ligado (marcacoes visiveis)
  expect(marcacoes.getAttribute('aria-pressed')).toBe('true')
})

it('anotacoes pessoais: o quadro 2D ganha a camada de notas do usuario', async () => {
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  const tela = screen.getByRole('dialog', { name: 'Imagens selecionadas' })
  // a camada de anotacoes pessoais (AnotacoesImagem) esta presente sobre a imagem
  expect(tela.querySelector('[data-anotacoes-raiz]')).toBeTruthy()
})

it('estruturas pintadas: o quadro 2D tem o botao liga/desliga (Estruturas)', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  const botao = screen.getByRole('button', { name: 'Estruturas' })
  expect(botao.getAttribute('aria-pressed')).toBe('false') // comeca escondido
  await usuario.click(botao)
  expect(botao.getAttribute('aria-pressed')).toBe('true') // liga a exibicao
})

it('RDX-222: o pintor recebe o número da imagem, e não a posição dela na lista', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[{ ...item2d(), orthanc_reference_id: 2411 }] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Pintar estruturas' }))
  expect(document.querySelector('[data-pintor]')?.getAttribute('data-imagem')).toBe('2411')
})

it('pintar estruturas: curador abre o pintor no Studio e conclui', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} podeCalibrar onFechar={() => {}} onTrabalhar={() => {}} />)
  const pintar = screen.getByRole('button', { name: 'Pintar estruturas' })
  await usuario.click(pintar)
  expect(document.querySelector('[data-pintor]')).toBeTruthy() // o pintor abriu
  await usuario.click(screen.getByRole('button', { name: 'Concluir' }))
  expect(document.querySelector('[data-pintor]')).toBeNull() // voltou
})

it('pintar estruturas: barra do pincel navega entre as imagens 2D e ajusta brilho/contraste', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  const itens = [
    item(1, { study_instance_uid: '1.2.a', tipo_radiografia: 'periapical' }),
    item(2, { study_instance_uid: '1.2.b', tipo_radiografia: 'periapical' }),
  ]
  montarTela(<VisualizacaoSelecionadas itens={itens as never} podeCalibrar onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Pintar estruturas' }))
  // abriu no #1 com filtro neutro
  expect(document.querySelector('[data-pintor="101"]')?.getAttribute('data-filtro')).toBe('brightness(1) contrast(1)')
  // navega para a proxima imagem 2D (o pintor remonta no curation_id 102)
  await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
  expect(document.querySelector('[data-pintor="102"]')).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Imagem anterior' }))
  expect(document.querySelector('[data-pintor="101"]')).toBeTruthy()
  // ajuste de brilho/contraste chega ao pintor
  await usuario.click(screen.getByRole('button', { name: 'Brilho e contraste' }))
  fireEvent.change(screen.getByLabelText('Brilho'), { target: { value: '1.4' } })
  expect(document.querySelector('[data-pintor="101"]')?.getAttribute('data-filtro')).toContain('brightness(1.4)')
  // Mover liga/desliga chega ao pintor (modoMover)
  expect(document.querySelector('[data-pintor="101"]')?.getAttribute('data-mover')).toBe('false')
  await usuario.click(screen.getByRole('button', { name: 'Mover' }))
  expect(document.querySelector('[data-pintor="101"]')?.getAttribute('data-mover')).toBe('true')
  // os botoes de zoom acionam o pintor pelo ref sem erro
  await usuario.click(screen.getByRole('button', { name: 'Aproximar' }))
  await usuario.click(screen.getByRole('button', { name: 'Afastar' }))
  await usuario.click(screen.getByRole('button', { name: 'Ajustar à tela' }))
  expect(document.querySelector('[data-pintor="101"]')).toBeTruthy()
})

it('pintura pessoal (20/12): sem curador o pincel aparece e pinta na camada pessoal', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  // sem podeCalibrar (não é curador): o pincel AGORA aparece (pintura própria)
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Pintar estruturas' }))
  // o pintor abre na camada PESSOAL (pessoal=true); sem publicar (não é curador)
  const pintor = screen.getByText(/^pintor /).closest('[data-pintor]')
  expect(pintor?.getAttribute('data-pessoal')).toBe('true')
  expect(pintor?.getAttribute('data-publicar')).toBe('false')
})

it('curador (PR 3): pinta na camada pessoal e pode publicar no acervo', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<VisualizacaoSelecionadas itens={[item2d()] as never} podeCalibrar onFechar={() => {}} onTrabalhar={() => {}} />)
  await usuario.click(screen.getByRole('button', { name: 'Pintar estruturas' }))
  const pintor = screen.getByText(/^pintor /).closest('[data-pintor]')
  // todos pintam pessoal; o curador ganha o botão "Publicar" (podePublicar=true)
  expect(pintor?.getAttribute('data-pessoal')).toBe('true')
  expect(pintor?.getAttribute('data-publicar')).toBe('true')
})

// ---- Marcações pessoais por forma (item 6, 16/12/2026) ----
function soEstudo() {
  return item(1, { study_instance_uid: '1.2.3', tipo_radiografia: 'panoramica' })
}

it('modo "Marcar (pessoal)" mostra as formas como ícones no topo (sem painel aparente)', async () => {
  servidorFalso({ 'GET /annotations/101': { corpo: { itens: [] } } })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo()] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  const botao = await screen.findByRole('button', { name: 'Marcar (pessoal)' })
  // sem o modo ligado, nao ha icones de forma nem barra de descritor
  expect(screen.queryByRole('button', { name: 'Oval' })).toBeNull()
  expect(screen.queryByLabelText('Descritor oficial (opcional)')).toBeNull()
  fireEvent.click(botao)
  expect(await screen.findByRole('button', { name: 'Oval' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Retângulo' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Seta' })).toBeTruthy()
  // a caixa de descritor NAO fica aparente so por ligar o modo
  expect(screen.queryByLabelText('Descritor oficial (opcional)')).toBeNull()
})

it('escolher a forma e desenhar cria a marcação pessoal (POST com a forma escolhida)', async () => {
  const servidor = servidorFalso({
    'GET /annotations/101': { corpo: { itens: [] } },
    'POST /annotations/101': { status: 200, corpo: { id: 9, forma: 'retangulo', geometria: { tipo: 'retangulo', x: 0.2, y: 0.2, largura: 0.2, altura: 0.2 }, descritor_codigo: null, descritor_rotulo: null } },
  })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo()] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar (pessoal)' }))
  // escolhe a forma (retângulo) -> o visor entra em modo desenho
  fireEvent.click(screen.getByRole('button', { name: 'Retângulo' }))
  fireEvent.click(await screen.findByText('desenhar'))
  await waitFor(() => expect(servidor.alteracoes().some((m) => m.metodo === 'POST' && m.caminho === '/annotations/101')).toBe(true))
  const post = servidor.alteracoes().find((m) => m.metodo === 'POST')
  expect((post?.corpo as { forma?: string }).forma).toBe('retangulo')
})

it('RDX-330: se o servidor não grava a marcação pessoal, a tela avisa', async () => {
  servidorFalso({ 'GET /annotations/101': { corpo: { itens: [] } }, 'POST /annotations/101': { status: 500 } })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo()] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar (pessoal)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Retângulo' }))
  fireEvent.click(await screen.findByText('desenhar'))
  expect((await screen.findByRole('alert')).textContent).toMatch(/A marcação da imagem #\d+ não foi salva/)
})

it('RDX-330: trocar de imagem antes de o servidor responder não leva a marcação para a outra', async () => {
  let soltar!: () => void
  const espera = new Promise<void>((r) => { soltar = r })
  const criada = { id: 9, forma: 'retangulo', geometria: { tipo: 'retangulo', x: 0.2, y: 0.2, largura: 0.2, altura: 0.2 }, descritor_codigo: null, descritor_rotulo: null }
  let gravada = false
  const servidor = servidorFalso({
    'GET /annotations/101': () => ({ corpo: { itens: gravada ? [criada] : [] } }),
    'GET /annotations/102': { corpo: { itens: [] } },
    'POST /annotations/101': () => { gravada = true; return { corpo: criada } },
  })
  const responder = globalThis.fetch
  vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => { if (a[1]?.method === 'POST') await espera; return responder(...a) })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo(), { ...soEstudo(), curation_id: 102, numero: 2 }] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar (pessoal)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Retângulo' }))
  fireEvent.click(await screen.findByText('desenhar'))
  fireEvent.click(screen.getByRole('button', { name: /Escolher a imagem 2/ }))
  await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho === '/annotations/102')).toBe(true))
  soltar()
  await waitFor(() => expect(servidor.pedidos.filter((p) => p.caminho === '/annotations/101' && p.metodo === 'GET').length).toBeGreaterThan(1))
  await new Promise((r) => setTimeout(r, 50))
  expect(document.querySelector('[data-sel-pessoal]')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Remover marcação' })).toBeNull()
})

it('clicar numa marcação com descritor mostra a etiqueta e permite remover (DELETE)', async () => {
  const servidor = servidorFalso({
    'GET /annotations/101': { corpo: { itens: [{ id: 7, forma: 'oval', geometria: { tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2 }, descritor_codigo: 'D003731', descritor_rotulo: 'Cárie Dentária' }] } },
    'DELETE /annotations/7': { status: 204 },
  })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo()] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  // a barra NÃO aparece até clicar numa marcação
  await screen.findByText('sel p7')
  expect(screen.queryByText('Cárie Dentária')).toBeNull()
  fireEvent.click(screen.getByText('sel p7'))
  // mostra o descritor atual como etiqueta (não um campo sempre aparente)
  expect(await screen.findByText('Cárie Dentária')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Remover marcação' }))
  await waitFor(() => expect(servidor.alteracoes().some((m) => m.metodo === 'DELETE' && m.caminho === '/annotations/7')).toBe(true))
})

it('marcação sem descritor: buscar no DeCS e escolher grava o código (PUT)', async () => {
  const servidor = servidorFalso({
    'GET /annotations/101': { corpo: { itens: [{ id: 8, forma: 'seta', geometria: { tipo: 'seta', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.6 }, descritor_codigo: null, descritor_rotulo: null }] } },
    'GET /vocabulario/sugestoes-multilingue*': { corpo: { sugestoes: [{ termo_id: 50, termo: 'Lesão periapical', descritor: 'D003731' }] } },
    'PUT /annotations/8': { status: 200, corpo: {} },
  })
  montarTela(<VisualizacaoSelecionadas itens={[soEstudo()] as never} onFechar={vi.fn()} onTrabalhar={vi.fn()} />)
  fireEvent.click(await screen.findByText('sel p8'))
  // sem descritor: aparece o campo de BUSCA (não um select)
  const campo = await screen.findByLabelText('Descritor oficial (opcional)')
  fireEvent.change(campo, { target: { value: 'lesao' } })
  // após o debounce + busca, a sugestão do DeCS aparece; escolher grava
  fireEvent.click(await screen.findByText('Lesão periapical'))
  await waitFor(() => {
    const put = servidor.alteracoes().find((m) => m.metodo === 'PUT' && m.caminho === '/annotations/8')
    expect(put).toBeTruthy()
    expect((put?.corpo as { descritor_codigo?: string; descritor_rotulo?: string }).descritor_codigo).toBe('D003731')
    expect((put?.corpo as { descritor_rotulo?: string }).descritor_rotulo).toBe('Lesão periapical')
  })
})
