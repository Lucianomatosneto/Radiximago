import type { StatusServico } from './healthCheck'

/**
 * Checagens de servicos usadas IGUAIS no Painel e em Integracoes (B2 da
 * auditoria do administrador, 01/11/2026).
 */

export interface StatusIntegracoes {
  armazenamento: { status: StatusServico; alertas: string[] } | null
  /** aparelhos de raio X da rede (etapa D) */
  aparelhos?: SituacaoAparelhos
}

export interface SituacaoAparelhos {
  status: StatusServico
  liberados: number
  bloqueados: number
  ultimo_recebimento_em: string | null
  lista_confere: boolean | null
}

export async function lerStatusIntegracoes(): Promise<StatusIntegracoes | null> {
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/integracoes/status`, {
      credentials: 'include',
      cache: 'no-store',
    })
    if (!r.ok) return null
    return (await r.json()) as StatusIntegracoes
  } catch {
    return null
  }
}

/** Docker: checagem INDIRETA - se o que roda nele responde, ele funciona. */
export function avaliarDocker(...servicos: StatusServico[]): StatusServico {
  // BUG-33 (06/12/2026): enquanto algum ainda esta sendo verificado, o
  // Docker tambem fica "verificando" (antes aparecia "Offline" vermelho)
  if (servicos.some((s) => s === 'aguardando')) return 'aguardando'
  if (servicos.every((s) => s === 'online')) return 'online'
  if (servicos.some((s) => s === 'online')) return 'instavel'
  return 'offline'
}

export async function lerStatusEmail(): Promise<{ status: StatusServico; etapa: string; erro: string | null; servidor?: string; detalhe?: string }> {
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/integracoes/email`, { credentials: 'include', cache: 'no-store' })
    if (!r.ok) throw new Error()
    return await r.json()
  } catch {
    return { status: 'instavel', etapa: 'consulta', erro: 'consulta' }
  }
}
