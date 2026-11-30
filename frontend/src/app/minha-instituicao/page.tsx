'use client'

// MINHA INSTITUICAO (30/11/2026, etapa 2). Tela inicial do administrador da
// instituicao: dados da instituicao, quantas pessoas ha em cada perfil,
// atalho para Usuarios (pedidos de acesso e pessoas), as atividades das
// pessoas da instituicao e a indicacao de um 2o administrador (decisao I5:
// so passa a valer depois que o administrador do Radix aprovar).

import Link from 'next/link'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import DashboardCard from '../../components/DashboardCard'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import ListaAtividades, { type Atividade } from '../../components/instituicoes/ListaAtividades'
import { useConfirmacao } from '../../components/useConfirmacao'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_DA_INSTITUICAO = ['estudante', 'professor', 'curador', 'pesquisador'] as const

interface Instituicao {
  id: number
  nome: string
  sigla: string | null
  situacao: string
  pessoas_por_perfil: Record<string, number>
}

interface Pessoa {
  id: number
  nome: string
  email: string
  perfil: string
  ativo: boolean
  bloqueado: boolean
}

export default function MinhaInstituicaoPage() {
  const router = useRouter()
  const t = useTranslations('MinhaInstituicao')
  const tPerfil = useTranslations('Usuarios.perfis')
  const tComum = useTranslations('Comum')
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()

  const [pronto, setPronto] = useState(false)
  const [suspensa, setSuspensa] = useState(false)
  const [instituicao, setInstituicao] = useState<Instituicao | null>(null)
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [atividades, setAtividades] = useState<Atividade[]>([])
  const [pedidosPendentes, setPedidosPendentes] = useState(0)
  const [indicado, setIndicado] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [meuId, setMeuId] = useState<number | null>(null)

  async function carregar(semConexao: () => void) {
    const r = await fetchOuNulo(`${API}/instituicoes/minha`, { credentials: 'include' })
    if (!r) {
      semConexao()
      return
    }
    if (r.status === 403) {
      // instituicao suspensa: o servidor tira os poderes do administrador dela
      setSuspensa(true)
      setPronto(true)
      return
    }
    if (!r.ok) {
      setErro(t('erroCarregar'))
      setPronto(true)
      return
    }
    setInstituicao(await r.json())
    const [rp, ra, rs] = await Promise.all([
      fetchOuNulo(`${API}/users/`, { credentials: 'include' }),
      fetchOuNulo(`${API}/instituicoes/minha/atividades?limite=100`, { credentials: 'include' }),
      fetchOuNulo(`${API}/users/access-requests?status_filtro=pendente`, { credentials: 'include' }),
    ])
    if (rp?.ok) setPessoas(await rp.json())
    if (ra?.ok) setAtividades(await ra.json())
    if (rs?.ok) {
      const d = await rs.json()
      setPedidosPendentes(Array.isArray(d) ? d.length : 0)
    }
    setPronto(true)
  }

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((s, { semConexao: avisar }) => {
    if (s.perfil !== 'administrador_instituicao') {
      router.push('/acesso-negado?de=/minha-instituicao')
      return
    }
    setMeuId(s.id)
    void carregar(avisar)
  })

  async function indicar() {
    const pessoa = pessoas.find((p) => String(p.id) === indicado)
    if (!pessoa || enviando) return
    const sim = await pedirConfirmacao({
      titulo: t('indicarTitulo', { nome: pessoa.nome }),
      texto: t('indicarTexto'),
      botao: t('indicar'),
      cancelar: t('cancelar'),
    })
    if (!sim) return
    setErro('')
    setAviso('')
    setEnviando(true)
    try {
      const r = await fetchOuNulo(`${API}/instituicoes/minha/indicar-administrador`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario_id: pessoa.id }),
      })
      if (!r) {
        setErro(tComum('semConexao'))
        return
      }
      if (!r.ok) {
        const d = await r.json().catch(() => null)
        setErro(typeof d?.detail === 'string' ? d.detail : t('erroIndicar'))
        return
      }
      setAviso(t('indicado', { nome: pessoa.nome }))
      setIndicado('')
    } finally {
      setEnviando(false)
    }
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-sm text-ink-3">{tComum('carregando')}</p>
      </main>
    )
  }

  const candidatos = pessoas.filter((p) => p.ativo && !p.bloqueado)

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="min-w-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
          {suspensa ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 text-sm text-amber-700 dark:text-amber-200" role="alert">
              <h1 className="mb-1 text-lg font-semibold">{t('suspensaTitulo')}</h1>
              <p>{t('suspensaTexto')}</p>
            </div>
          ) : (
            <>
              <div>
                <h1 className="titulo-pagina tela-entra mb-1">
                  {instituicao?.nome}
                  {instituicao?.sigla ? <span className="ml-2 text-ink-3">({instituicao.sigla})</span> : null}
                </h1>
                <p className="text-sm text-ink-3">{t('subtitulo')}</p>
              </div>

              {erro && (
                <p className="text-sm text-red-500" role="alert">
                  {erro}
                </p>
              )}
              {aviso && (
                <p className="text-sm text-emerald-600 dark:text-emerald-300" role="status">
                  {aviso}
                </p>
              )}

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
                {PERFIS_DA_INSTITUICAO.map((p) => (
                  <DashboardCard key={p} label={tPerfil(p)} valor={instituicao?.pessoas_por_perfil[p] ?? 0} cor="teal" />
                ))}
                <DashboardCard
                  label={t('pedidosPendentes')}
                  valor={pedidosPendentes}
                  cor="amber"
                  onClick={() => router.push('/usuarios')}
                />
              </div>
              <p className="text-sm">
                <Link href="/usuarios" className="text-brand-300 hover:underline">
                  {t('irUsuarios')}
                </Link>
              </p>

              <section className="space-y-3 rounded-xl border border-base-border bg-base-surface p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-3">{t('segundoAdminTitulo')}</h2>
                <p className="text-sm text-ink-2">{t('segundoAdminTexto')}</p>
                {candidatos.length === 0 ? (
                  <p className="text-sm text-ink-3">{t('semCandidatos')}</p>
                ) : (
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-64">
                      <label htmlFor="indicado" className="mb-1 block text-xs text-ink-3">
                        {t('pessoaIndicada')}
                      </label>
                      <select
                        id="indicado"
                        value={indicado}
                        onChange={(e) => setIndicado(e.target.value)}
                        className="w-full rounded-lg border border-base-border bg-base-surface2 px-3 py-2 text-sm text-ink"
                      >
                        <option value="">{t('escolha')}</option>
                        {candidatos.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.nome} - {tPerfil(p.perfil as Parameters<typeof tPerfil>[0])}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={!indicado || enviando}
                      onClick={indicar}
                      className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                    >
                      {t('indicar')}
                    </button>
                  </div>
                )}
              </section>

              <section>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">{t('atividadesTitulo')}</h2>
                <p className="mb-2 text-xs text-ink-3">{t('atividadesDica')}</p>
                <ListaAtividades itens={atividades} nomes={{ ...Object.fromEntries(pessoas.map((p) => [p.id, p.nome])), ...(meuId ? { [meuId]: t('voce') } : {}) }} />
              </section>
            </>
          )}
        </main>
      </div>
      {quadroConfirmacao}
    </div>
  )
}
