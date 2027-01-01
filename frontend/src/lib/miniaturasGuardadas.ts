import { useEffect, useState } from 'react'

/** endereco da miniatura -> imagem ja baixada */
export type MiniaturasGuardadas = Map<string, string>

/**
 * RDX-316: as miniaturas ja baixadas NESTA visita a pagina, para a que volta a tela nao ser
 * pedida de novo. Ficam so na memoria da pagina, que as solta ao fechar (sair da conta
 * inclusive): nada vai para o disco do computador.
 */
export function useMiniaturasGuardadas(): MiniaturasGuardadas {
  const [guardadas] = useState<MiniaturasGuardadas>(() => new Map())
  useEffect(() => () => {
    guardadas.forEach((url) => URL.revokeObjectURL(url))
    guardadas.clear()
  }, [guardadas])
  return guardadas
}
