// TERMOS NO IDIOMA DO SITE (07/12/2026, pedido do Luciano).
// No site em portugues aparecem so o nome e os sinonimos em portugues; em
// ingles, so os em ingles; e assim por diante. Os outros idiomas ficam atras
// do icone "Outros idiomas". A ordem e alfabetica no idioma do site, sem
// diferenca de maiusculas e acentos ("Ápice" junto de "apice").
//
// De onde vem cada coisa (API):
//   - nome em portugues = o proprio termo do Radix (`termo`);
//   - nome em en/es/fr = `nomes` (vocabulario_rotulo, camada de curadoria);
//   - sinonimos = `sinonimos`, cada um com `idioma` (vazio = portugues).

import { etiquetaIdioma } from './idioma'

export const IDIOMAS_SITE = ['pt', 'en', 'es', 'fr'] as const
export type IdiomaSite = (typeof IDIOMAS_SITE)[number]

export interface SinonimoComIdioma {
  id: number
  sinonimo: string
  idioma?: string | null
}

export interface TermoComNomes {
  termo: string
  nomes?: Record<string, string> | null
  sinonimos?: SinonimoComIdioma[]
}

/** idioma do site valido ('pt' quando vier outra coisa) */
export function idiomaSite(idioma: string | null | undefined): IdiomaSite {
  return (IDIOMAS_SITE as readonly string[]).includes(idioma ?? '') ? (idioma as IdiomaSite) : 'pt'
}

export function idiomaDoSinonimo(s: SinonimoComIdioma): IdiomaSite {
  return idiomaSite(s.idioma ?? 'pt')
}

/** nome do termo no idioma; sem traducao, o nome em portugues (traduzido=false) */
export function nomeNoIdioma(t: TermoComNomes, idioma: string): { nome: string; traduzido: boolean } {
  if (idioma === 'pt') return { nome: t.termo, traduzido: true }
  const nome = t.nomes?.[idioma]?.trim()
  return nome ? { nome, traduzido: true } : { nome: t.termo, traduzido: false }
}

/** nome no idioma, ou null quando nao ha (para a lista de "Outros idiomas") */
export function nomeSoNoIdioma(t: TermoComNomes, idioma: string): string | null {
  if (idioma === 'pt') return t.termo
  return t.nomes?.[idioma]?.trim() || null
}

export function sinonimosNoIdioma<S extends SinonimoComIdioma>(lista: S[] | undefined, idioma: string): S[] {
  return (lista ?? []).filter((s) => idiomaDoSinonimo(s) === idioma)
}

/** comparador alfabetico do idioma (sem maiusculas/acentos; "2" antes de "10") */
export function comparadorAlfabetico(idioma: string): (a: string, b: string) => number {
  const collator = new Intl.Collator(etiquetaIdioma(idioma), { sensitivity: 'base', numeric: true })
  return (a, b) => collator.compare(a, b)
}

export function ordenarPorNome<T>(itens: T[], idioma: string, nome: (item: T) => string): T[] {
  const comparar = comparadorAlfabetico(idioma)
  return [...itens].sort((a, b) => comparar(nome(a), nome(b)))
}

/** texto sem acento e em minusculas, para procurar */
export function paraProcurar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}
