// N1-04 (RDX-064): a marca "não calibrado" acompanha todo numero em mm, mm2 ou
// mm3 ate o curador confirmar a escala. So quando se SABE que nao foi: marcar
// uma medida calibrada seria pior que nao marcar.
import { useTranslations } from 'next-intl'

export function useMarcaDeEscala() {
  const t = useTranslations('Escala')
  return (medida: string, calibrado: boolean | null | undefined) => (calibrado === false ? `${medida} (${t('naoCalibrado')})` : medida)
}
