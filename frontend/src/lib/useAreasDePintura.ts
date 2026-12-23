// RDX-060: quantas estruturas ha em cada area de pintura do exame (a pessoal e a
// da ficha). Cada tela so mostra a sua; o total serve para avisar da outra.
import { useEffect, useState } from 'react'
import { contarAreasDePintura, ouvirEstruturas, type TotaisDasAreas } from './segmentacoes'

// O pintor e remontado a cada corte: comeca pelo ultimo total, sem piscar. Sem
// nenhum pintor aberto o total e esquecido (outra pessoa pode entrar na aba).
let ultimo: { ficha: number; totais: TotaisDasAreas } | null = null
let abertos = 0

export function useAreasDePintura(ficha: number): TotaisDasAreas | null {
  const [areas, setAreas] = useState(ultimo)
  useEffect(() => {
    let pedido = 0
    const ler = async () => {
      const meu = ++pedido
      const totais = await contarAreasDePintura(ficha)
      if (meu !== pedido || !totais) return // saiu, ha pedido mais novo, ou falhou: fica o que se sabia
      ultimo = { ficha, totais }
      setAreas(ultimo)
    }
    abertos += 1
    void ler()
    // na mesma pagina (Estacao e Curadoria ficam montadas juntas) e em outra aba
    const parar = ouvirEstruturas((qual) => { if (qual === null || qual === ficha) void ler() })
    window.addEventListener('focus', ler)
    return () => {
      pedido = -1
      parar()
      window.removeEventListener('focus', ler)
      abertos -= 1
      setTimeout(() => { if (abertos === 0) ultimo = null })
    }
  }, [ficha])
  return areas?.ficha === ficha ? areas.totais : null
}
