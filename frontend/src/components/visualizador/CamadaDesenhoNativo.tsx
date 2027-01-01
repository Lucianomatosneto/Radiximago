'use client'

/**
 * CAMADA DE DESENHO do visor 2D nativo (14/12/2026, Fatia 2).
 *
 * Deixa o curador DESENHAR uma marcação (oval/retângulo/seta) sobre o visor
 * nativo: pressiona, arrasta e solta. Enquanto arrasta, mostra a prévia na
 * tela; ao soltar, converte os dois pontos para a coordenada RELATIVA da
 * imagem (telaParaImagem, que acompanha zoom/mover/giro) e cria a Marcacao.
 *
 * O descritor (DeCS) e a gravação entram nas fatias seguintes; aqui só se
 * desenha e se emite a marcação pronta (onCriar).
 */
import { useRef, useState } from 'react'
import { construirMarcacao } from '../../lib/estacao/desenho2d'
import type { Marcacao, TipoMarcacao } from '../../lib/marcacoes'
import type { Visor2d } from '../../lib/estacao/motor2d'

const COR_PREVIA = '#38bdf8'

export default function CamadaDesenhoNativo({
  visor,
  forma,
  onCriar,
}: {
  visor: Visor2d | null
  /** forma a desenhar (o seletor fica em quem usa a camada) */
  forma: TipoMarcacao
  /** chamada com a marcação pronta (coords relativas 0-1) ao soltar */
  onCriar: (m: Marcacao) => void
}) {
  const areaRef = useRef<HTMLDivElement | null>(null)
  // ponto inicial: em pixels de tela (prévia) e em coord. relativa da imagem
  const inicioRef = useRef<{ tela: [number, number]; img: [number, number] } | null>(null)
  const [previa, setPrevia] = useState<{ ix: number; iy: number; fx: number; fy: number } | null>(null)

  const posTela = (e: React.PointerEvent): [number, number] => {
    const r = areaRef.current?.getBoundingClientRect()
    return [e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0)]
  }

  const aoPressionar = (e: React.PointerEvent) => {
    const vista = visor?.vista()
    if (!vista) return
    const tela = posTela(e)
    const img = vista.telaParaImagem(tela[0], tela[1])
    if (!img) return
    inicioRef.current = { tela, img }
    setPrevia({ ix: tela[0], iy: tela[1], fx: tela[0], fy: tela[1] })
    try { areaRef.current?.setPointerCapture(e.pointerId) } catch { /* jsdom pode nao ter */ }
  }

  const aoMover = (e: React.PointerEvent) => {
    if (!inicioRef.current) return
    const [fx, fy] = posTela(e)
    setPrevia((p) => (p ? { ...p, fx, fy } : p))
  }

  const aoSoltar = (e: React.PointerEvent) => {
    const ini = inicioRef.current
    const vista = visor?.vista()
    inicioRef.current = null
    setPrevia(null)
    if (!ini || !vista) return
    const [fx, fy] = posTela(e)
    const img = vista.telaParaImagem(fx, fy)
    if (!img) return
    const m = construirMarcacao(forma, ini.img, img)
    if (m) onCriar(m)
  }

  return (
    <div
      ref={areaRef}
      className="absolute inset-0 z-[5] cursor-crosshair touch-none"
      data-testid="camada-desenho-nativo"
      onPointerDown={aoPressionar}
      onPointerMove={aoMover}
      onPointerUp={aoSoltar}
    >
      {previa && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <Previa forma={forma} {...previa} />
        </svg>
      )}
    </div>
  )
}

function Previa({ forma, ix, iy, fx, fy }: { forma: TipoMarcacao; ix: number; iy: number; fx: number; fy: number }) {
  if (forma === 'seta') {
    const ang = Math.atan2(fy - iy, fx - ix)
    const t = 12
    const ab = (28 * Math.PI) / 180
    return (
      <>
        <line x1={ix} y1={iy} x2={fx} y2={fy} stroke={COR_PREVIA} strokeWidth={2} strokeLinecap="round" />
        <path
          d={`M${fx - t * Math.cos(ang - ab)},${fy - t * Math.sin(ang - ab)} L${fx},${fy} L${fx - t * Math.cos(ang + ab)},${fy - t * Math.sin(ang + ab)}`}
          fill="none"
          stroke={COR_PREVIA}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    )
  }
  const x = Math.min(ix, fx)
  const y = Math.min(iy, fy)
  const w = Math.abs(fx - ix)
  const h = Math.abs(fy - iy)
  if (forma === 'oval') {
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill="none" stroke={COR_PREVIA} strokeWidth={2} />
  }
  return <rect x={x} y={y} width={w} height={h} fill="none" stroke={COR_PREVIA} strokeWidth={2} />
}
