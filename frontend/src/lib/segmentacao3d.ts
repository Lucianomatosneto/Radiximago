// RECONSTRUCAO 3D DA ESTRUTURA PINTADA NA TOMOGRAFIA (Documento Mestre,
// Parte 5, 05/12/2026).
//
// O curador pinta a mesma estrutura (pelo NOME, ex.: "Dente 36") em varios
// cortes. O servidor junta esses cortes num volume no grid da propria
// tomografia (backend/app/modules/segmentacao3d.py) e devolve a caixa em
// volta da estrutura, com 1 bit por voxel. Aqui: buscar, desempacotar e
// agrupar as pinturas por estrutura. O desenho em 3D fica em
// components/segmentacao/cena3dEstrutura.ts (vtk.js).

import { fetchOuNulo } from './fetchSeguro'
import type { Segmentacao } from './segmentacoes'

const API = process.env.NEXT_PUBLIC_API_URL

export interface Estrutura3d {
  curation_id: number
  nome: string
  dente: number | null
  cor: string
  /** quantos cortes foram pintados em cada plano */
  cortes_pintados: Record<string, number>
  interpolado: boolean
  /** caixa em volta da estrutura: x, y, z (voxels) */
  dimensoes: [number, number, number]
  /** tamanho do voxel em mm: x, y, z (o mesmo da tomografia) */
  espacamento_mm: [number, number, number]
  /** posicao da caixa dentro da tomografia, em mm */
  origem_mm: [number, number, number]
  voxels_pintados: number
  volume_mm3: number
  calibrado?: boolean | null
  /** o arquivo nao informa o tamanho do pixel, e ninguem calibrou: vale 1 mm so para montar */
  pixel_provisorio?: boolean
  /** base64, 1 bit por voxel, x mais rapido */
  dados: string
  /** onde o grid da tomografia comeca no sistema do paciente (mm); null se
   * os cortes forem inclinados (a Estacao nao sobrepoe) */
  grade_paciente_mm?: [number, number, number] | null
  /** RDX-362: densidade (HU ou estimativa) so dos voxels pintados, na ordem da caixa; int16 em base64 */
  tons?: string
  tons_em_hu?: boolean
  /** RDX-364: o mesmo, de todos os voxels da caixa */
  tons_da_caixa?: string
  /** RDX-366: onde a tinta nova nao pode entrar (outras estruturas, fora da linha escudo); como `dados` */
  ocupados?: string
}

export async function buscarEstrutura3d(curationId: number, nome: string, interpolar = true, pessoal = false, tons = false, tonsDaCaixa = false, ocupados = false): Promise<Estrutura3d> {
  const params = new URLSearchParams({ nome, interpolar: interpolar ? 'true' : 'false', ...(pessoal ? { pessoal: 'true' } : {}), ...(tons ? { tons: 'true' } : {}), ...(tonsDaCaixa ? { tons_da_caixa: 'true' } : {}), ...(ocupados ? { ocupados: 'true' } : {}) })
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}/estrutura3d?${params}`, { credentials: 'include', cache: 'no-store' })
  if (!r) throw new Error('Sem conexão com o servidor. Tente de novo.')
  if (!r.ok) {
    let detalhe = 'Não foi possível montar o 3D desta estrutura.'
    try {
      const j = await r.json()
      if (typeof j?.detail === 'string') detalhe = j.detail
    } catch {
      // sem corpo legivel
    }
    throw new Error(detalhe)
  }
  return r.json()
}

/** o inverso de desempacotarVoxels */
export function empacotarVoxels(voxels: Uint8Array): string {
  const bytes = new Uint8Array(Math.ceil(voxels.length / 8))
  voxels.forEach((v, i) => { if (v) bytes[i >> 3] |= 1 << (i & 7) })
  let texto = ''
  for (let i = 0; i < bytes.length; i += 8192) texto += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(texto)
}

export interface VolumeEstrutura { volume_mm3: number; volume_cm3: number; uso: string; aviso?: string | null; calibrado?: boolean | null }

/** 20/12/2026 (C-3): volume (mm3/cm3) da estrutura pintada, SEM montar o 3D
 *  pesado — para ver o volume sem abrir a tela 3D. So ensino e pesquisa;
 *  gateado no servidor (devolve null quando o recurso esta indisponivel). */
export async function buscarVolumeEstrutura(curationId: number, nome: string, pessoal = false): Promise<VolumeEstrutura | null> {
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}/estrutura-volume?${new URLSearchParams({ nome, ...(pessoal ? { pessoal: 'true' } : {}) })}`, { credentials: 'include', cache: 'no-store' })
  if (!r || !r.ok) return null
  return r.json()
}

export interface SerieSubtraida { serie_uid: string; total_cortes: number; cortes_alterados: number; item_id: number; uso: string }

/** 20/12/2026 (C-3): gera na PASTA pessoal uma série derivada a partir da
 *  estrutura pintada. So ensino e pesquisa; gateado no servidor. Devolve a
 *  série gerada, ou null (recurso desligado / sem acesso), ou lança com a
 *  mensagem do servidor.
 *  - 'subtrair-estrutura' -> cópia sem a estrutura (voxels -> ar; o resto fica)
 *  - 'extrair-estrutura'  -> só a estrutura (HU reais dentro; ar fora) */
async function _derivarEstrutura(curationId: number, nome: string, rota: 'subtrair-estrutura' | 'extrair-estrutura', erroPadrao: string, interpolar = true, pessoal = false): Promise<SerieSubtraida | null> {
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}/${rota}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome, interpolar, pessoal }),
  })
  if (!r) return null
  if (r.status === 404) return null  // recurso desligado ou estrutura/ficha fora de alcance
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || erroPadrao)
  return r.json()
}

