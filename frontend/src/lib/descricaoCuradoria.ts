'use client'

import { useTranslations } from 'next-intl'
import { corMarcacao, rotularAchadoMarcacao, type Marcacao } from './marcacoes'

// Texto da curadoria de uma imagem, montado num so lugar para ser igual em
// todo o sistema: na caixinha que abre ao passar o mouse no visualizador e
// na impressao "com descricao".

export interface ItemDescritivel {
  numero?: number
  tipo_radiografia?: string | null
  qualidade_tecnica?: string | null
  dentes?: number[] | null
  achado_principal?: string | null
  alteracoes_observadas?: string[] | null
  achados_detalhe?: string | null
  descricao_didatica?: string | null
  marcacoes?: Marcacao[]
}

export interface LinhaDescricao {
  rotulo: string
  valor: string
  /** linhas "Marcação N": indice da marcacao (0, 1, 2...) e a cor dela */
  marcacao?: number
  cor?: string
  /** linhas "Marcação N": dente(s) FDI da marcacao (anatomia no "?") */
  dentes?: number[]
  /** linhas "Marcação N": nome especifico do achado, procurado primeiro no "?" */
  consulta?: string
  /** grupo de dados da prancha (o mesmo de prancha.py CAMPOS_PRANCHA) */
  campo?: 'tipo' | 'regiao' | 'achados' | 'descricao' | 'marcadores'
}

const CHAVE_ACHADO: Record<string, string> = {
  normal: 'normal',
  carie: 'carie',
  lesao_periapical: 'lesaoPeriapical',
  perda_ossea: 'perdaOssea',
  dente_incluso: 'denteIncluso',
  tratamento_endodontico: 'tratamentoEndodontico',
  erro_tecnico: 'erroTecnico',
  outro: 'outro',
}
const TIPOS = ['periapical', 'panoramica', 'interproximal', 'oclusal']
const QUALIDADES = ['otima', 'boa', 'regular', 'insatisfatoria']

// So o achado ("Cárie") - o formato do desenho (oval, retangulo, seta)
// nao entra no texto: e detalhe de desenho, nao informacao para o estudante.
export function textoMarcacao(m: Marcacao): string {
  const achado = m.achado === 'outro' && m.achado_descricao ? m.achado_descricao : rotularAchadoMarcacao(m.achado)
  return achado || '—'
}

/**
 * Dente(s) de uma marcacao para o "?": os do achado ligado a ela; sem
 * isso (fichas antigas), o dente da ficha SE ela tiver um so - com varios
 * nao da para saber qual, e nada e presumido.
 */
export function dentesDaMarcacao(m: Marcacao, dentesFicha?: number[] | null): number[] | undefined {
  if (m.dentes && m.dentes.length) return m.dentes
  if (dentesFicha && dentesFicha.length === 1) return [dentesFicha[0]]
  return undefined
}

/** Devolve uma funcao que transforma um item em linhas "rotulo: valor" (so as preenchidas). */
export function useDescricaoCuradoria() {
  const t = useTranslations('DescricaoCuradoria')
  const tOpcoes = useTranslations('Pesquisa.opcoes')
  const tAlteracoes = useTranslations('AlteracoesObservadas.itens')

  return function descrever(item: ItemDescritivel): LinhaDescricao[] {
    const linhas: LinhaDescricao[] = []
    const add = (rotulo: string, valor: string | null | undefined, campo?: LinhaDescricao['campo']) => {
      if (valor && valor.trim()) linhas.push({ rotulo, valor: valor.trim(), campo })
    }
    const tipo = item.tipo_radiografia
    add(t('tipo'), tipo && TIPOS.includes(tipo) ? tOpcoes(`tipoRadiografia.${tipo}`) : tipo, 'tipo')
    const q = item.qualidade_tecnica
    add(t('qualidade'), q && QUALIDADES.includes(q) ? tOpcoes(`qualidadeTecnica.${q}`) : q, 'tipo')
    add(t('dentes'), item.dentes && item.dentes.length ? item.dentes.join(', ') : null, 'regiao')
    const a = item.achado_principal
    add(t('achadoPrincipal'), a && CHAVE_ACHADO[a] ? tOpcoes(`achadoPrincipal.${CHAVE_ACHADO[a]}`) : a, 'achados')
    add(
      t('alteracoes'),
      (item.alteracoes_observadas ?? [])
        .map((v) => {
          try {
            return tAlteracoes(v)
          } catch {
            return v
          }
        })
        .join(', '),
      'achados'
    )
    add(t('achadosDetalhados'), item.achados_detalhe, 'achados')
    add(t('descricao'), item.descricao_didatica, 'descricao')
    ;(item.marcacoes ?? []).forEach((m, i) =>
      linhas.push({
        rotulo: t('marcacaoN', { numero: i + 1 }),
        valor: textoMarcacao(m),
        marcacao: i,
        cor: corMarcacao(m),
        campo: 'marcadores',
        dentes: dentesDaMarcacao(m, item.dentes),
        consulta: m.achado_rotulo?.trim() || undefined,
      })
    )
    return linhas
  }
}
