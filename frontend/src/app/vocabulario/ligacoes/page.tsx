'use client'

// CURADORIA DAS LIGACOES AO DeCS (DeCS 2026, fase F5 - 07/12/2026).
// O curador (ou a professora, com perfil de curadoria) confere cada ligacao
// "termo do Radix -> descritor do DeCS" criada na fase F3:
//   - escolhe o tipo (igual, proximo, mais amplo, mais especifico, relacionado);
//   - confere e, se preciso, corrige os nomes em ingles, espanhol e frances;
//   - VALIDA (com justificativa opcional) ou REJEITA (a ligacao sai da busca).
// O dado do DeCS nunca muda: so a decisao do Radix, que vai para a auditoria
// com nome e data. API: backend/app/modules/vocabulario_ligacao_router.py.
// Licenca BIR-DIR-317/26: lista paginada (50), so para perfis de curadoria.
// 07/12/2026 (pedido do Luciano): UMA ligacao por vez, em ordem alfabetica no
// idioma do site, com setas (anterior/seguinte), caixa para achar uma ligacao
// e os nomes/sinonimos dos outros idiomas atras do icone de globo.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'
import NavegadorDescritores, { OutrosIdiomas } from '../../../components/vocabulario/NavegadorDescritores'
import { IDIOMAS_SITE, idiomaSite, sinonimosNoIdioma, type SinonimoComIdioma } from '../../../lib/termosPorIdioma'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['administrador', 'curador', 'suporte']
const PERFIS_ESCRITA = ['administrador', 'curador']
const POR_PAGINA = 50
const TIPOS = ['exactMatch', 'closeMatch', 'broadMatch', 'narrowMatch', 'relatedMatch'] as const
const FILTROS = ['a_conferir', 'nome_diferente', 'validado', 'rejeitado'] as const
type Filtro = (typeof FILTROS)[number]

type Rotulo = { id: number; idioma: string; rotulo: string; origem: string; situacao: string }
type Ligacao = {
  id: number
  termo_id: number
  termo: string
  descritor: string
  nome_oficial: Record<string, string>
  tipo: string
  situacao: string
  justificativa: string | null
  decidido_por: string | null
  decidido_em: string | null
  rotulos: Rotulo[]
  /** 07/12/2026: sinonimos do termo, cada um com o idioma */
  sinonimos?: SinonimoComIdioma[]
}
type Lista = { edicao: string | null; total: number; contagens: Record<string, number>; itens: Ligacao[] }

async function lerErro(r: Response | null, padrao: string) {
  if (!r) return padrao
  try {
    const d = await r.json()
    if (typeof d?.detail === 'string') return d.detail
  } catch {
    // sem corpo legivel
  }
  return padrao
}

