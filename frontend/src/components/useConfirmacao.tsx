'use client'

import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * CONFIRMACAO DENTRO DA PAGINA (extra da auditoria do administrador,
 * 01/11/2026). Substitui o window.confirm do navegador, que algumas
 * ferramentas aceitam sozinhas. Uso:
 *
 *   const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
 *   if (!(await pedirConfirmacao({ titulo, texto, botao, cancelar }))) return
 *   ...
 *   return <>{...}{quadroConfirmacao}</>
 *
 * Cancelar, Esc e clique fora so FECHAM (resposta "nao"). O foco comeca em
 * Cancelar, para Enter nao confirmar sem querer.
 *
 * ONDE A PERGUNTA E DESENHADA (07/12/2026, reconferencia de 06/12, itens B-5
 * e C-2). Ela e PENDURADA (portal) no fim da pagina, numa camada acima dos
 * quadros (250) e dos menus (300) e abaixo do aviso de sessao (400). Em tela
 * cheia vai para DENTRO do elemento em tela cheia, porque o navegador so
 * mostra o que esta dentro dele. Antes ela era desenhada no lugar de quem a
 * pedia, e isso deu tres defeitos:
 * - na Estacao, dentro do painel da direita (que tem rolagem e fundo de
 *   vidro), a pergunta abria fora da vista: parecia que o botao nao fazia nada;
 * - no visualizador, ficava por baixo do quadro "Curadoria da imagem";
 * - nas anotacoes, quem chamava mandava para o fim da pagina por conta
 *   propria: em tela cheia nao aparecia.
 * Quem chama continua escrevendo {quadroConfirmacao} onde quiser: o lugar na
 * tela nao depende mais disso.
 */
export interface PedidoConfirmacao {
  titulo: string
  texto: ReactNode
  botao: string
  cancelar: string
}

export interface OpcoesConfirmacao {
  /** classe extra no quadro. A Estacao usa 'tela-estacao' para manter o tema escuro dela. */
  classe?: string
}

/** Dentro do elemento em tela cheia; sem tela cheia - ou com a PAGINA INTEIRA em tela cheia (Curadoria) - no fim da pagina. */
export function ondePendurar(): HTMLElement {
  const cheia = document.fullscreenElement as HTMLElement | null
  return cheia && cheia !== document.documentElement ? cheia : document.body
}

export function useConfirmacao(opcoes?: OpcoesConfirmacao) {
  const classe = opcoes?.classe ?? ''
  const [pedido, setPedido] = useState<(PedidoConfirmacao & { responder: (sim: boolean) => void }) | null>(null)
  const [alvo, setAlvo] = useState<HTMLElement | null>(null)
  const travado = useRef(false)

  // escolhe onde pendurar ao abrir, e de novo se a tela cheia entrar ou sair com a pergunta aberta
  const aberto = pedido !== null
  useLayoutEffect(() => {
    if (!aberto) return
    const escolher = () => setAlvo(ondePendurar())
    escolher()
    document.addEventListener('fullscreenchange', escolher)
    return () => document.removeEventListener('fullscreenchange', escolher)
  }, [aberto])

  const pedirConfirmacao = useCallback(
    (dados: PedidoConfirmacao) =>
      new Promise<boolean>((responder) => {
        travado.current = false
        setPedido({ ...dados, responder })
      }),
    []
  )

  const responder = useCallback(
    (sim: boolean) => {
      if (!pedido || travado.current) return
      travado.current = true // um clique duplo nao responde duas vezes
      pedido.responder(sim)
      setPedido(null)
    },
    [pedido]
  )

  useEffect(() => {
    if (!pedido) return
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        responder(false)
      }
    }
    document.addEventListener('keydown', aoTeclar, true)
    return () => document.removeEventListener('keydown', aoTeclar, true)
  }, [pedido, responder])

  const quadroConfirmacao = pedido && alvo ? createPortal(
    <div
      className={`fixed inset-0 z-[350] flex items-center justify-center bg-black/60 px-4 ${classe}`.trim()}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirmacao-titulo"
    >
      <button type="button" aria-label={pedido.cancelar} onClick={() => responder(false)} className="absolute inset-0" />
      <div className="relative w-full max-w-md rounded-xl border border-base-border bg-base-surface p-6 shadow-2xl">
        <h2 id="confirmacao-titulo" className="mb-3 text-lg font-semibold text-ink">
          {pedido.titulo}
        </h2>
        <div className="mb-4 text-sm text-slate-400">{pedido.texto}</div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            data-acao="cancelar"
            autoFocus
            onClick={() => responder(false)}
            className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
          >
            {pedido.cancelar}
          </button>
          <button
            type="button"
            data-acao="confirmar"
            onClick={() => responder(true)}
            className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
          >
            {pedido.botao}
          </button>
        </div>
      </div>
    </div>,
    alvo,
  ) : null

  return { pedirConfirmacao, quadroConfirmacao }
}
