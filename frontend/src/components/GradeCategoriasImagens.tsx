'use client'

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useSessaoAtual } from '../lib/useVerificarSessao'

// BANCO DE IMAGENS (08/12/2026, pedido do Luciano): no topo, so TRES
// categorias - Raio-X, Tomografia e Ressonancia (imagens odontologicas). Ao
// clicar em "Raio-X", aparecem os quatro subtipos (panoramicas, periapicais,
// interproximais e oclusais). Os atalhos de "achados e qualidade" sairam; a
// Busca avancada continua no cabecalho da pagina.

interface SubtipoRx {
  /** chave em GradeCategorias.categorias.* (messages/*.json) */
  chaveTitulo: 'panoramicas' | 'periapicais' | 'interproximais' | 'oclusais'
  /** valor do filtro tipo_radiografia na pesquisa */
  valor: string
  /** cor de destaque (hex) do cartao */
  destaque: string
}

// Os quatro subtipos de Raio-X, na ordem pedida.
const SUBTIPOS_RX: SubtipoRx[] = [
  { chaveTitulo: 'panoramicas', valor: 'panoramica', destaque: '#06B6D4' },
  { chaveTitulo: 'periapicais', valor: 'periapical', destaque: '#14B8A6' },
  { chaveTitulo: 'interproximais', valor: 'interproximal', destaque: '#0EA5E9' },
  { chaveTitulo: 'oclusais', valor: 'oclusal', destaque: '#6366F1' },
]

const COR_RAIO_X = '#14B8A6'
const COR_TOMOGRAFIA = '#8B5CF6'
const COR_RESSONANCIA = '#EC4899'

export interface Contagens {
  total: number
  por_tipo_radiografia: Record<string, number>
  por_achado_principal: Record<string, number>
  por_qualidade_tecnica: Record<string, number>
  /** cartoes de achados: todos os achados do grupo marcados na curadoria */
  por_grupo?: Record<string, number>
}

/**
 * Busca as contagens do acervo (total e por categoria) na API.
 * Devolve null enquanto carrega ou se a API nao responder - nesse caso os
 * cartoes continuam funcionando, so sem os numeros.
 */
