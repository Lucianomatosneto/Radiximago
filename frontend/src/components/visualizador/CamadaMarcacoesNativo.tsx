'use client'

/**
 * CAMADA DE MARCACOES do visor 2D nativo (13/12/2026).
 *
 * Desenha as marcacoes (do curador e as SUGERIDAS pelo revisor) por cima do
 * visor nativo, acompanhando zoom/mover/giro. Reaproveita a MESMA geometria do
 * Radix (`geometriaMarcacao`): a unica diferenca e a funcao `paraTela`, que aqui
 * vem do Cornerstone (vista do visor), em vez do tamanho fixo da miniatura.
 *
 * Por que isto existe: na Curadoria as marcacoes sao uma camada nativa; ja na
 * segunda opiniao (e na Pesquisa) elas eram desenhadas DENTRO do OHIF. Para o
 * visor nativo substituir o OHIF nessas telas, ele precisa desenhar as marcacoes
 * - e e o que esta camada faz.
 */
import { useEffect, useState } from 'react'
import { geometriaMarcacao, corMarcacao, type Marcacao } from '../../lib/marcacoes'
import type { Visor2d } from '../../lib/estacao/motor2d'

const ROSA_SUGERIDA = '#F472B6'

export default function CamadaMarcacoesNativo({
  visor,
  marcacoes,
  sugeridas = [],
  mostrar,
}: {
  visor: Visor2d | null
  marcacoes: Marcacao[]
  sugeridas?: Marcacao[]
  /** mostra/esconde as marcacoes do curador (as sugeridas aparecem sempre) */
  mostrar: boolean
}) {
  // re-desenha quando a vista muda (zoom/mover/giro/tamanho)
  const [, forcar] = useState(0)
  useEffect(() => {
    if (!visor) return
    return visor.assinarVista(() => forcar((n) => n + 1))
  }, [visor])

  const vista = visor?.vista() ?? null
  if (!vista) return null

  const paraTela = (rx: number, ry: number): [number, number] =>
    vista.paraTela(rx, ry) ?? [NaN, NaN]

  const curador = mostrar ? marcacoes : []
  const itens = [
    ...curador.map((m, i) => ({ m, numero: i + 1, sugerida: false })),
    ...sugeridas.map((m, i) => ({ m, numero: i + 1, sugerida: true })),
  ]

  return (
    <svg
      width={vista.largura}
      height={vista.altura}
      className="pointer-events-none absolute inset-0 overflow-visible"
      aria-hidden="true"
    >
      {itens.map(({ m, numero, sugerida }, k) => {
        const g = geometriaMarcacao(m, paraTela)
        if (!Number.isFinite(g.selo[0]) || !Number.isFinite(g.pontos[0]?.[0])) return null
        const cor = sugerida ? ROSA_SUGERIDA : corMarcacao(m)
        return (
          <g key={m.id ?? k}>
            <path
              d={g.caminho}
              fill="none"
              stroke={cor}
              strokeWidth={2}
              strokeDasharray={sugerida ? '5 3' : undefined}
            />
            {g.seta && <path d={g.seta.ponta} fill="none" stroke={cor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <circle cx={g.selo[0]} cy={g.selo[1]} r={11} fill={cor} stroke="#0b1220" strokeWidth={2} />
            <text x={g.selo[0]} y={g.selo[1]} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={700} fill="#0b1220">
              {numero}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
