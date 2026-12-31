'use client'

/**
 * AJUSTAR A LINHA ESCUDO ARRASTANDO (RDX-236, pedido do Luciano em 29/12/2026): quatro cantos e quatro lados no limite
 * que aparece no quadro, no axial, no sagital e no coronal. Grava ao soltar; Esc desiste. Pelo teclado, setas e Enter.
 * A conta esta em lib/linhaEscudo.ts (ajustarLimite); o servidor confere tudo de novo.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ajustarLimite, limiteNoCorte, tuboNoCorte, type Limite, type PlanoDoCorte } from '../../lib/linhaEscudo'
import type { Escudo } from '../../lib/segmentacoes'
import type { PedidoDaLinha } from './useLinhaEscudo'

interface Xy { x: number; y: number }
/** de que lado do limite: -1, 0 (no meio) ou 1 em cada direcao da imagem */
const ALCAS: [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
/** em pontos da tela: a area de clique, e quanto ela fica para fora, para nao tomar o lugar do pincel */
const TAMANHO = 24
const PARA_FORA = 13
/** parou de mexer nas setas: grava */
const ESPERA_DAS_SETAS_MS = 1200

export function useAlcasDoEscudo({ escudo, corteTc, largura, altura, area, naTela, noCorte, gravar, fora, parado, prender }: {
  escudo: Escudo | undefined
  corteTc: { plano: PlanoDoCorte; corte: number } | undefined
  largura: number
  altura: number
  /** o quadro, em pontos da tela */
  area: { largura: number; altura: number } | null
  /** fracao da imagem -> pontos do quadro */
  naTela: (x: number, y: number) => Xy | null
  /** pontos da janela -> fracao da imagem */
  noCorte: (clientX: number, clientY: number) => Xy | null
  gravar: (mudanca: PedidoDaLinha) => Promise<boolean>
  /** outra coisa usa o quadro: sem alcas */
  fora: boolean
  parado: boolean
  /** no meio do ajuste, o corte nao muda */
  prender: (sim: boolean) => void
}) {
  const t = useTranslations('Segmentacao')
  const [novo, setNovo] = useState<Limite | null>(null)
  const novoAgora = useRef(novo)
  const mudar = (l: Limite | null) => { novoAgora.current = l; setNovo(l) }
  const arrasto = useRef<{ alca: [number, number]; de: Xy; limite: Limite; ponteiro: number } | null>(null)
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [gravando, setGravando] = useState(false)
  const gravandoAgora = useRef(false)
  /** fomos nos que prendemos o corte: um traco que comeca depois tem a propria trava */
  const presa = useRef(false)
  const [comSetas, setComSetas] = useState(false)

  const { plano, corte } = corteTc ?? {}
  const vale = !!escudo?.ligada && !fora && !!largura
  // pelo conteudo: a lista relida traz outro objeto com a mesma linha, e o arrasto se perderia
  const qual = escudo && JSON.stringify([escudo.pontos, escudo.sagital ?? null, escudo.coronal ?? null, escudo.corte_inicial, escudo.corte_final])
  const limite = useMemo(
    () => (vale && plano && corte !== undefined ? limiteNoCorte(tuboNoCorte(escudo!, plano, corte, largura, altura), largura, altura) : null),
    [vale, qual, plano, corte, largura, altura], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const mudanca = limite && novo && plano ? ajustarLimite(escudo!, plano, limite, novo) : null

  function segurar() {
    presa.current = true
    prender(true)
  }
  function largar() {
    clearTimeout(espera.current)
    arrasto.current = null
    if (presa.current) prender(false)
    presa.current = false
  }
  const desistir = () => { largar(); mudar(null) }
  async function confirmar() {
    const pedido = novoAgora.current && limite && plano ? ajustarLimite(escudo!, plano, limite, novoAgora.current) : {}
    largar()
    if (Object.keys(pedido).length === 0) { mudar(null); return }
    gravandoAgora.current = true
    setGravando(true) // o limite novo fica na tela ate o servidor responder
    try { await gravar(pedido) } finally { mudar(null); gravandoAgora.current = false; setGravando(false) }
  }
  const agora = useRef({ desistir, confirmar, largar })
  agora.current = { desistir, confirmar, largar }

  // Esc vale mesmo com o foco fora da alca. E o corte nao passa pelo teclado no meio do ajuste (Curadoria)
  const ajustando = novo !== null && !gravando
  useEffect(() => {
    if (!ajustando) return
    const tecla = (ev: KeyboardEvent) => {
      if (!/^(Escape|Page(Up|Down))$/.test(ev.key)) return
      ev.preventDefault()
      ev.stopPropagation()
      if (ev.key === 'Escape') agora.current.desistir()
    }
    // depois das setas, um traco: a trava passa a ser dele. O foco sai da alca em seguida, e o ajuste grava
    const apertou = (ev: Event) => {
      if (arrasto.current || !presa.current || (ev.target as Element | null)?.closest?.('[data-alca-do-escudo]')) return
      presa.current = false
      prender(false)
    }
    window.addEventListener('keydown', tecla, true)
    window.addEventListener('pointerdown', apertou, true)
    return () => {
      window.removeEventListener('keydown', tecla, true)
      window.removeEventListener('pointerdown', apertou, true)
    }
  }, [ajustando]) // eslint-disable-line react-hooks/exhaustive-deps
  // Outra estrutura, outro corte ou outra ferramenta no meio do ajuste. O arrasto pela metade nao vale; o que ja foi
  // movido pelas setas e trabalho feito, e grava (`gravar` e o desta estrutura, nao o da nova)
  useEffect(() => () => {
    const feito = novoAgora.current
    if (!feito || gravandoAgora.current) return
    const pedido = !arrasto.current && limite && plano ? ajustarLimite(escudo!, plano, limite, feito) : {}
    agora.current.desistir()
    if (Object.keys(pedido).length > 0) void gravar(pedido)
  }, [limite]) // eslint-disable-line react-hooks/exhaustive-deps

  /** o lado pego anda; nao passa do outro nem sai da imagem */
  function andar([ax, ay]: [number, number], l: Limite, dx: number, dy: number): Limite {
    const [mx, my] = [2 / largura + 0.02, 2 / altura + 0.02]
    const entre = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
    return {
      x0: ax < 0 ? entre(l.x0 + dx, 0, Math.max(0, l.x1 - mx)) : l.x0,
      x1: ax > 0 ? entre(l.x1 + dx, Math.min(1, l.x0 + mx), 1) : l.x1,
      y0: ay < 0 ? entre(l.y0 + dy, 0, Math.max(0, l.y1 - my)) : l.y0,
      y1: ay > 0 ? entre(l.y1 + dy, Math.min(1, l.y0 + my), 1) : l.y1,
    }
  }

  /** setas: na direcao da tela, mesmo com a imagem virada; um ponto da imagem por vez */
  function comTecla(ev: React.KeyboardEvent, alca: [number, number]) {
    const seta = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[ev.key]
    if (!seta && !(novo && (ev.key === 'Enter' || ev.key === ' '))) return
    ev.preventDefault()
    ev.stopPropagation()
    if (parado || gravando || !limite || arrasto.current) return
    if (!seta) { void confirmar(); return }
    const [o, h, v] = [naTela(0, 0), naTela(1, 0), naTela(0, 1)]
    if (!o || !h || !v) return
    const rumo = (p: Xy) => Math.sign(Math.round((p.x - o.x) * seta[0] + (p.y - o.y) * seta[1]))
    const passo = ev.shiftKey ? 10 : 1
    segurar()
    setComSetas(true)
    mudar(andar(alca, novoAgora.current ?? limite, (rumo(h) * passo) / largura, (rumo(v) * passo) / altura))
    clearTimeout(espera.current)
    espera.current = setTimeout(() => void agora.current.confirmar(), ESPERA_DAS_SETAS_MS)
  }

  const l = novo ?? limite
  const cabe = (p: Xy) => !!area && p.x >= 0 && p.y >= 0 && p.x <= area.largura && p.y <= area.altura
  /** onde fica cada alca na tela: o meio dela, ja preso ao quadro */
  function lugarDa([ax, ay]: [number, number]) {
    if (!l || !area) return null
    const ponto = (a: number, b: number) => naTela(l.x0 + ((a + 1) / 2) * (l.x1 - l.x0), l.y0 + ((b + 1) / 2) * (l.y1 - l.y0))
    const [centro, meioDoLado] = [ponto(0, 0), ponto(ax, ay)]
    if (!centro || !meioDoLado) return null
    const canto = ax !== 0 && ay !== 0
    const pega = arrasto.current?.alca[0] === ax && arrasto.current.alca[1] === ay
    // o meio da parte do lado que esta a vista: com zoom, o meio do lado pode estar fora do quadro
    const daLinha = canto ? [meioDoLado] : Array.from({ length: 21 }, (_, i) => ponto(ax || (i - 10) / 10, ay || (i - 10) / 10)!).filter(cabe)
    // a que esta na mao nunca some: levada para fora do quadro, fica encostada na borda dele
    const onde = daLinha[Math.floor(daLinha.length / 2)] ?? (pega ? meioDoLado : null)
    if (!onde || (!cabe(onde) && !pega)) return null
    const [rx, ry] = [meioDoLado.x - centro.x, meioDoLado.y - centro.y]
    const [sx, sy] = [Math.abs(rx) < 1 ? 0 : Math.sign(rx), Math.abs(ry) < 1 ? 0 : Math.sign(ry)]
    const dentro = (v: number, total: number) => Math.max(TAMANHO / 2, Math.min(total - TAMANHO / 2, v))
    return { ax, ay, canto, pega, sx, sy, x: dentro(onde.x + sx * PARA_FORA, area.largura), y: dentro(onde.y + sy * PARA_FORA, area.altura) }
  }
  const lugares = ALCAS.map(lugarDa).filter((a) => a !== null)
  /** a do meio so aparece onde nao cobre a de um canto (limite estreito, ou encostado na borda do quadro): o canto ajusta os
   *  dois lados. Era por tamanho, 66 pontos, e faltavam as de cima e de baixo num dente a 100% de zoom (RDX-241) */
  const cobreCanto = (a: Xy) => lugares.some((c) => c.canto && Math.abs(c.x - a.x) < TAMANHO - 0.01 && Math.abs(c.y - a.y) < TAMANHO - 0.01)
  const alcas = lugares.filter((a) => a.canto || a.pega || !cobreCanto(a)).map(({ ax, ay, sx, sy, x, y }) => {
    const nome = `${sy < 0 ? 'cima' : sy > 0 ? 'baixo' : ''}${sx < 0 ? 'Esquerda' : sx > 0 ? 'Direita' : ''}`
    return (
      <button
        key={`${ax}${ay}`}
        type="button"
        data-alca-do-escudo={nome.charAt(0).toLowerCase() + nome.slice(1)}
        aria-label={t('escudo.alca', { onde: nome.charAt(0).toLowerCase() + nome.slice(1) })}
        title={t('escudo.alcaDica')}
        aria-disabled={parado || gravando}
        className="group absolute z-[5] flex touch-none items-center justify-center outline-none aria-disabled:opacity-50"
        style={{
          width: TAMANHO, height: TAMANHO,
          left: x - TAMANHO / 2,
          top: y - TAMANHO / 2,
          cursor: sx === 0 ? 'ns-resize' : sy === 0 ? 'ew-resize' : sx === sy ? 'nwse-resize' : 'nesw-resize',
        }}
        onMouseDown={(ev) => ev.preventDefault()} // o teclado continua com o quadro
        onPointerDown={(ev) => {
          if (ev.button !== 0 || parado || gravando || arrasto.current || !limite) return
          const p = noCorte(ev.clientX, ev.clientY)
          if (!p) return
          clearTimeout(espera.current)
          ev.currentTarget.setPointerCapture(ev.pointerId)
          segurar()
          setComSetas(false)
          arrasto.current = { alca: [ax, ay], de: p, limite: novoAgora.current ?? limite, ponteiro: ev.pointerId }
          mudar(arrasto.current.limite)
        }}
        onPointerMove={(ev) => {
          const a = arrasto.current
          const p = a?.ponteiro === ev.pointerId && noCorte(ev.clientX, ev.clientY)
          if (a && p) mudar(andar(a.alca, a.limite, p.x - a.de.x, p.y - a.de.y))
        }}
        onPointerUp={(ev) => { if (arrasto.current?.ponteiro === ev.pointerId) void confirmar() }}
        onPointerCancel={(ev) => { if (arrasto.current?.ponteiro === ev.pointerId) desistir() }}
        onLostPointerCapture={(ev) => { if (arrasto.current?.ponteiro === ev.pointerId) desistir() }}
        onKeyDown={(ev) => comTecla(ev, [ax, ay])}
        onBlur={() => { if (novoAgora.current && !arrasto.current && !gravandoAgora.current) void confirmar() }}
      >
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm border-2 border-[#0b1220] bg-white group-hover:scale-125 group-focus-visible:scale-125 group-focus-visible:ring-2 group-focus-visible:ring-sky-400" />
      </button>
    )
  })
  const dito = novo && comSetas ? t('escudo.medida', { largura: Math.round((novo.x1 - novo.x0) * largura), altura: Math.round((novo.y1 - novo.y0) * altura) }) : ''
  return {
    escudo: mudanca ? { ...escudo!, ...mudanca } : escudo,
    ajustando,
    alcas: l && area && <>{alcas}<p role="status" className="sr-only">{dito}</p></>,
  }
}
