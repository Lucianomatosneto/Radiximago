/**
 * CATALOGO DAS ACOES DA AUDITORIA (01/11/2026 - auditoria do
 * administrador, M3). Todas as acoes de docs/REGISTROS.md, agrupadas por
 * tema, com rotulo em portugues e ingles - a tela nunca mostra o codigo cru.
 * O teste backend/tests/test_auditoria_legivel.py confere que toda acao
 * documentada tem rotulo aqui. Acao desconhecida (registro antigo) vira um
 * texto legivel ("moldura_recortada" -> "Moldura recortada") no grupo "Outras".
 */

import dados from './dados/acoes-auditoria.json' with { type: 'json' }

export interface AcaoAuditoria {
  valor: string
  pt: string
  en: string
}

export interface GrupoAcoes {
  chave: string
  pt: string
  en: string
  itens: AcaoAuditoria[]
}

// O CATALOGO (rotulos em pt/en, e as traducoes es/fr mais abaixo) fica em
// dados/acoes-auditoria.json (07/12/2026): e dado, nao codigo. Assim o Sonar
// nao confunde centenas de rotulos com codigo copiado (duplicacao), e o
// arquivo continua importavel direto no Node (teste do servidor: import com
// "with { type: 'json' }").

export const GRUPOS_ACOES: GrupoAcoes[] = dados.grupos

const POR_VALOR = new Map(GRUPOS_ACOES.flatMap((g) => g.itens.map((i) => [i.valor, i] as const)))

