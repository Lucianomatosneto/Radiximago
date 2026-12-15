'use client'

// "Minhas aulas" (08/12/2026, itens 7 e 8.3): a lista de TODAS as aulas
// guiadas que a pessoa criou, fora da Estacao, com a data, as turmas (grupos
// com que foi compartilhada) e a descricao. So quem cria aulas chega aqui (o
// menu "Aulas" nao aparece para alunos). Apresentar/editar continua na
// Estacao, a partir do exame. Dados: GET /aulas/minhas.

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { GraduationCap, Trash2, Users } from 'lucide-react'
import Sidebar from '../../components/Sidebar'
import CabecalhoTela from '../../components/layout/CabecalhoTela'
import Topbar from '../../components/Topbar'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { useConfirmacao } from '../../components/useConfirmacao'
import { etiquetaIdioma } from '../../lib/idioma'

interface Turma {
  id: number
  nome: string
}
interface AulaResumo {
  id: number
  titulo: string
  descricao: string
  serie_uid: string
  criado_em: string | null
  atualizado_em: string | null
  turmas: Turma[]
  total_passos: number
  total_perguntas: number
}

const API = process.env.NEXT_PUBLIC_API_URL

export default function MinhasAulasPage() {
  const t = useTranslations('MinhasAulas')
  const idioma = useLocale()
  const router = useRouter()
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
  const [carregando, setCarregando] = useState(true)
  const [aulas, setAulas] = useState<AulaResumo[]>([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao(() => {
    void carregar()
  })

  async function carregar() {
    setErro('')
    try {
      const resposta = await fetch(`${API}/aulas/minhas`, { credentials: 'include' })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErro(t('erroCarregar'))
        return
      }
      const dados = await resposta.json()
      setAulas(Array.isArray(dados?.aulas) ? dados.aulas : [])
    } catch {
      setErro(t('erroCarregar'))
    } finally {
      setCarregando(false)
    }
  }

  async function apagar(aula: AulaResumo) {
    if (ocupado) return
    const ok = await pedirConfirmacao({
      titulo: t('apagarTitulo'),
      texto: t('apagarTexto', { titulo: aula.titulo }),
      botao: t('apagarBotao'),
      cancelar: t('cancelar'),
    })
    if (!ok) return
    setOcupado(true)
    setErro('')
    setAviso('')
    try {
      const resposta = await fetch(`${API}/aulas/${aula.id}`, { method: 'DELETE', credentials: 'include' })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok && resposta.status !== 204) {
        setErro(t('erroApagar'))
        return
      }
      setAviso(t('apagada'))
      setAulas((lista) => lista.filter((a) => a.id !== aula.id))
    } catch {
      setErro(t('erroApagar'))
    } finally {
      setOcupado(false)
    }
  }

  function quando(valor: string | null): string {
    if (!valor) return '—'
    return new Date(valor).toLocaleDateString(etiquetaIdioma(idioma), { dateStyle: 'medium' })
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar recolhivel />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto p-6">
          {/* 15/12/2026 (erro #12): mesmo cabecalho padrao das outras telas
              (icone da secao + titulo + subtitulo), no lugar do h1 solto. */}
          <CabecalhoTela icone={GraduationCap} titulo={t('titulo')} subtitulo={t('explicacao')} />
          <div className="mb-6" />

          {erro && <p className="mb-4 text-sm text-red-400" role="alert">{erro}</p>}
          {aviso && <p className="mb-4 text-sm text-emerald-300" role="status">{aviso}</p>}

          {carregando ? (
            <p className="text-sm text-slate-300">{t('carregando')}</p>
          ) : aulas.length === 0 ? (
            <p className="max-w-2xl rounded-xl border border-base-border bg-base-surface px-5 py-6 text-sm text-slate-400">{t('vazio')}</p>
          ) : (
            <section className="rounded-xl border border-base-border bg-base-surface">
              <ul className="divide-y divide-base-border">
                {aulas.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-200">{a.titulo}</p>
                      {a.descricao && <p className="mt-0.5 text-sm text-slate-300">{a.descricao}</p>}
                      <p className="mt-1 text-xs text-slate-400">
                        {t('criadaEm', { data: quando(a.criado_em) })} · {t('contagem', { passos: a.total_passos, perguntas: a.total_perguntas })}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        <Users aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{t('turmasRotulo')}</span>
                        {a.turmas.length === 0 ? (
                          <span className="italic text-slate-500">{t('semTurma')}</span>
                        ) : (
                          a.turmas.map((g) => (
                            <span key={g.id} className="rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-medium text-brand-300">{g.nome}</span>
                          ))
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void apagar(a)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 px-2.5 py-1 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-40"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      {t('apagar')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      </div>
      {quadroConfirmacao}
    </div>
  )
}
