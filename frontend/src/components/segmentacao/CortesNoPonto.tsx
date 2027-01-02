'use client'

/** RDX-362: quem mostra os cortes diz como leva-los a um ponto lido no 3D da estrutura, que abre por cima. */
import { createContext } from 'react'

export interface LugarNoExame {
  /** mm do paciente; null em exame de cortes inclinados */
  paciente: [number, number, number] | null
  /** coluna, linha e corte do exame, a partir de 0 */
  voxel: [number, number, number]
}

export const CortesNoPonto = createContext<((lugar: LugarNoExame) => void) | null>(null)
