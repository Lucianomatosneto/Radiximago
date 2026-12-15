'use client'

/**
 * CAMADA DE ESTRUTURAS PINTADAS do visor 2D nativo (14/12/2026).
 *
 * Mostra as estruturas que o curador pintou (reusa `CamadaSegmentacoes`) por
 * cima do visor nativo, ACOMPANHANDO o zoom/mover do visor: a caixa da mascara
 * e posicionada no retangulo que a imagem ocupa na tela AGORA, usando a projecao
 * do proprio Cornerstone (`vista.paraTela`). Assim a cor "gruda" na estrutura
 * mesmo com zoom, igual a `CamadaMarcacoesNativo` faz com as marcacoes.
 *
 * Observacao (etapa 1): o GIRO da imagem nao e tratado aqui - sem rotacao a cor
 * fica no lugar certo; com rotacao ficaria desalinhada (fica para uma proxima
 * etapa, se necessario). A caixa estende-se alem do quadro quando ha zoom; o
 * proprio quadro (overflow-hidden) recorta o excesso.
 */
import { useEffect, useState } from 'react'
import CamadaSegmentacoes from '../segmentacao/CamadaSegmentacoes'
import type { Segmentacao } from '../../lib/segmentacoes'
import type { Visor2d } from '../../lib/estacao/motor2d'

export default function CamadaSegmentacoesNativo({
  visor,
  segmentacoes,
  mostrar,
  opacidade = 0.35,
}: {
  visor: Visor2d | null
  segmentacoes: Segmentacao[]
  /** mostra/esconde as estruturas pintadas */
  mostrar: boolean
  opacidade?: number
}) {
  // re-posiciona quando a vista muda (zoom/mover/giro/tamanho)
  const [, forcar] = useState(0)
  useEffect(() => {
    if (!visor) return
    return visor.assinarVista(() => forcar((n) => n + 1))
  }, [visor])

  const vista = visor?.vista() ?? null
  if (!vista || !mostrar || segmentacoes.length === 0) return null

  // retangulo que a imagem ocupa na tela agora: cantos (0,0) e (1,1) projetados
  const tl = vista.paraTela(0, 0)
  const br = vista.paraTela(1, 1)
  if (!tl || !br || !Number.isFinite(tl[0]) || !Number.isFinite(tl[1]) || !Number.isFinite(br[0]) || !Number.isFinite(br[1])) {
    return null
  }
  const left = Math.min(tl[0], br[0])
  const top = Math.min(tl[1], br[1])
  const width = Math.abs(br[0] - tl[0])
  const height = Math.abs(br[1] - tl[1])
  if (!(width > 0) || !(height > 0)) return null

  return (
    <div className="pointer-events-none absolute overflow-hidden" style={{ left, top, width, height }} aria-hidden="true">
      <CamadaSegmentacoes segmentacoes={segmentacoes} opacidade={opacidade} />
    </div>
  )
}