export function useContagensBanco(ativo = true): Contagens | null {
  const [contagens, setContagens] = useState<Contagens | null>(null)

  useEffect(() => {
    // so pergunta depois que a tela confirmou a sessao (Fase 3e): antes, a
    // contagem era pedida ao abrir, mesmo sem sessao ou sem conexao
    if (!ativo) return
    let cancelado = false

    // A sessao vive num cookie httpOnly (ver lib/sessao.ts): o navegador o
    // envia sozinho com credentials: 'include'.
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/counts`, {
      credentials: 'include',
    })
      .then((resposta) => (resposta.ok ? resposta.json() : null))
      .then((dados) => {
        if (dados && !cancelado) setContagens(dados)
      })
      .catch(() => {
        // sem contagem, os cards continuam funcionando normalmente sem o numero
      })
    return () => {
      cancelado = true
    }
  }, [ativo])

  return contagens
}

/**
 * Numero que "sobe" de 0 ate o valor final em ~0,9 s (efeito de contador).
 * Com "reduzir movimento" ligado no sistema, mostra o valor final direto.
 */
export function useContador(valor: number | null, duracaoMs = 900): number | null {
  const [mostrado, setMostrado] = useState<number | null>(valor)
  const anterior = useRef(0)

  useEffect(() => {
    if (valor === null) {
      setMostrado(null)
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setMostrado(valor)
      anterior.current = valor
      return
    }
    const de = anterior.current
    const inicio = performance.now()
    let quadro = 0
    const passo = (agora: number) => {
      const k = Math.min(1, (agora - inicio) / duracaoMs)
      const suave = 1 - Math.pow(1 - k, 3)
      setMostrado(Math.round(de + (valor - de) * suave))
      if (k < 1) quadro = requestAnimationFrame(passo)
      else anterior.current = valor
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [valor, duracaoMs])

  return mostrado
}

interface PropsCartao {
  rotulo: string
  destaque: string
  contagem: number | null
  total: number | null
  indice: number
  /** percentual do acervo (barra + "x% do acervo"): so curador e administrador */
  mostrarPercentual: boolean
  /** texto no canto inferior (ex.: "Abrir" ou "Ver tipos") */
  chamada: string
  /** cartao-link (vai para a pesquisa) */
  href?: string
  /** cartao-botao (abre os subtipos, sem sair da tela) */
  aoClicar?: () => void
  dataTeste?: string
}

function CartaoCategoria({ rotulo, destaque, contagem, total, indice, mostrarPercentual, chamada, href, aoClicar, dataTeste }: PropsCartao) {
  const t = useTranslations('GradeCategorias')
  const numero = useContador(contagem)
  const fracao = contagem !== null && total ? contagem / total : 0
  const percentual = Math.round(fracao * 100)
  // 16/12/2026 (#24): categoria de abertura direta (href) com ZERO imagens nao
  // deve convidar a "Abrir" uma pesquisa vazia; mostra "Sem imagens" e nao e
  // clicavel. "Ver tipos" (Raio-X, aoClicar) segue normal, pois tem subtipos.
  const vazio = href !== undefined && contagem === 0

  // "Lanterna" colorida que segue o mouse dentro do cartao
  function aoMover(e: PointerEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
  }

  const estilo = {
    '--cor': destaque,
    animationDelay: `${80 + indice * 55}ms`,
  } as CSSProperties

  const classe = 'cartao-categoria group relative flex min-h-[168px] w-full flex-col overflow-hidden rounded-2xl p-5 text-left outline-hidden'

  const conteudo = (
    <>
      {/* brilho que acompanha o mouse */}
      <span aria-hidden="true" className="cartao-lanterna pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      {/* filete colorido no topo */}
      <span aria-hidden="true" className="cartao-filete pointer-events-none absolute inset-x-0 top-0 h-px" />

      <div className="relative flex items-start justify-between gap-3">
        <span className="flex items-center gap-2 font-mono text-[11px] tracking-[.2em] text-ink-3" aria-hidden="true">
          <span className="cartao-ponto h-2 w-2 rounded-full" />
          {String(indice + 1).padStart(2, '0')}
        </span>
        <span className="font-mono text-2xl font-semibold tabular-nums leading-none text-ink">
          {numero ?? '—'}
        </span>
      </div>

      <span className="relative mt-4 text-lg font-semibold leading-snug text-ink">
        {rotulo}
      </span>

      <div className="relative mt-auto pt-5">
        {mostrarPercentual && (
          <div className="h-1 overflow-hidden rounded-full bg-[rgba(15,23,42,.08)] dark:bg-white/10">
            <div className="cartao-barra h-full rounded-full" style={{ width: `${Math.max(fracao > 0 ? 3 : 0, percentual)}%` }} />
          </div>
        )}
        <div className="mt-2.5 flex items-center justify-between text-xs">
          <span className="text-ink-3">{mostrarPercentual && contagem !== null && total ? t('doAcervo', { pct: percentual }) : ' '}</span>
          <span className={`flex items-center gap-1 font-medium ${vazio ? 'text-ink-3' : 'cartao-ver'}`}>
            {vazio ? t('semImagens') : chamada}
            {!vazio && (
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            )}
          </span>
        </div>
      </div>
    </>
  )

  if (vazio) {
    return (
      <div onPointerMove={aoMover} style={estilo} className={`${classe} cursor-default opacity-80`} data-teste={dataTeste} aria-disabled="true">
        {conteudo}
      </div>
    )
  }
  if (aoClicar) {
    return (
      <button type="button" onClick={aoClicar} onPointerMove={aoMover} style={estilo} className={classe} data-teste={dataTeste}>
        {conteudo}
      </button>
    )
  }
  return (
    <Link href={href ?? '#'} onPointerMove={aoMover} style={estilo} className={classe} data-teste={dataTeste}>
      {conteudo}
    </Link>
  )
}

interface Props {
  /** Contagens ja buscadas pela pagina (evita buscar duas vezes). */
  contagens: Contagens | null
}

export default function GradeCategoriasImagens({ contagens }: Props) {
  const t = useTranslations('GradeCategorias')
  // percentual do acervo so para curador e administrador (estudante nao ve)
  const sessaoAtual = useSessaoAtual()
  const mostrarPercentual = !!sessaoAtual && ['administrador', 'curador'].includes(sessaoAtual.perfil)
  // nivel 'topo' = Raio-X / Tomografia / Ressonancia; 'raiox' = os 4 subtipos
  const [nivel, setNivel] = useState<'topo' | 'raiox'>('topo')

  const porTipo = contagens?.por_tipo_radiografia
  function cont(valor: string): number | null {
    return porTipo ? (porTipo[valor] ?? 0) : null
  }
  // Raio-X soma os quatro subtipos
  const contRaioX = porTipo ? SUBTIPOS_RX.reduce((s, c) => s + (porTipo[c.valor] ?? 0), 0) : null
  const total = contagens?.total ?? null

  const grade = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3'

  return (
    <div className="space-y-9">
      <section aria-labelledby="grupo-tipoRadiografia">
        <div className="mb-1 flex items-center gap-3">
          <h2 id="grupo-tipoRadiografia" className="text-xs font-semibold uppercase tracking-[.18em] text-ink-2">
            {t('rotulos.tipoRadiografia')}
          </h2>
          <span className="h-px flex-1 bg-linear-to-r from-brand/40 to-transparent" aria-hidden="true" />
          {nivel === 'topo' && <span className="font-mono text-[11px] text-ink-4">03</span>}
        </div>
        <p className="mb-4 text-xs text-ink-3">{t('rotulos.odonto')}</p>

        {nivel === 'topo' ? (
          <div className={grade}>
            <CartaoCategoria
              rotulo={t('categorias.raioX')}
              destaque={COR_RAIO_X}
              contagem={contRaioX}
              total={total}
              indice={0}
              mostrarPercentual={mostrarPercentual}
              chamada={t('verTipos')}
              aoClicar={() => setNivel('raiox')}
              dataTeste="cartao-raiox"
            />
            <CartaoCategoria
              rotulo={t('categorias.tomografias')}
              destaque={COR_TOMOGRAFIA}
              contagem={cont('tomografia')}
              total={total}
              indice={1}
              mostrarPercentual={mostrarPercentual}
              chamada={t('abrir')}
              href="/pesquisa?tipo_radiografia=tomografia"
            />
            <CartaoCategoria
              rotulo={t('categorias.ressonancia')}
              destaque={COR_RESSONANCIA}
              contagem={cont('ressonancia')}
              total={total}
              indice={2}
              mostrarPercentual={mostrarPercentual}
              chamada={t('abrir')}
              href="/pesquisa?tipo_radiografia=ressonancia"
            />
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setNivel('topo')}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-brand-300 transition hover:bg-brand/10 hover:text-brand"
              data-teste="voltar-tipos"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              {t('voltarTipos')}
            </button>
            <div className={grade}>
              {SUBTIPOS_RX.map((c, i) => (
                <CartaoCategoria
                  key={c.valor}
                  rotulo={t(`categorias.${c.chaveTitulo}` as Parameters<typeof t>[0])}
                  destaque={c.destaque}
                  contagem={cont(c.valor)}
                  total={total}
                  indice={i}
                  mostrarPercentual={mostrarPercentual}
                  chamada={t('abrir')}
                  href={`/pesquisa?tipo_radiografia=${c.valor}`}
                />
              ))}
            </div>
          </div>
        )}
      </section>
      <style>{ESTILO_CARTOES}</style>
    </div>
  )
}

// Visual "vidro" dos cartoes: fundo translucido com desfoque (o mapa-mundi
// aparece por tras), borda e brilho na cor da categoria (--cor) e entrada
// em cascata. Fica aqui para nao depender do globals.css.
export const ESTILO_CARTOES = `
.cartao-categoria{
  background:linear-gradient(160deg, color-mix(in srgb, var(--cor) 9%, rgba(255,255,255,.7)), rgba(255,255,255,.5));
  border:1px solid color-mix(in srgb, var(--cor) 28%, rgba(15,23,42,.08));
  box-shadow:0 1px 2px rgba(15,23,42,.06), 0 12px 32px -18px color-mix(in srgb, var(--cor) 55%, transparent);
  backdrop-filter:blur(7px) saturate(140%);-webkit-backdrop-filter:blur(7px) saturate(140%);
  transition:transform .35s cubic-bezier(.2,.8,.2,1), border-color .35s, box-shadow .35s;
  animation:cartaoEntra .7s cubic-bezier(.2,.8,.2,1) backwards;
}
.dark .cartao-categoria{
  background:linear-gradient(160deg, color-mix(in srgb, var(--cor) 14%, rgba(7,11,16,.5)), rgba(7,11,16,.36));
  border-color:color-mix(in srgb, var(--cor) 30%, rgba(255,255,255,.07));
  box-shadow:0 1px 0 rgba(255,255,255,.03) inset, 0 18px 40px -24px color-mix(in srgb, var(--cor) 38%, transparent);
}
.cartao-categoria:hover,.cartao-categoria:focus-visible{
  transform:translateY(-4px);
  border-color:color-mix(in srgb, var(--cor) 70%, transparent);
  box-shadow:0 0 0 1px color-mix(in srgb, var(--cor) 35%, transparent), 0 22px 48px -20px color-mix(in srgb, var(--cor) 80%, transparent);
}
.cartao-categoria:focus-visible{outline:2px solid var(--cor);outline-offset:3px}
.cartao-lanterna{background:radial-gradient(260px circle at var(--mx,50%) var(--my,50%), color-mix(in srgb, var(--cor) 26%, transparent), transparent 70%)}
.cartao-filete{background:linear-gradient(90deg, transparent, var(--cor), transparent);opacity:.7}
.cartao-ponto{background:var(--cor);box-shadow:0 0 10px var(--cor)}
.cartao-barra{background:linear-gradient(90deg, color-mix(in srgb, var(--cor) 55%, transparent), var(--cor));box-shadow:0 0 12px var(--cor);transition:width 1s cubic-bezier(.2,.8,.2,1)}
.cartao-ver{color:color-mix(in srgb, var(--cor) 75%, #0f172a)}
.dark .cartao-ver{color:color-mix(in srgb, var(--cor) 70%, #fff)}
@keyframes cartaoEntra{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.cartao-categoria{animation:none;transition:none}.cartao-categoria:hover{transform:none}}
`

/** Cor de destaque (mesma dos cartoes do Banco de imagens) de um tipo de
 * radiografia - usada para dar o mesmo visual a outras telas. */
export function corDestaqueCategoria(valor: string | null | undefined): string {
  if (valor === 'tomografia') return COR_TOMOGRAFIA
  if (valor === 'ressonancia') return COR_RESSONANCIA
  return SUBTIPOS_RX.find((c) => c.valor === valor)?.destaque ?? COR_RAIO_X
}
