'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import NavegadorDescritores, { OutrosIdiomas } from '../../components/vocabulario/NavegadorDescritores'
import {
  IDIOMAS_SITE,
  idiomaSite,
  nomeNoIdioma,
  nomeSoNoIdioma,
  ordenarPorNome,
  paraProcurar,
  sinonimosNoIdioma,
  type SinonimoComIdioma,
} from '../../lib/termosPorIdioma'

// VOCABULARIO CONTROLADO (evolutivo, sempre com uma pessoa aprovando):
// 1. "Termos livres mais usados": textos do "Outro" que se repetem;
// 2. "Promover a termo oficial" (com codigo DeCS opcional e sinonimos);
// 3. conferir as fichas antigas que tem o texto e ligar ao termo;
// 4. o termo vira filtro na Pesquisa avancada e e reconhecido na curadoria
//    por voz. Ver backend/app/modules/vocabulario_router.py.

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['administrador', 'curador']
const CATEGORIAS = ['achado', 'alteracao', 'outro'] as const

interface TermoLivre {
  texto: string
  normalizado: string
  quantidade_fichas: number
}
interface Termo {
  id: number
  termo: string
  categoria: string
  codigo_decs: string | null
  /** 22/11/2026 (B14): definicao mostrada no "?" das marcacoes, com a fonte */
  definicao?: string | null
  definicao_fonte?: string | null
  ativo: boolean
  /** aparece nas opcoes da Pesquisa avancada (08/11/2026) */
  na_busca?: boolean
  /** aparece como opcao nas proximas curadorias (08/11/2026) */
  nas_curadorias?: boolean
  sinonimos: SinonimoComIdioma[]
  /** 07/12/2026: nome do termo em en/es/fr (o portugues e o proprio termo) */
  nomes?: Record<string, string>
  quantidade_fichas: number
  /** ligadas que ja estao aprovadas (com imagem ativa) */
  quantidade_aprovadas?: number
  /** imagens que a busca por este termo devolve (mesma regra da Pesquisa) */
  quantidade_na_busca?: number
}
interface Candidata {
  curation_id: number
  status: string
  tipo_radiografia: string | null
  trecho: string
}

/** resposta da API depois de editar: guarda os numeros e os nomes que ela nao traz */
function juntar(antes: Termo, depois: Termo): Termo {
  return {
    ...antes,
    ...depois,
    nomes: depois.nomes ?? antes.nomes,
    quantidade_aprovadas: depois.quantidade_aprovadas ?? antes.quantidade_aprovadas,
    quantidade_na_busca: depois.quantidade_na_busca ?? antes.quantidade_na_busca,
  }
}

async function lerErro(r: Response, padrao: string) {
  try {
    const dados = await r.json()
    if (typeof dados?.detail === 'string') return dados.detail
  } catch {
    // sem corpo legivel
  }
  return padrao
}


