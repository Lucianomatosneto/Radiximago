import { useLayoutEffect, useRef } from 'react'
import type { MascarasAbertas } from '../../lib/mascarasAbertas'
import type { Segmentacao } from '../../lib/segmentacoes'

/** A pintura de um corte como veio na lista do exame, na cor dela, antes de a mascara ser aberta (RDX-209).
 *  Desenhada em pontos, antes de o navegador mostrar o corte. Ate a versao 216 a tinta era recortada por CSS (mask-image):
 *  o navegador abre essa imagem depois, por conta propria, e a tela nao tem como saber se ela apareceu (RDX-231). */
export default function PreviaDaTinta({ chave, pintura: { cor, mascara }, abertas, nitida, aoAbrir }: { chave: string; pintura: Pick<Segmentacao, 'cor' | 'mascara'>; abertas: MascarasAbertas; nitida: boolean; /** a pintura acabou de abrir: quem a mostra refaz a conta do que falta */ aoAbrir: () => void }) {
  const tela = useRef<HTMLCanvasElement>(null)
  const avisarQuemMostra = useRef(aoAbrir)
  avisarQuemMostra.current = aoAbrir
  useLayoutEffect(() => {
    const jaEstava = abertas.aberta(mascara)
    const img = abertas.abrir(mascara)
    const desenhar = () => {
      const c = tela.current
      const ctx = c?.getContext('2d', { willReadFrequently: true }) // na memoria comum, como as folhas do corte
      if (!c || !ctx || !img.naturalWidth) return
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      ctx.drawImage(img, 0, 0)
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = cor
      ctx.fillRect(0, 0, c.width, c.height)
      if (!jaEstava) avisarQuemMostra.current()
    }
    if (img.complete) { desenhar(); return }
    img.addEventListener('load', desenhar)
    return () => img.removeEventListener('load', desenhar)
  }, [abertas, cor, mascara])
  return <span aria-hidden="true"><canvas ref={tela} data-previa-da-tinta={chave} className="pointer-events-none absolute inset-0 h-full w-full" style={{ imageRendering: nitida ? 'pixelated' : 'auto' }} /></span>
}
