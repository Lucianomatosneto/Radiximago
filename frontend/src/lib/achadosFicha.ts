// SECAO UNICA "ACHADOS" (um achado = um registro).
//
// Cada achado da ficha tem: TIPO (lista padronizada de 26 itens), DENTES,
// REGIAO anatomica e as MARCACOES da imagem ligadas a ele. Substitui o
// antigo checklist "Alterações observadas" + a secao separada "Achados por
// dente/região". O resumo legado `alteracoes_observadas` (usado pela
// Pesquisa e pelas telas de estudo) passa a ser DERIVADO daqui - o
// backend refaz a mesma derivacao ao salvar (curation/ficha.py).
//
// Base: laudo estruturado (RSNA RadReport / DICOM SR TID 1500) - cada
// achado registrado uma unica vez, com o que e + onde (dente/regiao) +
// onde na imagem (marcacao).

import { CATEGORIAS_ALTERACOES } from './alteracoesObservadas'
import type { Marcacao } from './marcacoes'

export interface AchadoFicha {
  tipo: string
  dentes: number[]
  /** regiao ESCOLHIDA pelo curador ('' = nenhuma: vale a sugerida pelo
   * sistema, REGIAO_PADRAO_POR_ACHADO - 30/11/2026, origem da regiao) */
  regiao: string
  /** ids das marcacoes (form.marcacoes) ligadas a este achado */
  marcacoes: string[]
  /** 08/11/2026: achado que e um TERMO do vocabulario (tipo "outro") */
  termo_id?: number
  /** nome do termo (mostrado na tela e na marcacao) */
  rotulo?: string
}

export interface FichaComAchados {
  achados?: AchadoFicha[]
  sem_alteracoes?: boolean
  alteracoes_observadas: string[]
  dentes: number[]
  marcacoes: Marcacao[]
  /** termos do vocabulario ligados a ficha (os dos achados entram sozinhos) */
  termos?: number[]
}

/** os 26 tipos da lista padronizada, com rotulo e categoria */
export const TIPOS_ACHADO_FICHA = CATEGORIAS_ALTERACOES.flatMap((c) =>
  c.itens.map((i) => ({ valor: i.valor, label: i.label, categoria: c.categoria, categoriaChave: c.categoriaChave }))
)

/**
 * 01/11/2026 - regiao anatomica PADRAO de cada achado (copia de
 * backend/app/modules/achados.py: REGIAO_PADRAO_POR_ACHADO). O curador pode
 * trocar; se deixar vazio, vale esta - assim a busca por "Periodonto" ou
 * "Regiao periapical" encontra as fichas com achados periodontais/periapicais.
 */
export const REGIAO_PADRAO_POR_ACHADO: Record<string, string> = {
  perda_ossea_horizontal: 'periodonto',
  perda_ossea_vertical: 'periodonto',
  calculo_dentario: 'periodonto',
  alargamento_ligamento_periodontal: 'periodonto',
  lesao_periapical: 'regiao_periapical',
  carie_esmalte: 'coroa',
  carie_dentina: 'coroa',
  carie_proxima_polpa: 'coroa',
  carie_secundaria: 'coroa',
  restauracao_presente: 'coroa',
  restauracao_com_infiltracao: 'coroa',
  coroa_protetica: 'coroa',
  reabsorcao_radicular_externa: 'raiz',
  reabsorcao_radicular_interna: 'raiz',
  fratura_radicular: 'raiz',
  alteracao_seio_maxilar: 'seio_maxilar',
}

/**
 * 01/11/2026 - regioes que a IMAGEM mostra, sugeridas pelo tipo de exame
 * (copia de backend/app/modules/achados.py: REGIOES_PADRAO_POR_EXAME).
 * So os exames amplos; periapical/interproximal/oclusal comecam vazios.
 */
export const REGIOES_PADRAO_POR_EXAME: Record<string, string[]> = {
  panoramica: ['maxila', 'mandibula', 'osso_alveolar', 'canal_mandibular', 'seio_maxilar', 'atm'],
  tomografia: ['maxila', 'mandibula', 'osso_alveolar'],
}

export function regioesPadraoDoExame(tipo: string): string[] {
  return [...(REGIOES_PADRAO_POR_EXAME[tipo] ?? [])]
}

/** ao trocar o tipo de exame: se o curador nao mexeu nas regioes (vazias ou
 * iguais ao padrao do tipo anterior), passam a ser as do tipo novo */
export function regioesAoTrocarExame(atuais: string[], tipoAnterior: string, tipoNovo: string): string[] {
  const padraoAnterior = regioesPadraoDoExame(tipoAnterior)
  const intocadas = atuais.length === 0 || (atuais.length === padraoAnterior.length && atuais.every((r) => padraoAnterior.includes(r)))
  return intocadas ? regioesPadraoDoExame(tipoNovo) : atuais
}

