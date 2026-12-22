'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Printer, Star } from 'lucide-react'
import { useRouter } from 'next/navigation'
import type { GrupoImpressao, ItemImpressao } from './MenuImpressao'
import { DialogoPrancha } from './MenuPrancha'

// Dois botoes ao lado de "Imprimir" (08/11/2026, sem menus de opcoes):
//
// "Salvar como" - abre direto a prancha (PDF, PNG ou ZIP), onde a pessoa
//   escolhe quais imagens, quantas por folha e quais dados.
//
// "Salvar em Minhas imagens" - guarda na lista pessoal do usuario dentro do
//   Radix as SELECIONADAS (sem selecao, todas as da lista).

const PARALELO = 4

function Progresso({ titulo, feitas, total, aviso }: { titulo: string; feitas: number; total: number; aviso?: string }) {
  return (
    <div className="fixed inset-0 z-200 flex items-center justify-center bg-black/60 backdrop-blur-xs" role="status">
      <div className="w-80 rounded-2xl border border-base-border bg-base-surface p-5 text-center shadow-2xl">
        <p className="text-sm font-semibold text-ink">{titulo}</p>
        <p className="mt-1 text-xs text-slate-400">
          {feitas} / {total}
        </p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-brand transition-all" style={{ width: `${total ? (feitas / total) * 100 : 0}%` }} />
        </div>
        {aviso && <p className="mt-2 text-xs text-amber-300">{aviso}</p>}
      </div>
    </div>
  )
}

async function emParalelo<T>(itens: T[], tarefa: (item: T) => Promise<void>) {
  const fila = [...itens]
  await Promise.all(
    Array.from({ length: Math.min(PARALELO, itens.length) }, async () => {
      while (fila.length) await tarefa(fila.shift() as T)
    })
  )
}

// Mensagem de confirmacao que some sozinha depois de alguns segundos
function useMensagemTemporaria(): [string, (m: string) => void] {
  const [mensagem, setMensagem] = useState('')
  useEffect(() => {
    if (!mensagem) return
    const id = setTimeout(() => setMensagem(''), 6000)
    return () => clearTimeout(id)
  }, [mensagem])
  return [mensagem, setMensagem]
}


// BOTAO "SALVAR" UNICO (17/12/2026, B-1 - DRY): um so componente para o
// "Imprimir/Salvar como" de TODAS as telas (resultados da busca, minhas
// imagens, compartilhadas e o visor/Estacao). O botao abre a PRANCHA, que tem
// as abas Salvar como (PNG/PDF/ZIP) | Imprimir | Email. Cada barra passa o seu
// `className`; sem ele, usa o estilo compacto padrao. Antes havia duas copias
// deste botao (aqui e dentro do AcoesSelecao).
export function BotaoSalvar({
  grupos,
  enxuto = false,
  soIcone = false,
  className,
  titulo,
}: {
  grupos: GrupoImpressao[]
  enxuto?: boolean
  soIcone?: boolean
  /** estilo do botao; cada barra passa o seu. Sem valor, usa o compacto padrao. */
  className?: string
  /** dica (tooltip) ao parar o mouse; sem valor, so mostra no modo soIcone. */
  titulo?: string
}) {
  const t = useTranslations('Salvar')
  const [prancha, setPrancha] = useState(false)
  const estilo =
    className ??
    `flex items-center rounded-lg border border-base-border bg-base-surface text-slate-200 hover:border-brand hover:text-brand-300 disabled:opacity-50 ${
      enxuto ? 'h-8 gap-1.5 px-2.5 text-xs' : 'gap-2 px-4 py-2 text-sm'
    }`
  return (
    <>
      <button
        type="button"
        onClick={() => setPrancha(true)}
        disabled={!grupos.some((g) => g.itens.length)}
        aria-haspopup="dialog"
        data-teste="botao-salvar-como"
        title={titulo ?? (soIcone ? t('imprimir') : undefined)}
        aria-label={soIcone ? t('imprimir') : undefined}
        className={estilo}
      >
        <Printer aria-hidden="true" className="h-3.5 w-3.5" />
        {!soIcone && t('imprimir')}
      </button>
      {prancha && <DialogoPrancha grupos={grupos} onFechar={() => setPrancha(false)} />}
    </>
  )
}

export function MenuSalvarMinhasImagens({
  grupos,
  enxuto = false,
  soIcone = false,
}: {
  grupos: GrupoImpressao[]
  enxuto?: boolean
  soIcone?: boolean
}) {
  const t = useTranslations('Salvar')
  const router = useRouter()
  const [, setAberto] = useState(false)
  const [progresso, setProgresso] = useState<{ feitas: number; total: number } | null>(null)
  const [mensagem, setMensagem] = useMensagemTemporaria()
  const [erro, setErro] = useState('')

  async function salvar(itens: ItemImpressao[]) {
    setAberto(false)
    setMensagem('')
    setErro('')
    let feitas = 0
    let falhas = 0
    let semSessao = false
    setProgresso({ feitas: 0, total: itens.length })
    await emParalelo(itens, async (item) => {
      try {
        const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/saved-images/${item.curation_id}`, {
          method: 'POST',
          credentials: 'include',
        })
        if (r.status === 401) semSessao = true
        else if (!r.ok) falhas++
      } catch {
        falhas++
      } finally {
        feitas++
        setProgresso({ feitas, total: itens.length })
      }
    })
    setProgresso(null)
    if (semSessao) {
      router.push('/login')
      return
    }
    if (falhas) setErro(t('minhasFalhas', { total: falhas }))
    setMensagem(t('minhasSalvas', { total: itens.length - falhas }))
  }

  // 08/11/2026 (pedido do Luciano): sem menu de opcoes - salva as
  // SELECIONADAS; sem nenhuma selecionada, todas as da lista.
  const alvo = grupos.find((g) => g.chave === 'selecionadas' && g.itens.length) ?? grupos.find((g) => g.itens.length)

  return (
    <>
      <button
        type="button"
        onClick={() => alvo && salvar(alvo.itens)}
        disabled={!alvo || !!progresso}
        data-teste="botao-salvar-minhas"
        title={alvo ? t('salvarMinhasDica', { total: alvo.itens.length }) : t('salvarMinhas')}
        aria-label={soIcone ? t('salvarMinhas') : undefined}
        className={`flex items-center rounded-lg border border-white/10 bg-white/5 text-slate-100 backdrop-blur-sm transition hover:border-brand-hover/50 hover:bg-white/10 disabled:opacity-50 ${
          enxuto ? 'h-8 gap-1.5 px-2.5 text-xs font-medium' : 'gap-2 px-4 py-2 text-sm'
        }`}
      >
        <Star aria-hidden="true" className="h-3.5 w-3.5" />
        {!soIcone && t('salvarMinhas')}
      </button>
      {mensagem && <span className="text-xs text-emerald-400">{mensagem}</span>}
      {erro && (
        <span className="text-xs text-red-400" role="alert">
          {erro}
        </span>
      )}
      {progresso && <Progresso titulo={t('salvandoMinhas')} feitas={progresso.feitas} total={progresso.total} />}
    </>
  )
}
