/**
 * PROTOCOLOS DE 1 CLIQUE (05/12/2026, Onda 1 do plano da Estacao).
 *
 * Cada protocolo arruma a Estacao para uma tarefa comum da odontologia:
 * disposicao dos quadros, quadro ativo, janela, espessura do corte,
 * ferramenta e predefinicao do 3D. Depois do clique tudo continua livre
 * para ajustar. Uso EDUCACIONAL (o Radix nao e validado para planejamento
 * clinico). Dados puros, testados em vitest/estacao-protocolos.test.ts.
 */
import type { NomeFerramenta } from './motor'
import type { ChaveJanela } from './escala'
import type { Predefinicao3d } from './transferencia'

export type LayoutEstacao = 'quatro' | 'principal' | 'tres' | 'um'
export type QuadroEstacao = 'axial' | 'sagital' | 'coronal' | 'tresD'
export type ModoProjecao = 'mip' | 'minip' | 'media'

export interface Protocolo {
  chave: 'implante' | 'terceiroMolar' | 'endodontia' | 'atm' | 'viasAereas'
  layout: LayoutEstacao
  ativo: QuadroEstacao
  janela: ChaveJanela
  /** 0 = corte fino */
  espessuraMm: number
  modo: ModoProjecao
  ferramenta: NomeFerramenta
  predefinicao3d: Predefinicao3d
}

export const PROTOCOLOS: readonly Protocolo[] = [
  // rebordo e altura ossea: corte de 1 mm (media tira o ruido sem esconder a cortical)
  { chave: 'implante', layout: 'quatro', ativo: 'axial', janela: 'osso', espessuraMm: 1, modo: 'media', ferramenta: 'distancia', predefinicao3d: 'osso' },
  // relacao das raizes com o canal mandibular: coronal, corte fino
  { chave: 'terceiroMolar', layout: 'quatro', ativo: 'coronal', janela: 'osso', espessuraMm: 0, modo: 'media', ferramenta: 'distancia', predefinicao3d: 'dentes' },
  // canais radiculares: janela de dentes, corte fino, axial
  { chave: 'endodontia', layout: 'quatro', ativo: 'axial', janela: 'dentes', espessuraMm: 0, modo: 'media', ferramenta: 'distancia', predefinicao3d: 'dentes' },
  // condilo: sagital grande, 2 mm em media
  { chave: 'atm', layout: 'principal', ativo: 'sagital', janela: 'osso', espessuraMm: 2, modo: 'media', ferramenta: 'linhas', predefinicao3d: 'osso' },
  // vias aereas: MinIP realca o ar; janela de partes moles
  { chave: 'viasAereas', layout: 'quatro', ativo: 'sagital', janela: 'partesMoles', espessuraMm: 5, modo: 'minip', ferramenta: 'area', predefinicao3d: 'viasAereas' },
]