export const subtrairEstrutura = (curationId: number, nome: string, interpolar = true, pessoal = false) =>
  _derivarEstrutura(curationId, nome, 'subtrair-estrutura', 'Não foi possível gerar a série sem a estrutura.', interpolar, pessoal)

export const extrairEstrutura = (curationId: number, nome: string, interpolar = true, pessoal = false) =>
  _derivarEstrutura(curationId, nome, 'extrair-estrutura', 'Não foi possível gerar a série só da estrutura.', interpolar, pessoal)

/** 1 bit por voxel (ordem "little": o bit 0 do byte e o 1o voxel) -> 0/1. */
export function desempacotarVoxels(dados: string, total: number): Uint8Array {
  const bin = atob(dados)
  const saida = new Uint8Array(total)
  for (let i = 0; i < total; i++) {
    const byte = bin.charCodeAt(i >> 3)
    saida[i] = (byte >> (i & 7)) & 1
  }
  return saida
}

export interface GrupoEstrutura {
  /** nome em minusculas, sem espacos nas pontas: a chave da estrutura */
  chave: string
  nome: string
  dente: number | null
  cor: string
  /** cortes com pintura (todos os planos); 0 = a estrutura esta vazia */
  cortes: number
  planos: string[]
}

/** a cor do dente no 3D: branco levemente quente, para a sombra desenhar o relevo */
export const BRANCO_DO_DENTE = '#f2efe6'

/**
 * A estrutura e um dente? (RDX-179) O tipo escolhido ao criar nao fica guardado: vale o nome que o
 * sistema sugere, nos 4 idiomas. Com nome livre, vale ter numero de dente e nao trazer o nome de
 * outra coisa que tambem leva o numero (`NAO_E_DENTE`). Errar so muda a cor de abrir, que se troca.
 */
const NAO_E_DENTE = new RegExp(`\\b(${[
  'cana(l|is|les|ls|ux)', 'conductos?', 'polpas?', 'pulp(a|as|e|es|s)?', 'implant(e|es|s)?',
  'lesao', 'lesoes', 'lesion(s|es)?', 'restauracao', 'restauracoes', 'restauracion(es)?', 'restorations?', 'restaurations?',
  'os', 'ossos?', 'bones?', 'huesos?', 'others?', 'outr[ao]s?', 'otr[ao]s?', 'autres?',
  'caries?', 'cavit(y|ies)', 'seios?', 'sinus(es)?', 'senos?', 'nervos?', 'nervios?', 'nerves?', 'nerfs?',
  'cistos?', 'cysts?', 'quistes?', 'kystes?', 'abscess(o|os|es)?', 'abscesos?', 'abces', 'fraturas?', 'fracturas?', 'fractures?',
  'enxertos?', 'grafts?', 'injertos?', 'greff(e|es|on|ons)', 'pinos?', 'posts?', 'pernos?', 'parafusos?', 'screws?', 'tornillos?',
  'forames?', 'foram(en|ens|ina)', 'gengivas?', 'gingiva', 'encias?', 'gencives?',
  'abcessos?', 'conduits?', 'camaras?', 'chambres?', 'granulomas?', 'granulomes?', 'reabsorcao', 'resorptions?', 'reabsorcion', 'ligament(o|s|os)?', 'proteses?', 'protesis', 'prosthes[ie]s', 'protheses?',
].join('|')})\\b|^(mandibula|maxila|maxilar|mandible|maxilla|mandibule|maxillaire)\\b`) // os do fim, so no comeco: "molar da mandibula" e um dente
export function ehDente({ nome, dente }: { nome: string; dente: number | null }): boolean {
  const n = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
  if (/^(dentes?|tooth|teeth|dientes?|dents?)\b/.test(n)) return true
  return dente !== null && !NAO_E_DENTE.test(n)
}

export const chaveDaEstrutura = (nome: string) => nome.trim().toLowerCase()

/** Agrupa as pinturas da TOMOGRAFIA (com plano) pelo nome da estrutura. */
export function agruparPorEstrutura(segs: Pick<Segmentacao, 'nome' | 'dente' | 'cor' | 'plano' | 'pixels'>[]): GrupoEstrutura[] {
  const grupos = new Map<string, GrupoEstrutura>()
  for (const s of segs) {
    if (!s.plano) continue
    const chave = chaveDaEstrutura(s.nome)
    const pintado = s.pixels === 0 ? 0 : 1
    const g = grupos.get(chave)
    if (g) {
      g.cortes += pintado
      if (!g.planos.includes(s.plano)) g.planos.push(s.plano)
      if (!g.dente && s.dente) g.dente = s.dente
      g.cor = s.cor
    } else {
      grupos.set(chave, { chave, nome: s.nome.trim(), dente: s.dente, cor: s.cor, cortes: pintado, planos: [s.plano] })
    }
  }
  return [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Nome de arquivo seguro para baixar o 3D (STL/PNG). O STL esta em mm: sem escala confirmada, o nome diz (N1-04). */
export function nomeArquivo3d(nome: string, curationId: number, extensao: 'stl' | 'png', calibrado?: boolean | null): string {
  const base = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase()
  const semHifenNasPontas = aparaHifens(base)
  return `radix-imago-ficha-${curationId}-${semHifenNasPontas || 'estrutura'}-3d${extensao === 'stl' && calibrado === false ? '-nao-calibrado' : ''}.${extensao}`
}

/** Tira os hifens do comeco e do fim, sem expressao regular (Sonar S8786, 07/12/2026). */
function aparaHifens(texto: string): string {
  let inicio = 0
  let fim = texto.length
  while (inicio < fim && texto[inicio] === '-') inicio++
  while (fim > inicio && texto[fim - 1] === '-') fim--
  return texto.slice(inicio, fim)
}
