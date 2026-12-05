'use client'

/**
 * CABECALHO PADRAO DAS TELAS (05/12/2026, Documento Mestre Parte 11).
 *
 * Mesma hierarquia em todas as telas de uso diario (Enviar imagem, Grupos,
 * Minhas imagens, Compartilhadas comigo, Sugestoes):
 *   [icone da secao] Titulo
 *                    subtitulo (o que a tela faz, em uma frase)        [acoes]
 * O icone e o MESMO da coluna de navegacao (Sidebar), para a pessoa ligar
 * o menu a tela. Cores por variavel de tema: legivel no claro e no escuro.
 * Igual para todos os perfis (11.2).
 */
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export default function CabecalhoTela({
  icone: Icone,
  titulo,
  destaque,
  subtitulo,
  acoes,
  children,
}: {
  icone: LucideIcon
  /** titulo (ou a 1a parte dele, quando ha destaque) */
  titulo: string
  /** 2a parte do titulo, na cor da marca (ex.: "Minhas" + "imagens") */
  destaque?: string
  subtitulo?: ReactNode
  /** botoes a direita (ex.: "Novo grupo") */
  acoes?: ReactNode
  /** abaixo do subtitulo (ex.: abas) */
  children?: ReactNode
}) {
  return (
    <header className="tela-entra space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-500/25 bg-teal-500/10 text-teal-700 shadow-[inset_0_1px_0_rgba(255,255,255,.12)] dark:text-teal-300"
        >
          <Icone className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="titulo-pagina">
            {titulo}
            {destaque && (
              <>
                {' '}
                <span className="text-teal-600 dark:text-teal-300">{destaque}</span>
              </>
            )}
          </h1>
          {subtitulo && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">{subtitulo}</p>}
        </div>
        {acoes && <div className="flex shrink-0 flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      {children}
    </header>
  )
}
