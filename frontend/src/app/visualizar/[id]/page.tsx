'use client'

import { use, useEffect, useRef, useState } from 'react'
import VisualizadorNativo2D from '../../../components/visualizador/VisualizadorNativo2D'

/** o StudyInstanceUID fica dentro do link do OHIF (?StudyInstanceUIDs=...) */
function estudoDaUrl(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url, window.location.origin).searchParams.get('StudyInstanceUIDs')
  } catch {
    return null
  }
}
import { useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import { ChipList } from '../../../components/detalhe/Chip'
import NavegacaoCasos from '../../../components/detalhe/NavegacaoCasos'
import ColunaEstudos from '../../../components/detalhe/ColunaEstudos'
import ColunaSeries, { SerieEstudo } from '../../../components/visualizador/ColunaSeries'
import BarraClassificacao from '../../../components/detalhe/BarraClassificacao'
import MarcacaoAchado from '../../../components/detalhe/MarcacaoAchado'
import LeituraTomografia from '../../../components/detalhe/LeituraTomografia'
import ReconstrucoesTomografia from '../../../components/detalhe/ReconstrucoesTomografia'
import Logo from '../../../components/Logo'
import type { Marcacao } from '../../../lib/marcacoes'
import type { MedidaFicha } from '../../../lib/tomografia'
import BotaoEditarCuradoria from '../../../components/curadoria/BotaoEditarCuradoria'
import BotaoPrepararAula from '../../../components/envios/BotaoPrepararAula'
import { BotaoAnexosImagem } from '../../../components/anexos/AnexosCuradoria'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import AvisoSemConexao from '../../../components/AvisoSemConexao'

// Rotulos vem do namespace compartilhado Pesquisa.opcoes (mesmo texto
// usado em Pesquisa avançada, Curadoria e Segunda opinião) - so os valores
// crus ficam fixos aqui.
const OPCOES_TIPO_RADIOGRAFIA = ['periapical', 'panoramica', 'interproximal', 'oclusal']
const OPCOES_QUALIDADE_TECNICA = ['otima', 'boa', 'regular', 'insatisfatoria']

// Somente os campos que /search realmente devolve. genero, idade_min/max,
// curador e data da curadoria NAO fazem parte dessa resposta hoje (esse
// endpoint e o unico acessivel pra quem nao e curador/administrador, e
// nao pode ser trocado nem alterado neste sprint) - por isso essas secoes
// mostram "-" onde o dado ainda nao esta disponivel, em vez de inventar
// informacao.
interface ImagemDidatica {
  curation_id: number
  tipo_radiografia: string | null
  /** nº real de cortes do exame (1 = 2D; >1 = volume) - decide o visor */
  cortes?: number | null
  achado_principal: string | null
  dentes: number[] | null
  achados_detalhe: string | null
  alteracoes_observadas: string[] | null
  marcacoes: Marcacao[]
  /** medidas da tomografia gravadas na ficha (24/11/2026) */
  medidas?: MedidaFicha[]
  qualidade_tecnica: string | null
  /** 15/12/2026: 'completa' (com achados) ou 'metadados' (so anonimizacao+regiao) */
  modo_curadoria?: string | null
  descricao_didatica: string | null
  erros_tecnicos?: string[]
  viewer_url: string | null
}

// Next 15: o "params" da pagina chega como Promise - React.use() le o valor
export default function VisualizarImagemPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const curationId = Number(use(params).id)
  // Filtros da busca que trouxe o usuario ate aqui (vem na URL, montados pela
  // Pesquisa). Mantem a lista restrita ao conjunto filtrado ("Caso X de N"),
  // leva o filtro ao navegar entre casos e faz o "Voltar" reabrir a Pesquisa
  // com o mesmo filtro. Vazio = acesso direto (comportamento antigo: lista toda).
  const filtrosBusca = useSearchParams()
  const filtrosQuery = filtrosBusca.toString()
  const t = useTranslations('VisualizarImagem')
  const tComum = useTranslations('Comum')
  const tOpcoes = useTranslations('Pesquisa.opcoes')
  const tPesquisa = useTranslations('Pesquisa')
  const tVisualizador = useTranslations('Curadoria.visualizador')

  function rotular(opcoes: string[], valor: string | null, namespace: 'tipoRadiografia' | 'qualidadeTecnica'): string {
    if (!valor || !opcoes.includes(valor)) return valor ?? '—'
    return tOpcoes(`${namespace}.${valor}`)
  }

  const [lista, setLista] = useState<ImagemDidatica[]>([])
  const [imagem, setImagem] = useState<ImagemDidatica | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [series, setSeries] = useState<SerieEstudo[]>([])
  const [carregandoSeries, setCarregandoSeries] = useState(false)
  const [indiceSerie, setIndiceSerie] = useState(0)
  // Tela cheia: esta pagina nao tinha essa opcao (diferente do
  // VisualizadorSequencial, que ja tinha) - pedido explicito pra criar.
  // Aplica na COLUNA PRINCIPAL inteira (visualizador + classificacao +
  // marcacao), nao so no iframe, seguindo o mesmo principio ja usado na
  // Curadoria: em tela cheia continua dando pra ver as informacoes da
  // imagem, nao so o OHIF sozinho.
  const colunaPrincipalRef = useRef<HTMLDivElement>(null)
  const [telaCheia, setTelaCheia] = useState(false)
  // Visor (C-1, 17/12/2026): no 2D abre direto no visor NATIVO (Cornerstone);
  // o volumetrico (TC/RM) continua no OHIF, que o nativo 2D nao exibe.
  // `nativoManual` guarda a escolha do usuario no alternador; enquanto for
  // null, segue o padrao (nativo no 2D). O OHIF continua a um clique.
  const [nativoManual, setNativoManual] = useState<boolean | null>(null)

  useEffect(() => {
    function aoMudarTelaCheia() {
      setTelaCheia(document.fullscreenElement === colunaPrincipalRef.current)
    }
    document.addEventListener('fullscreenchange', aoMudarTelaCheia)
    return () => document.removeEventListener('fullscreenchange', aoMudarTelaCheia)
  }, [])

  async function alternarTelaCheia() {
    if (!colunaPrincipalRef.current) return
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await colunaPrincipalRef.current.requestFullscreen()
      }
    } catch {
      // navegador pode negar (ex.: sem interacao do usuario) - ignora
    }
  }

  // sessao (Fase 3e): 401 -> login; sem conexao -> aviso + Tentar de novo.
  // A imagem e as series so sao buscadas depois que o servidor confirma a
  // sessao, e de novo a cada troca de imagem (curationId), como antes.
  const [sessaoConfirmada, setSessaoConfirmada] = useState(false)
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao(() => setSessaoConfirmada(true))
  useEffect(() => {
    if (!sessaoConfirmada) return
    void buscarImagem()
    void buscarSeries()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessaoConfirmada, curationId])

  async function buscarSeries() {
    setCarregandoSeries(true)
    setSeries([])
    setIndiceSerie(0)
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${curationId}/series`, {
        credentials: 'include',
      })
      if (!resposta.ok) return
      const dados = await resposta.json()
      setSeries(dados.series ?? [])
    } catch {
      // coluna de series so fica vazia
    } finally {
      setCarregandoSeries(false)
    }
  }

  async function buscarImagem() {
    setCarregando(true)
    setErro('')
    try {
      // Nao existe endpoint de busca por id unico neste conjunto publico -
      // reaproveitamos /search e localizamos o item pelo curation_id na
      // resposta. A mesma lista alimenta a navegacao "Caso anterior / Proximo".
      // Levamos os MESMOS filtros da busca de origem (vindos na URL), para a
      // lista ser so o conjunto filtrado ("Caso X de N" correto). Sem filtros
      // (acesso direto), cai no comportamento antigo: a lista inteira.
      const prefixoFiltros = filtrosQuery ? `${filtrosQuery}&` : ''
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search?${prefixoFiltros}limit=200`, {
        credentials: 'include',
      })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErro(t('erroCarregar'))
        return
      }
      const dados = await resposta.json()
      const itens: ImagemDidatica[] = dados.itens ?? []
      setLista(itens)
      const encontrada = itens.find((item) => item.curation_id === curationId)
      if (!encontrada) {
        setErro(t('erroNaoEncontrada'))
        return
      }
      setImagem(encontrada)
    } catch {
      setErro(t('erroCarregar'))
    } finally {
      setCarregando(false)
    }
  }

  const indiceAtual = lista.findIndex((item) => item.curation_id === curationId)
  const posicaoAtual = indiceAtual >= 0 ? indiceAtual + 1 : null
  const podeAnterior = indiceAtual > 0
  const podeProxima = indiceAtual >= 0 && indiceAtual < lista.length - 1

  function irPara(indice: number) {
    const alvo = lista[indice]
    // leva os mesmos filtros adiante, para a navegacao seguir no conjunto filtrado
    if (alvo) router.push(`/visualizar/${alvo.curation_id}${filtrosQuery ? `?${filtrosQuery}` : ''}`)
  }

  // Anexa o SeriesInstanceUID da serie selecionada na coluna de series ao
  // link do OHIF - mesmo padrao ja usado no VisualizadorSequencial e na
  // Curadoria.
  const serieSelecionada = series[indiceSerie] ?? null
  const viewerUrlComSerie =
    imagem?.viewer_url && serieSelecionada
      ? `${imagem.viewer_url}&SeriesInstanceUIDs=${serieSelecionada.series_instance_uid}`
      : imagem?.viewer_url ?? null
  // visor nativo: o estudo vem de dentro do viewer_url; a serie e a selecionada
  const estudoNativo = estudoDaUrl(imagem?.viewer_url ?? null)
  const serieNativo = serieSelecionada?.series_instance_uid ?? null
  // 21/12/2026 (C-1, convergência OHIF->Nativo): o visor Nativo agora também
  // exibe o VOLUMÉTRICO (TC/RM) — passa os cortes com a barra de rolagem. Antes
  // o volumétrico forçava o OHIF; agora o Nativo é o padrão também nele. O OHIF
  // segue a um clique (alternador) e na Estação há o 3D completo.
  const podeNativo = !!estudoNativo && !!imagem
  const nativo = nativoManual ?? podeNativo

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  // antes de o servidor confirmar a sessao, nada restrito (anexos, edicao) e
  // montado nem pedido ao servidor (Fase 3e: antes, os anexos eram pedidos ja ao abrir)
  if (!sessaoConfirmada) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }
  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />

      {/* min-w-0 + espacos menores: no celular a pagina cabe na largura da tela (Fase 2, 10/11/2026) */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />

        <main className="flex flex-1 flex-col overflow-y-auto p-3 sm:p-6">
          <div className="mb-4">
            <h1 className="titulo-pagina tela-entra">
              {t('tituloPrefixo')} <span className="text-brand dark:text-brand-300">{t('tituloDestaque')}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {t('subtitulo')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <BotaoEditarCuradoria curationId={curationId} />
              <BotaoPrepararAula curationId={curationId} />
              <BotaoAnexosImagem key={curationId} curationId={curationId} />
            </div>
          </div>

          {!carregando && !erro && imagem && (
            <NavegacaoCasos
              posicaoAtual={posicaoAtual}
              total={lista.length}
              podeAnterior={podeAnterior}
              podeProxima={podeProxima}
              onAnterior={() => irPara(indiceAtual - 1)}
              onProxima={() => irPara(indiceAtual + 1)}
              onVoltar={() => router.push(`/pesquisa${filtrosQuery ? `?${filtrosQuery}` : ''}`)}
            />
          )}

          {carregando ? (
            <div className="flex flex-1 items-center justify-center text-slate-400">
              {tComum('carregando')}
            </div>
          ) : erro ? (
            <div className="flex flex-1 items-center justify-center text-center text-slate-500">
              {erro}
            </div>
          ) : imagem ? (
            <>
              {/* overflow-x-auto: com as duas colunas de navegacao + o
                  painel de informacoes, o visualizador precisa de uma
                  largura minima garantida pra imagem nao ficar pequena -
                  em telas mais estreitas a linha toda rola na horizontal
                  em vez de espremer o visualizador. */}
              {/* 18/12: lado a lado so a partir de xl (>=1280px); abaixo disso
                  empilha em 1 coluna, senao o visualizador (min 480px) + a
                  ficha estouravam a largura e cortavam a direita (auditoria #3) */}
              <div className="flex flex-1 flex-col gap-4 overflow-x-auto xl:flex-row xl:items-start">
                {/* COLUNA - Exames encontrados na pesquisa (clicar abre
                    outro exame, alem dos botoes Caso anterior/Proximo). */}
                <ColunaEstudos
                  itens={lista}
                  indiceAtual={indiceAtual}
                  onSelecionar={irPara}
                  carregando={carregando}
                />

                {/* COLUNA - Series do estudo aberto. */}
                <ColunaSeries
                  series={series}
                  indiceAtual={indiceSerie}
                  onSelecionar={setIndiceSerie}
                  carregando={carregandoSeries}
                />

                {/* COLUNA PRINCIPAL - visualizador ocupando o maximo de
                    espaco possivel, com uma faixa compacta (no maximo 3
                    linhas) de classificacao logo abaixo. Tambem e o
                    elemento que vira tela cheia (Fullscreen API so mostra
                    o elemento pedido, escondendo tudo fora dele) - assim
                    da pra ver a imagem grande E a classificacao/marcacao
                    sem sair do modo tela cheia. */}
                <div
                  ref={colunaPrincipalRef}
                  className={`flex w-full min-w-0 flex-1 flex-col bg-base sm:min-w-[480px] ${telaCheia ? 'p-4' : ''}`}
                >
                  <section className="flex min-h-[78vh] flex-col overflow-hidden rounded-2xl border border-base-border bg-base-surface">
                    <div className="flex items-center justify-between border-b border-base-border px-4 py-3">
                      <div className="flex items-center gap-3">
                        {/* Em tela cheia, so esta coluna fica visivel (Fullscreen
                            API esconde a Topbar, onde a logo normalmente aparece) -
                            por isso ela e repetida aqui, so o icone, pra nao brigar
                            de espaco com o chip de tipo de radiografia. */}
                        <Logo variante="icone" />
                        <ChipList itens={[rotular(OPCOES_TIPO_RADIOGRAFIA, imagem.tipo_radiografia, 'tipoRadiografia')]} tom="marca" />
                        {/* 15/12/2026: selo "so metadados" - curadoria so por
                            anonimizacao + regiao, sem achados curados */}
                        {imagem.modo_curadoria === 'metadados' && (
                          <span
                            className="rounded-full bg-amber-500/85 px-2 py-0.5 text-[11px] font-semibold text-white"
                            title={tPesquisa('seloMetadadosAjuda')}
                          >
                            {tPesquisa('seloMetadados')}
                          </span>
                        )}
                      </div>
                      {podeNativo && (
                        <button
                          type="button"
                          onClick={() => setNativoManual(!nativo)}
                          aria-pressed={nativo}
                          title={nativo ? tVisualizador('usarOhif') : tVisualizador('usarNativo')}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                            nativo
                              ? 'border-sky-400 bg-sky-500 text-white'
                              : 'border-sky-400/60 bg-sky-400/15 text-sky-200 hover:bg-sky-400/25'
                          }`}
                        >
                          {nativo ? tVisualizador('ohifRotulo') : tVisualizador('nativoRotulo')}
                          {!nativo && (
                            <span className="rounded-sm bg-sky-400/30 px-1 text-[10px] uppercase">{tVisualizador('beta')}</span>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={alternarTelaCheia}
                        aria-label={telaCheia ? tVisualizador('sairTelaCheia') : tVisualizador('abrirTelaCheia')}
                        title={telaCheia ? tVisualizador('sairTelaCheia') : tVisualizador('abrirTelaCheia')}
                        className="flex items-center gap-1.5 rounded-full border border-base-border bg-base-surface2 px-3 py-1.5 text-xs text-slate-300 hover:border-brand hover:text-brand-300"
                      >
                        {telaCheia ? (
                          <>
                            <span aria-hidden="true">⤡</span> {tVisualizador('sairTelaCheia')}
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true">⛶</span> {tVisualizador('telaCheia')}
                          </>
                        )}
                      </button>
                    </div>
                    {nativo && podeNativo ? (
                      <div className="w-full flex-1">
                        {/* 18/12 (auditoria #1): ALTURA DEFINIDA no visor nativo.
                            O h-full/min-h-[78vh] "desabava" para 0 aqui (altura
                            percentual dentro de um item flex nao resolve), e a
                            imagem decodificava mas ficava preta por nao ter
                            espaco vertical. Em tela cheia a <section> ja tem
                            altura definida, entao h-full volta a valer. */}
                        <VisualizadorNativo2D
                          key={`nativo-${imagem.curation_id}-${serieNativo ?? 'auto'}`}
                          estudo={estudoNativo!}
                          serie={serieNativo}
                          className={telaCheia ? 'h-full w-full' : 'h-[78vh] w-full'}
                        />
                      </div>
                    ) : viewerUrlComSerie ? (
                      <iframe
                        key={imagem.curation_id}
                        src={viewerUrlComSerie}
                        title={tVisualizador('ohifTitulo')}
                        className="h-full min-h-[78vh] w-full flex-1 border-0"
                      />
                    ) : (
                      <div className="flex flex-1 items-center justify-center p-8 text-center text-slate-500">
                        {t('imagemIndisponivel')}
                      </div>
                    )}
                  </section>

                  <BarraClassificacao
                    tipo={rotular(OPCOES_TIPO_RADIOGRAFIA, imagem.tipo_radiografia, 'tipoRadiografia')}
                    qualidade={rotular(OPCOES_QUALIDADE_TECNICA, imagem.qualidade_tecnica, 'qualidadeTecnica')}
                    dentes={imagem.dentes}
                    alteracoesObservadas={imagem.alteracoes_observadas}
                    achadosDetalhe={imagem.achados_detalhe}
                    descricaoDidatica={imagem.descricao_didatica}
                    errosTecnicos={imagem.erros_tecnicos}
                    achadoPrincipal={imagem.achado_principal}
                  />

                  <MarcacaoAchado
                    curationId={imagem.curation_id}
                    marcacoes={imagem.marcacoes}
                  />

                  {/* tomografia (24/11/2026): as lesoes marcadas nos cortes,
                      com regua e angulo; some sozinho se nao for tomografia */}
                  <LeituraTomografia key={`tc-${imagem.curation_id}`} curationId={imagem.curation_id} marcacoes={imagem.marcacoes} medidas={imagem.medidas ?? []} />
                  <ReconstrucoesTomografia key={`rec-${imagem.curation_id}`} curationId={imagem.curation_id} />
                </div>
              </div>

              <footer className="mt-4 rounded-lg border border-amber-700/40 bg-amber-500/10 px-4 py-3 text-center text-xs text-amber-300">
                {t('avisoRodape')}
              </footer>
            </>
          ) : null}
        </main>
      </div>
    </div>
  )
}