export default function VocabularioPage() {
  const router = useRouter()
  const t = useTranslations('Vocabulario')
  const tComum = useTranslations('Comum')
  const tNav = useTranslations('NavegadorDescritores')
  const idioma = idiomaSite(useLocale())
  const [carregando, setCarregando] = useState(true)
  const [livres, setLivres] = useState<TermoLivre[]>([])
  const [termos, setTermos] = useState<Termo[]>([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  // formulario de promover (aberto para um texto livre ou "novo termo")
  const [promovendo, setPromovendo] = useState<{ termo: string; categoria: string; decs: string; sinonimos: string } | null>(null)
  // caixa "acrescentar sinonimo", por termo e idioma ("12:en")
  const [novoSinonimo, setNovoSinonimo] = useState<Record<string, string>>({})
  const [conferindo, setConferindo] = useState<{ termo: Termo; itens: Candidata[]; marcadas: number[] } | null>(null)
  // definicao sendo escrita, por termo
  const [definindo, setDefinindo] = useState<Record<number, { definicao: string; fonte: string }>>({})

  // BUG-20 (relatorio de 06/12/2026): a lista desenhava TODOS os termos de uma
  // vez (mais de 1.600 botoes). 07/12/2026 (pedido do Luciano): agora mostra
  // UM termo por vez, em ordem alfabetica no idioma do site, com setas para o
  // anterior e o seguinte e uma caixa para achar um termo especifico.
  const [filtro, setFiltro] = useState('')
  const [posicao, setPosicao] = useState(0)
  const [irParaId, setIrParaId] = useState<number | null>(null)
  const nomeTela = (x: Termo) => nomeNoIdioma(x, idioma).nome
  const ordenados = useMemo(() => ordenarPorNome(termos, idioma, nomeTela), [termos, idioma]) // eslint-disable-line react-hooks/exhaustive-deps
  const filtrados = useMemo(() => {
    const alvo = paraProcurar(filtro)
    if (!alvo) return ordenados
    return ordenados.filter(
      (x) =>
        paraProcurar(nomeTela(x)).includes(alvo) ||
        paraProcurar(x.termo).includes(alvo) ||
        Object.values(x.nomes ?? {}).some((n) => paraProcurar(n).includes(alvo)) ||
        (x.codigo_decs ?? '').toLowerCase().includes(alvo) ||
        x.sinonimos.some((sn) => paraProcurar(sn.sinonimo).includes(alvo)),
    )
  }, [ordenados, filtro]) // eslint-disable-line react-hooks/exhaustive-deps
  const posicaoValida = Math.min(posicao, Math.max(0, filtrados.length - 1))
  const atual: Termo | undefined = filtrados[posicaoValida]
  const aVista = useMemo(() => (atual ? [atual] : []), [atual])
  // termo recem-criado: o navegador vai ate ele
  useEffect(() => {
    if (irParaId === null) return
    const i = filtrados.findIndex((x) => x.id === irParaId)
    if (i >= 0) {
      setPosicao(i)
      setIrParaId(null)
    }
  }, [filtrados, irParaId])
  // "quantas a busca devolve": pedido so para os termos a vista que ainda nao tem o numero
  const pedindo = useRef(new Set<number>())
  useEffect(() => {
    const faltam = aVista.filter((x) => x.quantidade_na_busca === undefined && !pedindo.current.has(x.id)).map((x) => x.id)
    if (!faltam.length) return
    faltam.forEach((id) => pedindo.current.add(id))
    void fetch(`${API}/vocabulario/contagem-busca?ids=${faltam.join(',')}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { contagens?: Record<string, number> } | null) => {
        const contagens = d?.contagens
        if (!contagens) return
        setTermos((lista) => lista.map((x) => (contagens[String(x.id)] === undefined ? x : { ...x, quantidade_na_busca: contagens[String(x.id)] })))
      })
      .catch(() => {})
      .finally(() => faltam.forEach((id) => pedindo.current.delete(id)))
  }, [aVista])

  // sessao (Fase 3e): 401 -> login; sem conexao -> aviso + Tentar de novo
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/vocabulario')
      return
    }
    void carregar()
  })

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [rLivres, rTermos] = await Promise.all([
        fetch(`${API}/vocabulario/termos-livres`, { credentials: 'include' }),
        // BUG-20 (06/12/2026): sem "quantas a busca devolve" (era o que levava ~19 s);
        // esse numero vem depois, so dos termos a vista (efeito abaixo)
        // 07/12/2026: com os nomes do termo em en/es/fr (a tela mostra so o idioma do site)
        fetch(`${API}/vocabulario?incluir_inativos=true&com_contagem_busca=true&sem_contagem_na_busca=true&com_nomes=true`, { credentials: 'include' }),
      ])
      if (!rLivres.ok || !rTermos.ok) {
        setErro(t('erroCarregar'))
        return
      }
      setLivres((await rLivres.json()).itens ?? [])
      setTermos((await rTermos.json()).termos ?? [])
    } catch {
      setErro(t('erroCarregar'))
    } finally {
      setCarregando(false)
    }
  }

  function mostrarAviso(texto: string) {
    setAviso(texto)
    setTimeout(() => setAviso(''), 4000)
  }

  async function promover() {
    if (!promovendo) return
    setErro('')
    const r = await fetchOuNulo(`${API}/vocabulario/termos`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        termo: promovendo.termo,
        categoria: promovendo.categoria,
        codigo_decs: promovendo.decs || null,
        sinonimos: promovendo.sinonimos
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return
    }
    const termo: Termo = await r.json()
    setPromovendo(null)
    mostrarAviso(t('termoCriado', { termo: termo.termo }))
    setFiltro('')
    setIrParaId(termo.id)
    await carregar()
    void abrirConferencia(termo)
  }

  async function editar(
    termo: Termo,
    dados: Partial<{ ativo: boolean; categoria: string; codigo_decs: string; na_busca: boolean; nas_curadorias: boolean; definicao: string; definicao_fonte: string }>,
  ): Promise<boolean> {
    const r = await fetchOuNulo(`${API}/vocabulario/termos/${termo.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
    })
    if (!r) {
      setErro(tComum('semConexao'))
      return false
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return false
    }
    const atualizado: Termo = await r.json()
    setTermos((lista) => lista.map((x) => (x.id === atualizado.id ? juntar(x, atualizado) : x)))
    return true
  }

  async function salvarDefinicao(termo: Termo, dados: { definicao: string; definicao_fonte?: string }) {
    if (await editar(termo, dados)) {
      setDefinindo(({ [termo.id]: _feito, ...resto }) => resto)
    }
  }

  async function adicionarSinonimo(termo: Termo, idiomaSinonimo: string = idioma) {
    const chave = `${termo.id}:${idiomaSinonimo}`
    const valor = (novoSinonimo[chave] ?? '').trim()
    if (!valor) return
    const r = await fetchOuNulo(`${API}/vocabulario/termos/${termo.id}/sinonimos`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sinonimo: valor, idioma: idiomaSinonimo }),
    })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return
    }
    const atualizado: Termo = await r.json()
    setTermos((lista) => lista.map((x) => (x.id === atualizado.id ? juntar(x, atualizado) : x)))
    setNovoSinonimo((m) => ({ ...m, [chave]: '' }))
    // o sinonimo pode ter saido da lista de termos livres
    fetch(`${API}/vocabulario/termos-livres`, { credentials: 'include' })
      .then((x) => (x.ok ? x.json() : null))
      .then((d) => d && setLivres(d.itens ?? []))
      .catch(() => {})
  }

  async function removerSinonimo(termo: Termo, sinonimoId: number) {
    const r = await fetchOuNulo(`${API}/vocabulario/sinonimos/${sinonimoId}`, { method: 'DELETE', credentials: 'include' })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return
    }
    setTermos((lista) =>
      lista.map((x) => (x.id === termo.id ? { ...x, sinonimos: x.sinonimos.filter((s) => s.id !== sinonimoId) } : x))
    )
  }

  async function abrirConferencia(termo: Termo) {
    setErro('')
    const r = await fetchOuNulo(`${API}/vocabulario/termos/${termo.id}/candidatas`, { credentials: 'include' })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroCarregar')))
      return
    }
    const dados = await r.json()
    const itens: Candidata[] = dados.itens ?? []
    setConferindo({ termo, itens, marcadas: itens.map((i) => i.curation_id) })
  }

  async function vincular() {
    if (!conferindo || conferindo.marcadas.length === 0) return
    const r = await fetchOuNulo(`${API}/vocabulario/termos/${conferindo.termo.id}/vincular`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ curation_ids: conferindo.marcadas }),
    })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return
    }
    const dados = await r.json()
    mostrarAviso(dados.mensagem ?? '')
    setConferindo(null)
    void carregar()
  }

  const caixa = 'rounded-2xl border border-base-border bg-base-surface p-5'
  const entrada =
    'w-full rounded-lg border border-teal-500/40 bg-teal-100/70 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand dark:bg-teal-600/20'
  const botao = 'rounded-lg border border-base-border px-3 py-1.5 text-sm text-slate-200 hover:border-brand hover:text-brand-300'
  const botaoPrincipal = 'rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50'

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (carregando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-6 overflow-y-auto p-6">
          <div>
            <h1 className="titulo-pagina tela-entra">
              {t('tituloPrefixo')} <span className="text-teal-600 dark:text-teal-300">{t('tituloDestaque')}</span>
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('subtitulo')}</p>
            {/* DeCS F5 (07/12/2026): conferencia das ligacoes ao DeCS e a fonte oficial */}
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <Link href="/vocabulario/ligacoes" className="text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('abrirLigacoesDecs')}
              </Link>
              <Link href="/integracoes/terminologias" className="text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('abrirTerminologias')}
              </Link>
              <Link href="/vocabulario/revisao-independente" className="text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('abrirRevisaoIndependente')}
              </Link>
            </p>
          </div>

          {erro && (
            <p className="text-sm text-red-400" role="alert">
              {erro}
            </p>
          )}
          {aviso && <p className="text-sm text-emerald-400">{aviso}</p>}

          {/* FORMULARIO: promover a termo oficial */}
          {promovendo && (
            <section className={`${caixa} border-teal-400/50`}>
              <h2 className="mb-3 text-sm font-semibold text-ink">{t('promoverTitulo')}</h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs text-slate-400">
                  {t('campoTermo')}
                  <input className={`${entrada} mt-1`} value={promovendo.termo} maxLength={150} onChange={(e) => setPromovendo({ ...promovendo, termo: e.target.value })} />
                </label>
                <label className="text-xs text-slate-400">
                  {t('campoCategoria')}
                  <select className={`${entrada} mt-1`} value={promovendo.categoria} onChange={(e) => setPromovendo({ ...promovendo, categoria: e.target.value })}>
                    {CATEGORIAS.map((c) => (
                      <option key={c} value={c} className="bg-white text-slate-900">
                        {t(`categorias.${c}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-400">
                  {t('campoDecs')}{' '}
                  <a href="https://decs.bvsalud.org/" target="_blank" rel="noopener noreferrer" className="text-teal-300 underline">
                    DeCS
                  </a>
                  <input className={`${entrada} mt-1`} value={promovendo.decs} maxLength={30} placeholder="D000000" onChange={(e) => setPromovendo({ ...promovendo, decs: e.target.value })} />
                </label>
                <label className="text-xs text-slate-400">
                  {t('campoSinonimos')}
                  <input className={`${entrada} mt-1`} value={promovendo.sinonimos} placeholder={t('placeholderSinonimos')} onChange={(e) => setPromovendo({ ...promovendo, sinonimos: e.target.value })} />
                </label>
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" className={botaoPrincipal} disabled={promovendo.termo.trim().length < 2} onClick={promover}>
                  {t('promoverConfirmar')}
                </button>
                <button type="button" className={botao} onClick={() => setPromovendo(null)}>
                  {t('cancelar')}
                </button>
              </div>
            </section>
          )}

          {/* CONFERENCIA: fichas candidatas a ligar ao termo */}
          {conferindo && (
            <section className={`${caixa} border-amber-300/50`}>
              <h2 className="text-sm font-semibold text-ink">{t('conferirTitulo', { termo: conferindo.termo.termo })}</h2>
              <p className="mb-3 mt-0.5 text-xs text-slate-400">{t('conferirAjuda')}</p>
              {conferindo.itens.length === 0 ? (
                <p className="text-sm text-slate-400">{t('semCandidatas')}</p>
              ) : (
                <ul className="max-h-80 space-y-1 overflow-y-auto">
                  {conferindo.itens.map((c) => (
                    <li key={c.curation_id} className="flex items-start gap-2 rounded-sm px-2 py-1 hover:bg-white/5">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-brand"
                        checked={conferindo.marcadas.includes(c.curation_id)}
                        onChange={() =>
                          setConferindo({
                            ...conferindo,
                            marcadas: conferindo.marcadas.includes(c.curation_id)
                              ? conferindo.marcadas.filter((x) => x !== c.curation_id)
                              : [...conferindo.marcadas, c.curation_id],
                          })
                        }
                        aria-label={t('fichaN', { numero: c.curation_id })}
                      />
                      <span className="text-sm text-ink">
                        <span className="font-semibold">{t('fichaN', { numero: c.curation_id })}</span>
                        <span className="text-slate-500"> · {c.status}</span>
                        <span className="block text-xs text-slate-400">“{c.trecho}”</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex gap-2">
                <button type="button" className={botaoPrincipal} disabled={conferindo.marcadas.length === 0} onClick={vincular}>
                  {t('vincularSelecionadas', { quantidade: conferindo.marcadas.length })}
                </button>
                <button type="button" className={botao} onClick={() => setConferindo(null)}>
                  {t('fechar')}
                </button>
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* TERMOS LIVRES */}
            <section className={caixa}>
              <h2 className="text-sm font-semibold text-ink">{t('livresTitulo')}</h2>
              <p className="mb-3 mt-0.5 text-xs text-slate-400">{t('livresAjuda')}</p>
              {livres.length === 0 ? (
                <p className="text-sm text-slate-500">{t('livresVazio')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500">
                      <th className="pb-1 font-medium">{t('colunaTexto')}</th>
                      <th className="pb-1 text-right font-medium">{t('colunaFichas')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {livres.map((l) => (
                      <tr key={l.normalizado} className="border-t border-white/5">
                        <td className="py-1.5 text-ink">{l.texto}</td>
                        <td className="py-1.5 text-right tabular-nums text-slate-300">{l.quantidade_fichas}</td>
                        <td className="py-1.5 pl-3 text-right">
                          <button
                            type="button"
                            className="whitespace-nowrap rounded-md border border-teal-400/40 px-2 py-0.5 text-xs text-teal-200 hover:bg-teal-400/10"
                            onClick={() => {
                              setPromovendo({ termo: l.texto, categoria: 'achado', decs: '', sinonimos: '' })
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }}
                          >
                            {t('promover')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* TERMOS OFICIAIS */}
            <section className={caixa}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">{t('oficiaisTitulo')}</h2>
                  <p className="mb-3 mt-0.5 text-xs text-slate-400">{t('oficiaisAjuda')}</p>
                </div>
                <button
                  type="button"
                  className={botao}
                  onClick={() => {
                    setPromovendo({ termo: '', categoria: 'achado', decs: '', sinonimos: '' })
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                >
                  + {t('novoTermo')}
                </button>
              </div>
              {termos.length === 0 ? (
                <p className="text-sm text-slate-500">{t('oficiaisVazio')}</p>
              ) : (
                <NavegadorDescritores
                  total={filtrados.length}
                  posicao={posicaoValida}
                  onIr={setPosicao}
                  busca={filtro}
                  onBusca={(texto) => {
                    setFiltro(texto)
                    setPosicao(0)
                  }}
                  vazio={t('filtroVazio')}
                >
                  {atual && (() => {
                    const termo = atual
                    const nome = nomeNoIdioma(termo, idioma)
                    const sinonimosTela = sinonimosNoIdioma(termo.sinonimos, idioma)
                    const caixaSinonimo = (idiomaSinonimo: string, pequena = false) => {
                      const chave = `${termo.id}:${idiomaSinonimo}`
                      return (
                        <input
                          className={`rounded-full border border-white/15 bg-transparent px-2 py-0.5 text-xs text-ink outline-hidden focus:border-teal-300 ${pequena ? 'mt-1 w-48' : 'w-44'}`}
                          placeholder={t('adicionarSinonimo')}
                          lang={idiomaSinonimo}
                          // BUG-24 (06/12/2026): leitor de tela nao le "placeholder" como rotulo
                          aria-label={tNav('adicionarSinonimoEm', { termo: termo.termo, idioma: tNav(`idiomas.${idiomaSinonimo}`) })}
                          value={novoSinonimo[chave] ?? ''}
                          onChange={(e) => setNovoSinonimo((m) => ({ ...m, [chave]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void adicionarSinonimo(termo, idiomaSinonimo)
                          }}
                        />
                      )
                    }
                    const chipSinonimo = (s: SinonimoComIdioma) => (
                      <span key={s.id} className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-xs text-slate-200">
                        {s.sinonimo}
                        <button type="button" onClick={() => removerSinonimo(termo, s.id)} className="text-slate-500 hover:text-red-400" aria-label={t('removerSinonimo')}>
                          ✕
                        </button>
                      </span>
                    )
                    return (
                    <article key={termo.id} className={`rounded-xl border border-white/10 p-3 ${termo.ativo ? '' : 'opacity-60'}`} data-teste="termo-atual">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-ink" lang={nome.traduzido ? idioma : 'pt'}>{nome.nome}</h3>
                        {!nome.traduzido && (
                          <span className="rounded-full border border-amber-400/50 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-200">
                            {tNav('semNomeNoIdioma', { idioma: tNav(`idiomas.${idioma}`) })}
                          </span>
                        )}
                        <span className="rounded-full bg-teal-400/10 px-2 py-0.5 text-[11px] text-teal-200">{t(`categorias.${termo.categoria}`)}</span>
                        {termo.codigo_decs && <span className="text-[11px] text-slate-400">DeCS {termo.codigo_decs}</span>}
                        <span className="ml-auto text-right text-xs text-slate-400">
                          {/* mesmo numero da Pesquisa avancada + as ligadas (01/11/2026) */}
                          {t('fichasLigadas', { quantidade: termo.quantidade_fichas })}
                          {' · '}
                          {t('aprovadas', { quantidade: termo.quantidade_aprovadas ?? 0 })}
                          {' · '}
                          <span className="font-semibold text-ink">{termo.quantidade_na_busca === undefined ? '…' : t('naBusca', { quantidade: termo.quantidade_na_busca })}</span>
                        </span>
                      </div>
                      {termo.quantidade_fichas > (termo.quantidade_aprovadas ?? termo.quantidade_fichas) && (
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300" role="note">
                          {t('ligadasNaoAprovadas', { quantidade: termo.quantidade_fichas - (termo.quantidade_aprovadas ?? 0) })}
                        </p>
                      )}
                      {(termo.quantidade_na_busca ?? 0) > (termo.quantidade_aprovadas ?? 0) && (
                        <p className="mt-1 text-xs text-slate-500" role="note">
                          {t('buscaPorTexto', { quantidade: (termo.quantidade_na_busca ?? 0) - (termo.quantidade_aprovadas ?? 0) })}
                        </p>
                      )}
                      {/* 07/12/2026: so os sinonimos do idioma do site */}
                      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tNav('sinonimosEm', { idioma: tNav(`idiomas.${idioma}`) })}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5" lang={idioma} data-teste="sinonimos-idioma">
                        {sinonimosTela.map(chipSinonimo)}
                        {sinonimosTela.length === 0 && <span className="text-xs text-slate-500">{tNav('semSinonimos')}</span>}
                        {caixaSinonimo(idioma)}
                      </div>
                      <OutrosIdiomas
                        idiomaAtual={idioma}
                        entradas={IDIOMAS_SITE.map((i) => ({
                          idioma: i,
                          nome: nomeSoNoIdioma(termo, i),
                          sinonimos: [],
                          extra: (
                            <span className="mt-1 flex flex-wrap items-center gap-1.5">
                              {sinonimosNoIdioma(termo.sinonimos, i).map(chipSinonimo)}
                              {caixaSinonimo(i, true)}
                            </span>
                          ),
                        }))}
                      />
                      {/* 22/11/2026 (B14): definicao do achado, com a fonte -
                          aparece no "?" das marcacoes do visualizador */}
                      <div className="mt-2 rounded-lg border border-white/10 bg-white/[0.02] p-2 text-xs">
                        {definindo[termo.id] ? (
                          <div className="space-y-1.5">
                            <label className="block text-slate-400">
                              {t('definicao.campo')}
                              <textarea
                                value={definindo[termo.id].definicao}
                                onChange={(e) => setDefinindo((m) => ({ ...m, [termo.id]: { ...m[termo.id], definicao: e.target.value } }))}
                                rows={3}
                                maxLength={2000}
                                className="mt-1 w-full rounded-md border border-white/15 bg-transparent px-2 py-1 text-xs text-ink outline-hidden focus:border-teal-300"
                              />
                            </label>
                            <label className="block text-slate-400">
                              {t('definicao.fonte')}
                              <input
                                value={definindo[termo.id].fonte}
                                onChange={(e) => setDefinindo((m) => ({ ...m, [termo.id]: { ...m[termo.id], fonte: e.target.value } }))}
                                maxLength={300}
                                placeholder={t('definicao.fonteDica')}
                                className="mt-1 w-full rounded-md border border-white/15 bg-transparent px-2 py-1 text-xs text-ink outline-hidden focus:border-teal-300"
                              />
                            </label>
                            <p className="text-[11px] text-slate-500">{t('definicao.direitos')}</p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className={`${botao} disabled:opacity-50`}
                                disabled={!definindo[termo.id].definicao.trim() || !definindo[termo.id].fonte.trim()}
                                onClick={() =>
                                  void salvarDefinicao(termo, {
                                    definicao: definindo[termo.id].definicao.trim(),
                                    definicao_fonte: definindo[termo.id].fonte.trim(),
                                  })
                                }
                              >
                                {t('definicao.salvar')}
                              </button>
                              {termo.definicao && (
                                <button type="button" className="text-xs text-red-300 hover:underline" onClick={() => void salvarDefinicao(termo, { definicao: '' })}>
                                  {t('definicao.apagar')}
                                </button>
                              )}
                              <button
                                type="button"
                                className="text-xs text-slate-400 hover:underline"
                                onClick={() => setDefinindo(({ [termo.id]: _cancelado, ...resto }) => resto)}
                              >
                                {t('definicao.cancelar')}
                              </button>
                            </div>
                          </div>
                        ) : termo.definicao ? (
                          <div>
                            <p className="whitespace-pre-line text-ink">{termo.definicao}</p>
                            {termo.definicao_fonte && <p className="mt-0.5 text-[11px] text-slate-500">{t('definicao.fonteTexto', { fonte: termo.definicao_fonte })}</p>}
                            <button
                              type="button"
                              className="mt-1 text-xs text-teal-200 hover:underline"
                              onClick={() =>
                                setDefinindo((m) => ({ ...m, [termo.id]: { definicao: termo.definicao ?? '', fonte: termo.definicao_fonte ?? '' } }))
                              }
                            >
                              {t('definicao.editar')}
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-500">{t('definicao.sem')}</span>
                            <button
                              type="button"
                              className="text-xs text-teal-200 hover:underline"
                              onClick={() => setDefinindo((m) => ({ ...m, [termo.id]: { definicao: '', fonte: '' } }))}
                            >
                              {t('definicao.escrever')}
                            </button>
                          </div>
                        )}
                      </div>
                      {/* 08/11/2026: onde o termo aparece como opcao */}
                      <div className="mt-2 flex flex-wrap gap-4 text-xs text-ink-2">
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input type="checkbox" checked={termo.na_busca !== false} onChange={(e) => editar(termo, { na_busca: e.target.checked })} className="h-3.5 w-3.5 accent-teal-400" />
                          {t('opcaoNaBusca')}
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input type="checkbox" checked={termo.nas_curadorias !== false} onChange={(e) => editar(termo, { nas_curadorias: e.target.checked })} className="h-3.5 w-3.5 accent-teal-400" />
                          {t('opcaoNasCuradorias')}
                        </label>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" className="text-xs text-teal-200 hover:underline" onClick={() => abrirConferencia(termo)}>
                          {t('conferirFichas')}
                        </button>
                        <button type="button" className="text-xs text-slate-400 hover:underline" onClick={() => editar(termo, { ativo: !termo.ativo })}>
                          {termo.ativo ? t('desativar') : t('reativar')}
                        </button>
                      </div>
                    </article>
                    )
                  })()}
                </NavegadorDescritores>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}