export function regiaoDoAchado(a: Pick<AchadoFicha, 'tipo' | 'regiao'>): string {
  return a.regiao || REGIAO_PADRAO_POR_ACHADO[a.tipo] || ''
}

export const REGIOES = [
  'coroa',
  'raiz',
  'regiao_periapical',
  'periodonto',
  'osso_alveolar',
  'canal_mandibular',
  'seio_maxilar',
  'atm',
  'maxila',
  'mandibula',
  'palato',
  'outras_estruturas',
]

/** resumo legado: tipos dos achados, sem repetir, na ordem em que entraram */
export function resumoAlteracoes(achados: AchadoFicha[]): string[] {
  // termos do vocabulario nao entram no resumo legado (a busca os acha pelo termo)
  return Array.from(new Set(achados.filter((a) => !a.termo_id).map((a) => a.tipo)))
}

/** ids dos termos do vocabulario usados nos achados */
export function termosDosAchados(achados: AchadoFicha[]): number[] {
  return Array.from(new Set(achados.flatMap((a) => (a.termo_id ? [a.termo_id] : []))))
}

/** aplica uma lista nova de achados e refaz os campos derivados */
export function comAchados<F extends FichaComAchados>(f: F, achados: AchadoFicha[]): F {
  const dentes = Array.from(new Set([...f.dentes, ...achados.flatMap((a) => a.dentes)])).sort((a, b) => a - b)
  // 08/11/2026: os termos dos achados ficam LIGADOS a ficha (e o que a
  // Pesquisa avancada encontra); os ligados antes sem marcacao continuam
  const antigosDosAchados = termosDosAchados(f.achados ?? [])
  const termos = f.termos
    ? Array.from(new Set([...f.termos.filter((t) => !antigosDosAchados.includes(t)), ...termosDosAchados(achados)]))
    : undefined
  return {
    ...f,
    ...(termos ? { termos } : {}),
    achados,
    alteracoes_observadas: resumoAlteracoes(achados),
    // marcacao ligada a um achado mostra o achado dele (cor e rotulo)
    marcacoes: marcacoesSincronizadas(f.marcacoes, achados),
    dentes,
    sem_alteracoes: achados.length ? false : f.sem_alteracoes,
  }
}

/**
 * Acrescenta um achado sem duplicar: se ja existe o mesmo tipo SEM dente,
 * os dentes/regiao novos completam esse registro; se ja existe igual,
 * nada muda; senao entra uma linha nova.
 */
export function adicionarAchado<F extends FichaComAchados>(f: F, novo: Partial<AchadoFicha> & { tipo: string }): F {
  const atual = f.achados ?? []
  const item: AchadoFicha = { dentes: [], regiao: '', marcacoes: [], ...novo }
  const igual = atual.findIndex(
    (a) => a.tipo === item.tipo && a.dentes.join() === item.dentes.join() && (a.regiao === item.regiao || !item.regiao)
  )
  if (igual >= 0) {
    if (!item.marcacoes.length && !item.regiao) return comAchados(f, atual)
    const lista = atual.map((a, i) =>
      i === igual
        ? { ...a, regiao: item.regiao || a.regiao, marcacoes: Array.from(new Set([...a.marcacoes, ...item.marcacoes])) }
        : a
    )
    return comAchados(f, lista)
  }
  const semLocal = atual.findIndex((a) => a.tipo === item.tipo && a.dentes.length === 0 && !a.regiao)
  if (semLocal >= 0 && (item.dentes.length || item.regiao)) {
    return comAchados(
      f,
      atual.map((a, i) => (i === semLocal ? { ...a, dentes: item.dentes, regiao: item.regiao, marcacoes: [...a.marcacoes, ...item.marcacoes] } : a))
    )
  }
  return comAchados(f, [...atual, item])
}

// ACHADO DAS MARCACOES (lista antiga AchadoPrincipal: cores e balao do
// estudante no visualizador). Ao ligar uma marcacao a um achado, a
// marcacao recebe o equivalente mais proximo; o que nao tem equivalente
// vira "outro" com o nome do achado como descricao.
const EQUIVALENTE_MARCACAO: Record<string, string> = {
  carie_esmalte: 'carie',
  carie_dentina: 'carie',
  carie_proxima_polpa: 'carie',
  carie_secundaria: 'carie',
  lesao_periapical: 'lesao_periapical',
  perda_ossea_horizontal: 'perda_ossea',
  perda_ossea_vertical: 'perda_ossea',
  dente_incluso: 'dente_incluso',
  tratamento_endodontico_presente: 'tratamento_endodontico',
  tratamento_endodontico_inadequado: 'tratamento_endodontico',
}