export default function LigacoesDecsPage() {
  const router = useRouter()
  const t = useTranslations('LigacoesDecs')
  const tComum = useTranslations('Comum')
  const idioma = idiomaSite(useLocale())
  const [podeEscrever, setPodeEscrever] = useState(false)
  const [pronto, setPronto] = useState(false)
  const [filtro, setFiltro] = useState<Filtro>('a_conferir')
  const [q, setQ] = useState('')
  const [consulta, setConsulta] = useState('')
  const [pagina, setPagina] = useState(0)
  // posicao dentro da pagina carregada (a ligacao que esta na tela)
  const [indice, setIndice] = useState(0)
  const indiceAlvo = useRef(0)
  const [lista, setLista] = useState<Lista | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [selecionada, setSelecionada] = useState<Ligacao | null>(null)
  const [tipo, setTipo] = useState<string>('exactMatch')
  const [justificativa, setJustificativa] = useState('')
  const [nomes, setNomes] = useState<Record<number, string>>({})
  const [salvando, setSalvando] = useState(false)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/vocabulario/ligacoes')
      return
    }
    setPodeEscrever(PERFIS_ESCRITA.includes(sessao.perfil))
    setPronto(true)
  })

  async function carregar() {
    setCarregando(true)
    setErro('')
    const params = new URLSearchParams({ filtro, idioma, skip: String(pagina * POR_PAGINA), limit: String(POR_PAGINA) })
    if (consulta) params.set('q', consulta)
    const r = await fetchOuNulo(`${API}/vocabulario/ligacoes?${params}`, { credentials: 'include' })
    setCarregando(false)
    if (!r?.ok) {
      setErro(await lerErro(r, t('erroCarregar')))
      return
    }
    const d: Lista = await r.json()
    // a pagina ficou vazia (ex.: a ultima "a conferir" foi decidida): volta uma
    if (d.itens.length === 0 && pagina > 0 && d.total > 0) {
      indiceAlvo.current = POR_PAGINA - 1
      setPagina((p) => p - 1)
      return
    }
    setLista(d)
    const i = Math.max(0, Math.min(indiceAlvo.current, d.itens.length - 1))
    setIndice(i)
    escolher(d.itens[i] ?? null)
  }

  useEffect(() => {
    if (pronto) void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, filtro, consulta, pagina, idioma])

  // a caixa de busca procura no servidor um pouco depois de parar de digitar
  useEffect(() => {
    const espera = setTimeout(() => {
      if (q.trim() === consulta) return
      indiceAlvo.current = 0
      setPagina(0)
      setConsulta(q.trim())
    }, 350)
    return () => clearTimeout(espera)
  }, [q, consulta])

  /** posicao entre TODAS as ligacoes do filtro (0 = primeira) */
  function irPara(posicao: number) {
    const total = lista?.total ?? 0
    if (posicao < 0 || posicao >= total) return
    const novaPagina = Math.floor(posicao / POR_PAGINA)
    const novoIndice = posicao % POR_PAGINA
    if (novaPagina !== pagina) {
      indiceAlvo.current = novoIndice
      setPagina(novaPagina)
      return
    }
    setIndice(novoIndice)
    escolher(lista?.itens[novoIndice] ?? null)
  }

  function escolher(l: Ligacao | null) {
    setSelecionada(l)
    setTipo(l?.tipo ?? 'exactMatch')
    setJustificativa(l?.justificativa ?? '')
    setNomes(Object.fromEntries((l?.rotulos ?? []).map((r) => [r.id, r.rotulo])))
  }

  async function decidir(acao: 'validar' | 'rejeitar') {
    if (!selecionada || salvando) return
    setSalvando(true)
    setErro('')
    setAviso('')
    // 1) nomes corrigidos pela equipe (so os que mudaram)
    if (acao === 'validar') {
      for (const r of selecionada.rotulos) {
        const novo = (nomes[r.id] ?? '').trim()
        if (r.idioma !== 'pt' && novo && novo !== r.rotulo) {
          const resp = await fetchOuNulo(`${API}/vocabulario/rotulos/${r.id}`, {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rotulo: novo, validar: true }),
          })
          if (!resp?.ok) {
            setSalvando(false)
            setErro(await lerErro(resp, t('erroSalvar')))
            return
          }
        }
      }
    }
    // 2) a decisao da ligacao (valida tambem os nomes ainda a conferir)
    const resp = await fetchOuNulo(`${API}/vocabulario/ligacoes/${selecionada.id}/decisao`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao, tipo: acao === 'validar' ? tipo : undefined, justificativa: justificativa.trim() || undefined }),
    })
    setSalvando(false)
    if (!resp?.ok) {
      setErro(await lerErro(resp, t('erroSalvar')))
      return
    }
    setAviso(acao === 'validar' ? t('validada', { termo: selecionada.termo }) : t('rejeitada', { termo: selecionada.termo }))
    // decidida: a tela ja mostra a seguinte (no filtro "a conferir" ela sai
    // da lista e a seguinte toma o lugar; nos outros, anda uma posicao)
    const saiDaLista =
      filtro === 'a_conferir' ||
      (filtro === 'validado' && acao === 'rejeitar') ||
      (filtro === 'rejeitado' && acao === 'validar') ||
      (filtro === 'nome_diferente' && acao === 'validar' && tipo === 'exactMatch')
    indiceAlvo.current = saiDaLista ? indice : indice + 1
    if (!saiDaLista && indice + 1 >= (lista?.itens.length ?? 0) && pagina * POR_PAGINA + indice + 1 < (lista?.total ?? 0)) {
      indiceAlvo.current = 0
      setPagina((p) => p + 1)
      return
    }
    await carregar()
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const caixa = 'rounded-2xl border border-base-border bg-base-surface p-5'
  const entrada =
    'w-full rounded-lg border border-teal-500/40 bg-teal-100/70 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand dark:bg-teal-600/20'
  const contagens = lista?.contagens ?? {}
  const total = lista?.total ?? 0

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                {t('sobretitulo', { edicao: lista?.edicao ?? 'DeCS' })}
              </p>
              <h1 className="titulo-pagina tela-entra">{t('titulo')}</h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('subtitulo')}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Link href="/integracoes/terminologias" className="text-sm text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('verTerminologias')}
              </Link>
              <Link href="/vocabulario/revisao-independente" className="text-sm text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('verRevisao')}
              </Link>
            </div>
          </div>

          {lista && lista.edicao === null && (
            <p className={`${caixa} text-sm text-slate-400`} role="note">
              {t('semEdicao')}
            </p>
          )}

          <div role="tablist" aria-label={t('filtros')} className="flex flex-wrap gap-2">
            {FILTROS.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filtro === f}
                data-teste={`filtro-${f}`}
                onClick={() => {
                  setFiltro(f)
                  setPagina(0)
                }}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  filtro === f
                    ? 'border-brand bg-brand/15 font-medium text-ink'
                    : 'border-base-border text-slate-400 hover:border-brand hover:text-ink'
                }`}
              >
                {t(`filtro.${f}`)} · {contagens[f] ?? 0}
              </button>
            ))}
          </div>

          {erro && (
            <p className="text-sm text-red-400" role="alert">
              {erro}
            </p>
          )}
          {aviso && (
            <p className="text-sm text-emerald-500" role="status">
              {aviso}
            </p>
          )}

          <section className={`${caixa} max-w-4xl`} aria-label={t('selecionada')}>
            <NavegadorDescritores
              total={total}
              posicao={pagina * POR_PAGINA + indice}
              onIr={irPara}
              busca={q}
              onBusca={setQ}
              onBuscaConfirmada={() => {
                indiceAlvo.current = 0
                setPagina(0)
                setConsulta(q.trim())
              }}
              carregando={carregando && !lista}
              vazio={t('vazio')}
            >
              {selecionada && (
                <CartaoLigacao
                  ligacao={selecionada}
                  idioma={idioma}
                  nomes={nomes}
                  onNome={(id, valor) => setNomes((n) => ({ ...n, [id]: valor }))}
                  podeEscrever={podeEscrever}
                  salvando={salvando}
                  entrada={entrada}
                >
                  <fieldset disabled={!podeEscrever || salvando}>
                    <legend className="mb-1.5 text-sm text-ink">{t('relacao')}</legend>
                    <div className="space-y-1">
                      {TIPOS.map((tp) => (
                        <label key={tp} className="flex items-start gap-2 text-sm text-slate-300">
                          <input type="radio" name="tipo-ligacao" value={tp} checked={tipo === tp} onChange={() => setTipo(tp)} className="mt-0.5" />
                          <span>{t(`tiposLongos.${tp}`)}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <label className="block text-sm text-ink">
                    {t('justificativa')}
                    <textarea
                      className={`${entrada} mt-1 min-h-[4.5rem]`}
                      maxLength={1000}
                      value={justificativa}
                      disabled={!podeEscrever || salvando}
                      onChange={(e) => setJustificativa(e.target.value)}
                    />
                  </label>

                  {podeEscrever ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={() => void decidir('validar')}
                        className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                      >
                        {t('validar')}
                      </button>
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={() => void decidir('rejeitar')}
                        className="rounded-lg border border-red-400/60 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        {t('rejeitar')}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">{t('soLeitura')}</p>
                  )}
                  <p className="text-xs text-slate-500">{t('notaRejeitar')}</p>
                </CartaoLigacao>
              )}
            </NavegadorDescritores>
          </section>

          <p className="text-[11px] text-slate-500">{t('credito')}</p>
        </main>
      </div>
    </div>
  )
}

/** Uma ligacao por vez: o termo e os sinonimos NO IDIOMA DO SITE; os outros
 *  idiomas (nomes, sinonimos e o nome oficial do DeCS) atras do globo. */
function CartaoLigacao({
  ligacao,
  idioma,
  nomes,
  onNome,
  podeEscrever,
  salvando,
  entrada,
  children,
}: {
  ligacao: Ligacao
  idioma: string
  /** nomes por idioma sendo editados (id do rotulo -> texto) */
  nomes: Record<number, string>
  onNome: (rotuloId: number, valor: string) => void
  podeEscrever: boolean
  salvando: boolean
  entrada: string
  children: ReactNode
}) {
  const t = useTranslations('LigacoesDecs')
  const tNav = useTranslations('NavegadorDescritores')
  const rotuloDe = (i: string) => ligacao.rotulos.find((r) => r.idioma === i)
  const nomeEm = (i: string): string | null => (i === 'pt' ? ligacao.termo : rotuloDe(i)?.rotulo ?? null)
  const nomeTela = nomeEm(idioma)
  const sinonimosTela = sinonimosNoIdioma(ligacao.sinonimos, idioma).map((s) => s.sinonimo)
  const oficialTela = ligacao.nome_oficial[idioma] ?? null
  const campoNome = (r: Rotulo) => (
    <span className="mt-1 flex items-center gap-2">
      <input
        id={`rotulo-${r.id}`}
        lang={r.idioma}
        aria-label={t('nomeEmIdioma', { idioma: tNav(`idiomasEmFrase.${r.idioma}`) })}
        className={entrada}
        maxLength={200}
        disabled={!podeEscrever || salvando}
        value={nomes[r.id] ?? ''}
        onChange={(e) => onNome(r.id, e.target.value)}
      />
      <Situacao situacao={r.situacao} texto={t(`situacao.${r.situacao}`)} />
    </span>
  )
  return (
    <article className="space-y-4 rounded-xl border border-white/10 p-4" data-teste="ligacao-selecionada">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-ink" lang={nomeTela ? idioma : 'pt'}>
            {nomeTela ?? ligacao.termo}
          </h2>
          {!nomeTela && (
            <span className="rounded-full border border-amber-400/50 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-200">
              {tNav('semNomeNoIdioma', { idioma: tNav(`idiomasEmFrase.${idioma}`) })}
            </span>
          )}
          <span className="font-mono text-sm text-slate-400">→ {ligacao.descritor}</span>
          <Situacao situacao={ligacao.situacao} texto={t(`situacao.${ligacao.situacao}`)} />
          <span className="text-xs text-slate-400">{t(`tipos.${ligacao.tipo}`)}</span>
        </div>
        <p className="mt-1 text-sm text-slate-400" lang={oficialTela ? idioma : 'pt'}>
          {t('nomeOficial', { nome: oficialTela ?? ligacao.nome_oficial.pt ?? '—' })}
        </p>
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tNav('sinonimosEm', { idioma: tNav(`idiomas.${idioma}`) })}</p>
        <p className="text-sm text-ink" lang={idioma} data-teste="sinonimos-idioma">
          {sinonimosTela.length ? sinonimosTela.join(', ') : <span className="text-xs text-slate-500">{tNav('semSinonimos')}</span>}
        </p>
        {idioma !== 'pt' && rotuloDe(idioma) && (
          <div className="mt-2 text-sm text-ink">
            {t('conferirNome', { idioma: tNav(`idiomasEmFrase.${idioma}`) })}
            {campoNome(rotuloDe(idioma)!)}
          </div>
        )}
        {ligacao.decidido_por && (
          <p className="mt-1 text-xs text-slate-500">
            {t('decididoPor', {
              nome: ligacao.decidido_por,
              data: ligacao.decidido_em ? new Date(ligacao.decidido_em).toLocaleDateString() : '',
            })}
          </p>
        )}
        <OutrosIdiomas
          idiomaAtual={idioma}
          entradas={IDIOMAS_SITE.map((i) => ({
            idioma: i,
            // com caixa para conferir o nome, o texto nao se repete em cima
            nome: i !== 'pt' && rotuloDe(i) ? '' : nomeEm(i),
            sinonimos: sinonimosNoIdioma(ligacao.sinonimos, i).map((s) => s.sinonimo),
            extra: (
              <>
                {ligacao.nome_oficial[i] && (
                  <span className="block text-slate-500">{t('nomeOficial', { nome: ligacao.nome_oficial[i] })}</span>
                )}
                {i !== 'pt' && rotuloDe(i) && campoNome(rotuloDe(i)!)}
              </>
            ),
          }))}
        />
      </div>
      {children}
    </article>
  )
}

function Situacao({ situacao, texto }: { situacao: string; texto: string }) {
  const cor =
    situacao === 'validado'
      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
      : situacao === 'rejeitado'
        ? 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-200'
        : 'border-amber-500/50 bg-amber-400/15 text-amber-800 dark:text-amber-100'
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2 text-[11px] ${cor}`}>{texto}</span>
}
