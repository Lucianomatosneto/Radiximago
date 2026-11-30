'use client'

// MPR NA CURADORIA (30/11/2026 - relatorio de auditoria, pontos 29 e 30).
// Area de trabalho de RECONSTRUCAO MULTIPLANAR dentro do modulo de
// Curadoria, aberta pelo botao "MPR" da tela de Curadoria (tomografia):
// - tres planos sincronizados (axial, sagital e coronal) de
//   GET /reconstrucao/{ref}/plano.png; clicar num plano leva os outros dois
//   ao ponto clicado (linhas de referencia); roda do mouse / setas passam os
//   cortes do plano; duplo clique amplia um plano;
// - ABRE JA OCUPANDO A AREA UTIL (ponto 29): a imagem e ajustada ao espaco
//   de cada quadro mantendo a proporcao real (pixels quadrados em mm);
//   "Ajustar a tela", "1:1" (um pixel da imagem por pixel da tela) e zoom
//   +/-, com a escala sempre mostrada;
// - SALVAR NO ESTUDO: plano, trecho (de/ate em mm), intervalo, espessura e
//   faixa (media ou MIP) -> POST /reconstrucao/{ref}/mpr grava uma SERIE
//   NOVA no MESMO estudo (a tomografia original nao muda);
// - "Salvas neste estudo": autor, data e parametros; "Ver" abre os cortes
//   salvos (GET /reconstrucao/{ref}/mpr/{id}/imagem.png);
// - "Voltar a Curadoria" reabre a MESMA ficha (/curadoria?editar=&ref=),
//   que foi salva como rascunho antes de vir para ca.

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['curador', 'administrador']
type Plano = 'axial' | 'sagital' | 'coronal'
const PLANOS: Plano[] = ['axial', 'sagital', 'coronal']

interface Geometria {
  cortes: number
  linhas: number
  colunas: number
  espacamento_mm: [number, number, number] // dz, dy, dx
}

interface MprSalva {
  id: number
  plano: Plano
  criado_em: string | null
  criado_por: string | null
  numero_serie: number
  total_cortes: number
  tamanho_pixel_mm: number
  parametros: { inicio_mm: number; fim_mm: number; intervalo_mm: number; espessura_mm: number; modo: 'media' | 'mip' }
}

type Escala = { modo: 'ajustar' } | { modo: 'fixa'; valor: number }

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** quantos cortes o plano tem e o espacamento (mm) entre eles */
function eixoDoPlano(g: Geometria, p: Plano): { total: number; passo: number } {
  const [dz, dy, dx] = g.espacamento_mm
  if (p === 'axial') return { total: g.cortes, passo: dz }
  if (p === 'sagital') return { total: g.colunas, passo: dx }
  return { total: g.linhas, passo: dy }
}

/** largura x altura do plano em mm (a mesma convencao do servidor) */
function tamanhoMm(g: Geometria, p: Plano): [number, number] {
  const [dz, dy, dx] = g.espacamento_mm
  if (p === 'axial') return [g.colunas * dx, g.linhas * dy]
  if (p === 'sagital') return [g.linhas * dy, g.cortes * dz]
  return [g.colunas * dx, g.cortes * dz]
}

/** quantos cortes o trecho pedido gera (igual ao servidor) */
function contarCortes(inicio: number, fim: number, intervalo: number): number {
  if (!(intervalo > 0)) return 0
  return Math.floor(Math.abs(fim - inicio) / intervalo + 1e-9) + 1
}

async function lerErro(r: Response, padrao: string): Promise<string> {
  try {
    const corpo = await r.json()
    if (typeof corpo?.detail === 'string') return corpo.detail
  } catch {
    // sem corpo legivel
  }
  return padrao
}