export function rotuloTipo(tipo: string): string {
  return TIPOS_ACHADO_FICHA.find((t) => t.valor === tipo)?.label ?? tipo
}

/** marcacoes da ficha com o achado de cada uma atualizado pelos achados */
export function marcacoesSincronizadas(marcacoes: Marcacao[], achados: AchadoFicha[]): Marcacao[] {
  return marcacoes.map((m) => {
    const dono = achados.find((a) => a.marcacoes.includes(m.id))
    if (!dono) return m
    // 29/11/2026: a marcacao leva o(s) dente(s) do achado - e assim que o
    // "?" acha sozinho a anatomia do dente marcado
    const dentes = dono.dentes.length ? [...dono.dentes] : null
    // nome especifico do achado (o "?" procura a descricao por ele)
    const achado_rotulo = dono.termo_id ? dono.rotulo ?? null : rotuloTipo(dono.tipo)
    if (dono.termo_id) return { ...m, achado: 'outro', achado_descricao: dono.rotulo ?? null, dentes, achado_rotulo }
    const equivalente = EQUIVALENTE_MARCACAO[dono.tipo]
    return equivalente
      ? { ...m, achado: equivalente, achado_descricao: null, dentes, achado_rotulo }
      : { ...m, achado: 'outro', achado_descricao: rotuloTipo(dono.tipo), dentes, achado_rotulo }
  })
}

/** achados no formato da API (PATCH /curation/{id} -> achados) */
export function achadosParaApi(achados: AchadoFicha[], marcacoes: Marcacao[]) {
  return achados.map((a) => ({
    tipo: a.termo_id ? 'outro' : a.tipo,
    ...(a.termo_id ? { termo_id: a.termo_id, descricao: a.rotulo ?? null } : {}),
    dentes: a.dentes,
    // 30/11/2026 (VTRI): so a regiao ESCOLHIDA pelo curador vai; sem escolha,
    // o servidor grava a sugerida marcada como "sugerida" (nao como do curador)
    regiao_anatomica: a.regiao || null,
    marcacoes: marcacoes.filter((m) => a.marcacoes.includes(m.id)),
  }))
}

interface AchadoApi {
  tipo: string
  termo_id?: number | null
  descricao?: string | null
  dentes?: number[] | null
  regiao_anatomica?: string | null
  /** 30/11/2026: "curador" | "sugerida" | null */
  regiao_origem?: string | null
  marcacoes?: { id?: string }[] | null
}

/**
 * achados vindos da API -> formulario. Ficha antiga (so com o checklist
 * legado, sem achados estruturados): cada alteracao marcada vira um achado
 * sem dente/regiao, para nada se perder ao salvar de novo.
 */
export function achadosDaApi(api: AchadoApi[] | undefined, legado: string[] | undefined): AchadoFicha[] {
  const tiposValidos = new Set(TIPOS_ACHADO_FICHA.map((t) => t.valor))
  const lista = (api ?? [])
    .filter((a) => tiposValidos.has(a.tipo) || !!a.termo_id)
    .map((a) => ({
      tipo: a.tipo,
      ...(a.termo_id ? { termo_id: a.termo_id, rotulo: a.descricao ?? undefined } : {}),
      dentes: a.dentes ?? [],
      // regiao so sugerida pelo sistema volta como "sem escolha" (a tela
      // mostra a sugestao e o curador pode confirmar)
      regiao: a.regiao_origem === 'sugerida' ? '' : a.regiao_anatomica ?? '',
      marcacoes: (a.marcacoes ?? []).map((m) => m.id).filter((id): id is string => !!id),
    }))
  if (lista.length) return lista
  return (legado ?? []).filter((t) => tiposValidos.has(t)).map((tipo) => ({ tipo, dentes: [], regiao: '', marcacoes: [] }))
}

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/**
 * a voz grava o termo e tambem o nome dele no texto livre: tirar um tira o outro (RDX-270).
 * So sai o trecho que e exatamente o nome, entre pontos ou pontos e virgulas; dentro de uma frase, fica.
 */
export function tirarNomeDoTexto(texto: string, nome: string): string {
  const partes = texto.split(/(?<=[.!?;])\s+/)
  const ficam = partes.filter((p) => semAcento(p.replace(/[.!?;]+\s*$/, '')) !== semAcento(nome))
  if (ficam.length === partes.length) return texto
  // o ponto e virgula so separa: no fim, sobra
  return ficam.join(' ').replace(/;\s*$/, '').trim()
}