/** "moldura_recortada" -> "Moldura recortada" (nunca o codigo cru) */
export function textoLegivel(valor: string): string {
  const t = valor.replace(/_/g, ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : '—'
}

/** nome do grupo de acoes no idioma da tela (espanhol: acoesAuditoriaEs.ts) */
export function rotuloGrupo(grupo: GrupoAcoes, idioma: string): string {
  if (idioma === 'es') return GRUPOS_ES[grupo.chave] ?? grupo.pt
  if (idioma === 'fr') return GRUPOS_FR[grupo.chave] ?? grupo.pt
  return idioma === 'en' ? grupo.en : grupo.pt
}

/** nome da acao (item da lista de filtro) no idioma da tela */
export function rotuloItem(item: AcaoAuditoria, idioma: string): string {
  if (idioma === 'es') return ACOES_ES[item.valor] ?? item.pt
  if (idioma === 'fr') return ACOES_FR[item.valor] ?? item.pt
  return idioma === 'en' ? item.en : item.pt
}

export function rotuloAcao(valor: string, idioma: string, detalhes?: string | null): string {
  // reativacoes antigas (antes de 01/11/2026) eram gravadas como bloqueio
  if (valor === 'bloqueio_usuario' && (detalhes ?? '').includes('desbloqueado')) valor = 'desbloqueio_usuario'
  const item = POR_VALOR.get(valor)
  if (!item) return textoLegivel(valor)
  return rotuloItem(item, idioma)
}

export const conhecida = (valor: string) => POR_VALOR.has(valor)

/** coluna "Sobre o quê": nome padronizado da entidade */
const ENTIDADES: Record<string, [string, string]> = {
  user: ['Usuário', 'User'],
  curation: ['Ficha', 'Record'],
  orthanc_reference: ['Imagem', 'Image'],
  access_request: ['Pedido de acesso', 'Access request'],
  grupo_envio: ['Grupo de envio', 'Sending group'],
  pedido: ['Pedido ao servidor', 'Server request'],
  audit_log: ['Auditoria', 'Audit log'],
  achado: ['Achado', 'Finding'],
  erro_tecnico: ['Erro técnico', 'Technical error'],
  termo_vocabulario: ['Termo do vocabulário', 'Vocabulary term'],
  macro: ['Macro', 'Macro'],
  sugestao: ['Sugestão', 'Suggestion'],
  compartilhamento: ['Compartilhamento', 'Share'],
  sessao: ['Sessão', 'Session'],
  segmentacao: ['Segmentação', 'Segmentation'],
  voz: ['Voz', 'Voice'],
  imagem: ['Imagem', 'Image'],
}

const SINAL_NUMERO: Record<string, string> = { es: 'n.º', fr: 'n°' }

function nomeEntidade(entidade: string, par: [string, string], idioma: string): string {
  if (idioma === 'en') return par[1]
  if (idioma === 'es') return ENTIDADES_ES[entidade] ?? par[0]
  if (idioma === 'fr') return ENTIDADES_FR[entidade] ?? par[0]
  return par[0]
}

export function rotuloEntidade(entidade: string | null, id: number | null, idioma: string): string {
  if (!entidade) return '—'
  const par = ENTIDADES[entidade]
  const nome = par ? nomeEntidade(entidade, par, idioma) : textoLegivel(entidade)
  return id !== null && id !== undefined ? `${nome} ${SINAL_NUMERO[idioma] ?? 'nº'} ${id}` : nome
}

/** Detalhes para MOSTRAR: tira a parte de busca (?...) de enderecos tecnicos
 * gravados antes de 01/11/2026 (podiam levar o identificador DICOM do
 * paciente, 00100020). O registro guardado nao muda. */
// registros ANTIGOS gravados sem acento (a auditoria e selada: nao se
// reescreve o banco, so a forma de mostrar) - reteste de 01/11/2026
const SEM_ACENTO: [RegExp, string][] = [[/\bnao cadastrado\b/g, 'não cadastrado']]

const ESPACO = /^\s$/ // um caractere so

/**
 * Esconde o que vem depois do "?" em caminhos de endereco ("/pesquisa?texto=x"
 * vira "/pesquisa (parâmetros de busca ocultos)"). Antes era a regex
 * /(\/[^\s?]*)\?[^\s]*\/g, lenta em textos longos com muitas barras e sem "?"
 * (SonarCloud S8786); agora o texto e lido uma vez so, com o mesmo resultado.
 */
export function ocultarParametrosDeBusca(texto: string): string {
  let saida = ''
  let i = 0
  while (i < texto.length) {
    if (texto[i] !== '/') {
      saida += texto[i++]
      continue
    }
    let k = i + 1
    while (k < texto.length && texto[k] !== '?' && !ESPACO.test(texto[k])) k++
    saida += texto.slice(i, k)
    if (texto[k] === '?') {
      saida += ' (parâmetros de busca ocultos)'
      k++
      while (k < texto.length && !ESPACO.test(texto[k])) k++
    }
    i = k
  }
  return saida
}

export function detalhesLegiveis(texto: string | null | undefined): string {
  if (!texto) return ''
  let legivel = ocultarParametrosDeBusca(texto)
  for (const [errado, certo] of SEM_ACENTO) legivel = legivel.replace(errado, certo)
  return legivel
}

/** M6 (01/11/2026): endereco de rede legivel. Os internos do Docker
 * (172.16-31.x, 10.x, 192.168.x, 127.x) significam "este computador / a
 * rede interna": no computador de desenvolvimento o Docker nao repassa o
 * endereco real. No servidor e no tunel o endereco real e gravado. */
const REDE_INTERNA: Record<string, string> = {
  en: 'internal Docker network – local access',
  es: 'red interna de Docker – acceso local',
  fr: 'réseau interne Docker – accès local',
}

export function ipLegivel(ip: string | null | undefined, idioma: string): string {
  if (!ip) return '—'
  const interno = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
  if (!interno) return ip
  const rede = REDE_INTERNA[idioma] ?? 'rede interna do Docker – acesso local'
  return `${ip} (${rede})`
}

/**
 * ESPANHOL e FRANCES: mesmas chaves das acoes, grupos e entidades acima.
 * Acao sem traducao aparece em portugues (rotuloAcao). Ao criar uma acao
 * nova, acrescente em dados/acoes-auditoria.json (es e fr) tambem.
 */
export const GRUPOS_ES: Record<string, string> = dados.es.grupos
export const ENTIDADES_ES: Record<string, string> = dados.es.entidades
export const ACOES_ES: Record<string, string> = dados.es.acoes
export const GRUPOS_FR: Record<string, string> = dados.fr.grupos
export const ENTIDADES_FR: Record<string, string> = dados.fr.entidades
export const ACOES_FR: Record<string, string> = dados.fr.acoes
