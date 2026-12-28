// Liga a Estacao ao caderno de medidas da serie (RDX-036). Ver medidasGuardadas.ts.
import { useCallback, useRef, useState } from 'react'
import type { Cena } from './cena'
import { cadernoDaSerie, type CadernoDeMedidas, type EstadoDasMedidas, type MedidaGuardada } from './medidasGuardadas'

export interface SituacaoDoCaderno { estado: EstadoDasMedidas; salvaEm: Date | null; autor: string; descartadas: number }

export function useMedidasGuardadas() {
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [situacao, setSituacao] = useState<SituacaoDoCaderno | null>(null)
  const nomesAgora = useRef(nomes)
  const aberto = useRef<{ caderno: CadernoDeMedidas; cena: Cena } | null>(null)

  const trocarNomes = useCallback((novos: Record<string, string>) => {
    nomesAgora.current = novos
    setNomes(novos)
  }, [])

  /** a tela mudou: o que vale agora vai para o caderno */
  const anotar = useCallback(() => {
    const itens = aberto.current?.cena.medidasParaGuardar?.()
    if (itens) aberto.current?.caderno.mudar(itens.map((m) => ({ ...m, nome: nomesAgora.current[m.uid] ?? '' })))
  }, [])

  /** a cena da serie abriu; devolve como desligar */
  const ligar = useCallback((cena: Cena, serie: string) => {
    const caderno = cadernoDaSerie(serie)
    const este = { caderno, cena }
    aberto.current = este
    const mostrar = () => setSituacao({ estado: caderno.estado, salvaEm: caderno.salvaEm, autor: caderno.autor, descartadas: caderno.descartadas })
    const parar = caderno.ouvir(mostrar)
    const fechar = caderno.abrir((itens: MedidaGuardada[]) => {
      // so os nomes desta lista: os de quem usou a pagina antes nao podem ficar
      trocarNomes(Object.fromEntries(itens.map((m) => [m.uid, m.nome])))
      cena.porMedidas?.(itens)
    })
    mostrar()
    return () => {
      parar()
      fechar()
      if (aberto.current === este) aberto.current = null
    }
  }, [trocarNomes])

  const nomear = useCallback((uid: string, nome: string) => {
    trocarNomes({ ...nomesAgora.current, [uid]: nome })
    anotar()
  }, [anotar, trocarNomes])

  return { nomes, trocarNomes, situacao, anotar, ligar, nomear, caderno: () => aberto.current?.caderno ?? null }
}