// --------------------------------------------------------------- um quadro
function Quadro({
  titulo,
  src,
  proporcao,
  linhaVertical,
  linhaHorizontal,
  escala,
  ampliado,
  rotuloCorte,
  corteAtual,
  totalCortes,
  onClique,
  onPassar,
  onAmpliar,
  onEscalaReal,
}: {
  titulo: string
  src: string
  /** largura / altura da imagem (mm) */
  proporcao: number
  linhaVertical: number
  linhaHorizontal: number
  escala: Escala
  ampliado: boolean
  rotuloCorte: string
  /** corte atual (1..totalCortes): o quadro e um "controle deslizante" para o leitor de tela */
  corteAtual: number
  totalCortes: number
  onClique: (fx: number, fy: number) => void
  onPassar: (delta: number) => void
  onAmpliar: () => void
  onEscalaReal: (fator: number) => void
}) {
  const t = useTranslations('Mpr')
  const caixaRef = useRef<HTMLDivElement>(null)
  const [caixa, setCaixa] = useState({ w: 0, h: 0 })
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    const el = caixaRef.current
    if (!el) return
    const medir = () => setCaixa({ w: el.clientWidth, h: el.clientHeight })
    medir()
    if (typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(medir)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // tamanho mostrado: ajustado ao quadro (padrao) ou escala fixa da imagem
  const ajuste = caixa.w && caixa.h ? Math.min(caixa.w, caixa.h * proporcao) : 0
  const larguraAjustada = ajuste
  const largura = escala.modo === 'ajustar' || !natural ? larguraAjustada : natural.w * escala.valor
  const altura = largura / proporcao
  const fatorReal = natural && natural.w ? largura / natural.w : 0
  useEffect(() => {
    if (fatorReal) onEscalaReal(fatorReal)
  }, [fatorReal, onEscalaReal])

  function clicar(ev: MouseEvent<HTMLDivElement>) {
    const r = ev.currentTarget.getBoundingClientRect()
    if (!r.width || !r.height) return
    onClique(limitar((ev.clientX - r.left) / r.width, 0, 1), limitar((ev.clientY - r.top) / r.height, 0, 1))
  }
  function rodar(ev: WheelEvent<HTMLDivElement>) {
    if (ev.deltaY === 0) return
    onPassar(ev.deltaY > 0 ? 1 : -1)
  }
  function teclar(ev: KeyboardEvent<HTMLDivElement>) {
    const passos: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -10, PageDown: 10 }
    if (ev.key in passos) {
      ev.preventDefault()
      onPassar(passos[ev.key])
    }
  }

  return (
    <section
      aria-label={titulo}
      className={`flex min-h-0 min-w-0 flex-col rounded-lg border border-base-border bg-black ${ampliado ? 'col-span-2 row-span-2' : ''}`}
      data-plano-mpr={titulo}
    >
      <header className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-slate-200">
        <span className="font-semibold">{titulo}</span>
        <span className="text-slate-400">{rotuloCorte}</span>
        <button type="button" onClick={onAmpliar} className="rounded border border-white/20 px-1.5 text-[11px] hover:bg-white/10">
          {ampliado ? t('restaurar') : t('ampliar')}
        </button>
      </header>
      <div
        ref={caixaRef}
        tabIndex={0}
        // 30/11/2026 (SonarCloud S6845/S6848): o quadro e um controle de
        // verdade (setas e Page Up/Down trocam o corte), entao o papel e o de
        // controle deslizante, com o corte atual anunciado pelo leitor de tela
        role="slider"
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={Math.max(1, totalCortes)}
        aria-valuenow={corteAtual}
        aria-valuetext={rotuloCorte}
        aria-label={t('quadroDica', { plano: titulo })}
        onWheel={rodar}
        onKeyDown={teclar}
        onDoubleClick={onAmpliar}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
      >
        {largura > 0 && (
          <div
            className="relative shrink-0 cursor-crosshair"
            style={{ width: largura, height: altura }}
            // clique so do mouse para escolher o ponto; pelo teclado o corte
            // muda nas setas do quadro (acima) - por isso "presentation"
            role="presentation"
            onClick={clicar}
            data-largura-mostrada={Math.round(largura)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={titulo}
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              className="pointer-events-none block h-full w-full select-none"
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-amber-300/80" style={{ left: `${linhaVertical * 100}%` }} />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-px bg-sky-300/80" style={{ top: `${linhaHorizontal * 100}%` }} />
          </div>
        )}
      </div>
    </section>
  )
}

// --------------------------------------------------------------- a tela
export default function PaginaMpr() {
  const t = useTranslations('Mpr')
  const tComum = useTranslations('Comum')
  const formatar = useFormatter()
  const router = useRouter()
  const [ref, setRef] = useState<number | null>(null)
  const [voltarPara, setVoltarPara] = useState('/curadoria')
  const [geo, setGeo] = useState<Geometria | null>(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  // posicao do cursor 3D, em indices de voxel
  const [ix, setIx] = useState(0)
  const [iy, setIy] = useState(0)
  const [iz, setIz] = useState(0)
  const [ampliado, setAmpliado] = useState<Plano | null>(null)
  const [escala, setEscala] = useState<Escala>({ modo: 'ajustar' })
  const [fatores, setFatores] = useState<Record<Plano, number>>({ axial: 0, sagital: 0, coronal: 0 })
  // salvar
  const [planoSalvar, setPlanoSalvar] = useState<Plano>('sagital')
  const [inicio, setInicio] = useState(0)
  const [fim, setFim] = useState(0)
  const [intervalo, setIntervalo] = useState(1)
  const [espessura, setEspessura] = useState(0)
  const [modo, setModo] = useState<'media' | 'mip'>('media')
  const [salvando, setSalvando] = useState(false)
  const [salvas, setSalvas] = useState<MprSalva[]>([])
  const [vendo, setVendo] = useState<{ mpr: MprSalva; n: number } | null>(null)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/curadoria/mpr')
      return
    }
    const q = new URLSearchParams(window.location.search)
    const id = Number(q.get('ref'))
    if (!Number.isInteger(id) || id <= 0) {
      setErro(t('semImagem'))
      return
    }
    const ficha = Number(q.get('ficha'))
    const tipo = q.get('tipo')
    if (Number.isInteger(ficha) && ficha > 0) {
      setVoltarPara(`/curadoria?editar=${ficha}&ref=${id}${tipo ? `&tipo=${encodeURIComponent(tipo)}` : ''}`)
    }
    setRef(id)
    void carregar(id)
  })

  const carregarSalvas = useCallback(async (id: number) => {
    const r = await fetchOuNulo(`${API}/reconstrucao/${id}/mpr`, { credentials: 'include' })
    if (r?.ok) setSalvas(await r.json())
  }, [])

  async function carregar(id: number) {
    const r = await fetchOuNulo(`${API}/reconstrucao/${id}/geometria`, { credentials: 'include' })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroCarregar')))
      return
    }
    const g: Geometria = await r.json()
    setGeo(g)
    setIx(Math.floor(g.colunas / 2))
    setIy(Math.floor(g.linhas / 2))
    setIz(Math.floor(g.cortes / 2))
    const { total, passo } = eixoDoPlano(g, 'sagital')
    setInicio(0)
    setFim(Number(((total - 1) * passo).toFixed(2)))
    void carregarSalvas(id)
  }

  const indiceDe = useCallback((p: Plano) => (p === 'axial' ? iz : p === 'sagital' ? ix : iy), [ix, iy, iz])

  function passar(p: Plano, delta: number) {
    if (!geo) return
    const max = eixoDoPlano(geo, p).total - 1
    if (p === 'axial') setIz((v) => limitar(v + delta, 0, max))
    else if (p === 'sagital') setIx((v) => limitar(v + delta, 0, max))
    else setIy((v) => limitar(v + delta, 0, max))
  }

  function clicar(p: Plano, fx: number, fy: number) {
    if (!geo) return
    const col = Math.round(fx * (geo.colunas - 1))
    const lin = Math.round(fy * (geo.linhas - 1))
    // sagital e coronal: o alto da cabeca fica em cima (z cresce para cima)
    const alt = Math.round((1 - fy) * (geo.cortes - 1))
    if (p === 'axial') {
      setIx(col)
      setIy(lin)
    } else if (p === 'sagital') {
      setIy(Math.round(fx * (geo.linhas - 1)))
      setIz(alt)
    } else {
      setIx(col)
      setIz(alt)
    }
  }

  // linhas de referencia de cada plano (fracao da largura / altura)
  const linhas = useMemo(() => {
    if (!geo) return null
    const f = (i: number, n: number) => (n > 1 ? i / (n - 1) : 0.5)
    return {
      axial: { v: f(ix, geo.colunas), h: f(iy, geo.linhas) },
      sagital: { v: f(iy, geo.linhas), h: 1 - f(iz, geo.cortes) },
      coronal: { v: f(ix, geo.colunas), h: 1 - f(iz, geo.cortes) },
    } satisfies Record<Plano, { v: number; h: number }>
  }, [geo, ix, iy, iz])

  const guardarFator = useCallback((p: Plano, v: number) => {
    setFatores((atual) => (Math.abs(atual[p] - v) < 0.001 ? atual : { ...atual, [p]: v }))
  }, [])

  function zoom(mult: number) {
    const base = escala.modo === 'fixa' ? escala.valor : fatores[ampliado ?? 'axial'] || 1
    setEscala({ modo: 'fixa', valor: limitar(base * mult, 0.1, 8) })
  }

  const totalCortes = contarCortes(inicio, fim, intervalo)
  const limiteMm = geo ? (eixoDoPlano(geo, planoSalvar).total - 1) * eixoDoPlano(geo, planoSalvar).passo : 0

  function escolherPlanoSalvar(p: Plano) {
    setPlanoSalvar(p)
    if (!geo) return
    const { total, passo } = eixoDoPlano(geo, p)
    setInicio(0)
    setFim(Number(((total - 1) * passo).toFixed(2)))
  }

  function usarPosicaoAtual(qual: 'inicio' | 'fim') {
    if (!geo) return
    const mm = Number((indiceDe(planoSalvar) * eixoDoPlano(geo, planoSalvar).passo).toFixed(2))
    if (qual === 'inicio') setInicio(mm)
    else setFim(mm)
  }

  async function salvar() {
    if (!ref || salvando) return
    setSalvando(true)
    setErro('')
    setAviso('')
    try {
      const r = await fetchOuNulo(`${API}/reconstrucao/${ref}/mpr`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plano: planoSalvar, inicio_mm: inicio, fim_mm: fim, intervalo_mm: intervalo, espessura_mm: espessura, modo }),
      })
      if (!r) {
        setErro(tComum('semConexao'))
        return
      }
      if (!r.ok) {
        setErro(await lerErro(r, t('erroSalvar')))
        return
      }
      const nova: MprSalva = await r.json()
      setAviso(t('salva', { n: nova.total_cortes, serie: nova.numero_serie }))
      await carregarSalvas(ref)
    } finally {
      setSalvando(false)
    }
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (verificando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const nomes: Record<Plano, string> = { axial: t('planos.axial'), sagital: t('planos.sagital'), coronal: t('planos.coronal') }
  const textoEscala =
    escala.modo === 'ajustar'
      ? t('escalaAjustada', { pct: Math.round((fatores[ampliado ?? 'axial'] || 0) * 100) })
      : t('escalaFixa', { pct: Math.round(escala.valor * 100) })
  const campo = 'w-24 rounded-lg border border-base-border bg-base-surface2 px-2 py-1 text-sm text-ink'
  const botao = 'rounded-md border border-base-border px-2 py-1 text-xs text-ink hover:bg-white/5 disabled:opacity-40'

  return (
    <div className="flex h-screen flex-col bg-base">
      <Topbar
        acao={
          <div className="flex min-w-0 items-center gap-4">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-tight text-ink">
                {t('tituloPrefixo')} <span className="text-teal-600 dark:text-teal-300">{t('tituloDestaque')}</span>
              </h1>
              <p className="line-clamp-2 max-w-2xl text-xs text-slate-400">{t('explica')}</p>
            </div>
            <button type="button" onClick={() => router.push(voltarPara)} className="shrink-0 rounded-lg border border-base-border px-3 py-1 text-sm text-ink hover:bg-white/5">
              {t('voltar')}
            </button>
          </div>
        }
      />
      {aviso && (
        <p role="status" className="mx-4 mt-2 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-sm text-emerald-700 dark:text-emerald-300">
          {aviso}
        </p>
      )}
      {erro && (
        <p role="alert" className="mx-4 mt-2 rounded-lg bg-red-500/10 px-3 py-1.5 text-sm text-red-700 dark:text-red-300">
          {erro}
        </p>
      )}
      {geo && ref && linhas && (
        <div className="flex min-h-0 flex-1 gap-3 p-3">
          {/* area de imagem: ocupa todo o espaco util (ponto 29) */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2" role="toolbar" aria-label={t('ferramentas')}>
              <button type="button" className={botao} aria-pressed={escala.modo === 'ajustar'} onClick={() => setEscala({ modo: 'ajustar' })}>
                {t('ajustar')}
              </button>
              <button type="button" className={botao} onClick={() => setEscala({ modo: 'fixa', valor: 1 })}>
                {t('umPorUm')}
              </button>
              <button type="button" className={botao} aria-label={t('menosZoom')} onClick={() => zoom(1 / 1.25)}>−</button>
              <button type="button" className={botao} aria-label={t('maisZoom')} onClick={() => zoom(1.25)}>+</button>
              <span data-testid="escala-mpr">{textoEscala}</span>
              <span className="ml-auto text-ink-3">{t('dicaNavegar')}</span>
            </div>
            <div className={`grid min-h-0 flex-1 gap-2 ${ampliado ? 'grid-cols-1 grid-rows-1' : 'grid-cols-2 grid-rows-2'}`}>
              {PLANOS.filter((p) => !ampliado || p === ampliado).map((p) => {
                const [w, h] = tamanhoMm(geo, p)
                const { total } = eixoDoPlano(geo, p)
                return (
                  <Quadro
                    key={p}
                    titulo={nomes[p]}
                    src={`${API}/reconstrucao/${ref}/plano.png?plano=${p}&indice=${indiceDe(p)}`}
                    proporcao={w / h}
                    linhaVertical={linhas[p].v}
                    linhaHorizontal={linhas[p].h}
                    escala={escala}
                    ampliado={ampliado === p}
                    rotuloCorte={t('corteDe', { n: indiceDe(p) + 1, total })}
                    corteAtual={indiceDe(p) + 1}
                    totalCortes={total}
                    onClique={(fx, fy) => clicar(p, fx, fy)}
                    onPassar={(d) => passar(p, d)}
                    onAmpliar={() => setAmpliado((a) => (a === p ? null : p))}
                    onEscalaReal={(f) => guardarFator(p, f)}
                  />
                )
              })}
              {!ampliado && (
                <section aria-label={t('salvasTitulo')} className="flex min-h-0 flex-col overflow-y-auto rounded-lg border border-base-border p-2">
                  <h2 className="mb-1 text-sm font-semibold text-ink">{t('salvasTitulo')}</h2>
                  {salvas.length === 0 && <p className="text-xs text-ink-3">{t('nenhumaSalva')}</p>}
                  <ul className="space-y-1">
                    {salvas.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 rounded border border-base-border px-2 py-1 text-xs text-ink-2">
                        <span>
                          <strong className="text-ink">{t('serieN', { n: m.numero_serie })}</strong> · {nomes[m.plano]} · {t('nCortes', { n: m.total_cortes })} ·{' '}
                          {m.criado_por ?? t('autorDesconhecido')}
                          {m.criado_em ? ` · ${formatar.dateTime(new Date(m.criado_em), { dateStyle: 'short', timeStyle: 'short' })}` : ''}
                        </span>
                        <button type="button" className={botao} onClick={() => setVendo({ mpr: m, n: 1 })}>
                          {t('ver')}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>

          {/* salvar no estudo */}
          <aside aria-label={t('salvarTitulo')} className="cartao-secao flex w-72 shrink-0 flex-col gap-3 overflow-y-auto p-3">
            <h2 className="text-sm font-semibold text-ink">{t('salvarTitulo')}</h2>
            <p className="text-xs text-ink-3">{t('salvarExplica')}</p>
            <label className="text-xs text-ink-2">
              {t('plano')}
              <select value={planoSalvar} onChange={(e) => escolherPlanoSalvar(e.target.value as Plano)} className={`${campo} mt-1 block w-full`}>
                {PLANOS.map((p) => (
                  <option key={p} value={p}>
                    {nomes[p]}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-ink-2">
                {t('de')}
                <input type="number" min={0} max={limiteMm} step={0.1} value={inicio} onChange={(e) => setInicio(Number(e.target.value))} className={`${campo} mt-1 block`} />
              </label>
              <label className="text-xs text-ink-2">
                {t('ate')}
                <input type="number" min={0} max={limiteMm} step={0.1} value={fim} onChange={(e) => setFim(Number(e.target.value))} className={`${campo} mt-1 block`} />
              </label>
              <button type="button" className={botao} onClick={() => usarPosicaoAtual('inicio')}>
                {t('usarAtualDe')}
              </button>
              <button type="button" className={botao} onClick={() => usarPosicaoAtual('fim')}>
                {t('usarAtualAte')}
              </button>
            </div>
            <p className="text-[11px] text-ink-3">{t('limiteMm', { mm: limiteMm.toFixed(1) })}</p>
            <label className="text-xs text-ink-2">
              {t('intervalo')}
              <input type="number" min={0.2} max={10} step={0.1} value={intervalo} onChange={(e) => setIntervalo(Number(e.target.value))} className={`${campo} mt-1 block`} />
            </label>
            <label className="text-xs text-ink-2">
              {t('espessura')}
              <input type="number" min={0} max={20} step={0.5} value={espessura} onChange={(e) => setEspessura(Number(e.target.value))} className={`${campo} mt-1 block`} />
            </label>
            <fieldset className="text-xs text-ink-2" disabled={espessura <= 0}>
              <legend>{t('faixa')}</legend>
              <label className="mr-3">
                <input type="radio" name="modo-mpr" checked={modo === 'media'} onChange={() => setModo('media')} /> {t('media')}
              </label>
              <label>
                <input type="radio" name="modo-mpr" checked={modo === 'mip'} onChange={() => setModo('mip')} /> {t('mip')}
              </label>
            </fieldset>
            <p className="text-xs text-ink" data-testid="total-cortes-mpr">
              {t('vaiGerar', { n: totalCortes })}
            </p>
            <button
              type="button"
              onClick={salvar}
              disabled={salvando || totalCortes < 1 || totalCortes > 400}
              className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {salvando ? t('salvando') : t('salvar')}
            </button>
            <p className="text-[11px] text-ink-3">{t('preservacao')}</p>
          </aside>
        </div>
      )}

      {vendo && ref && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div role="dialog" aria-modal="true" aria-label={t('verTitulo', { n: vendo.mpr.numero_serie })} className="flex h-full max-h-[94vh] w-full max-w-5xl flex-col gap-2 rounded-xl border border-base-border bg-base-surface p-3">
            <div className="flex items-center justify-between text-sm text-ink">
              <strong>{t('verTitulo', { n: vendo.mpr.numero_serie })}</strong>
              <button type="button" className={botao} onClick={() => setVendo(null)}>
                {t('fechar')}
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${API}/reconstrucao/${ref}/mpr/${vendo.mpr.id}/imagem.png?n=${vendo.n}`}
                alt={t('corteDe', { n: vendo.n, total: vendo.mpr.total_cortes })}
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-2">
              {t('corteDe', { n: vendo.n, total: vendo.mpr.total_cortes })}
              <input
                type="range"
                min={1}
                max={vendo.mpr.total_cortes}
                value={vendo.n}
                onChange={(e) => setVendo({ ...vendo, n: Number(e.target.value) })}
                className="flex-1"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
