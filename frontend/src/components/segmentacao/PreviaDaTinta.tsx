import type { Segmentacao } from '../../lib/segmentacoes'

/** a pintura de um corte como veio na lista do exame, na cor dela, antes de a mascara ser aberta (RDX-209) */
export default function PreviaDaTinta({ chave, pintura }: { chave: string; pintura: Pick<Segmentacao, 'cor' | 'mascara'> }) {
  const mascara = `url("${pintura.mascara}")`
  return <div data-previa-da-tinta={chave} className="absolute inset-0" style={{ backgroundColor: pintura.cor, maskImage: mascara, maskSize: '100% 100%', WebkitMaskImage: mascara, WebkitMaskSize: '100% 100%' }} />
}
