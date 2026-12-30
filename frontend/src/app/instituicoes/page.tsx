'use client'

// INSTITUICOES (30/11/2026, etapa 2; especificacao de 18/11, secao 4).
// So o administrador do Radix. Quatro abas:
//   - Aguardando: cadastros de instituicao com e-mail confirmado. Ajusta nome
//     e sigla e aprova (cria a instituicao e o 1o administrador dela) ou
//     recusa com motivo;
//   - Instituicoes: lista com pessoas por perfil; ao abrir, as pessoas, as
//     atividades (auditoria so daquela instituicao), editar nome e sigla,
//     suspender ou reativar;
//   - Indicacoes: 2o administrador indicado por uma instituicao (I5) - so vale
//     com a aprovacao daqui;
//   - Nomes antigos: textos livres de "instituicao" das contas antigas, para
//     ligar a uma instituicao cadastrada (I9).
// Toda regra e conferida no servidor; esta tela so organiza.

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import ListaAtividades, { type Atividade } from '../../components/instituicoes/ListaAtividades'
import { useConfirmacao } from '../../components/useConfirmacao'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import { etiquetaIdioma } from '../../lib/idioma'

const API = process.env.NEXT_PUBLIC_API_URL

type Aba = 'aguardando' | 'instituicoes' | 'indicacoes' | 'nomes'

interface PedidoInstituicao {
  id: number
  nome: string
  sigla: string | null
  cidade: string | null
  uf: string | null
  pais: string
  tipo: string
  admin_nome: string
  admin_email: string
  admin_cargo: string | null
  criado_em: string | null
}

interface Instituicao {
  id: number
  nome: string
  sigla: string | null
  cidade: string | null
  uf: string | null
  pais: string
  tipo: string
  situacao: 'ativa' | 'suspensa'
  aprovada_em: string | null
  parceira: boolean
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

interface Indicacao {
  id: number
  instituicao: string
  indicado_nome: string
  indicado_email: string
  perfil_atual: string
  criada_em: string | null
}

interface NomeAntigo {
  texto: string
  pessoas: number
}

async function lerErro(r: Response, padrao: string) {
  try {
    const d = await r.json()
    if (typeof d?.detail === 'string') return d.detail
  } catch {
    // sem corpo
  }
  return padrao
}

const total = (porPerfil: Record<string, number>) => Object.values(porPerfil).reduce((a, b) => a + b, 0)

export default function InstituicoesPage() {
  const router = useRouter()
  const t = useTranslations('Instituicoes')
  const tPerfil = useTranslations('Usuarios.perfis')
  const tTipo = useTranslations('CadastroInstituicao.tipos')
  const tComum = useTranslations('Comum')
  const idioma = useLocale()
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()

  const [pronto, setPronto] = useState(false)
  const [aba, setAba] = useState<Aba>('aguardando')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [avisoFalhou, setAvisoFalhou] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const [pedidos, setPedidos] = useState<PedidoInstituicao[]>([])
  const [ajustes, setAjustes] = useState<Record<number, { nome: string; sigla: string }>>({})
  const [recusa, setRecusa] = useState<{ id: number; motivo: string } | null>(null)
  const [instituicoes, setInstituicoes] = useState<Instituicao[]>([])
  const [indicacoes, setIndicacoes] = useState<Indicacao[]>([])
  const [nomes, setNomes] = useState<NomeAntigo[]>([])
  const [nomesEscolhidos, setNomesEscolhidos] = useState<string[]>([])
  const [destinoNomes, setDestinoNomes] = useState('')

  const [aberta, setAberta] = useState<(Instituicao & { pessoas: Pessoa[] }) | null>(null)
  const [atividades, setAtividades] = useState<Atividade[]>([])
  const [edicao, setEdicao] = useState<{ nome: string; sigla: string } | null>(null)

  async function ler<T>(caminho: string): Promise<T | null> {
    const r = await fetchOuNulo(`${API}${caminho}`, { credentials: 'include' })
    if (!r) {
      setErro(tComum('semConexao'))
      return null
    }
    if (!r.ok) {
      setErro(t('erroCarregar'))
      return null
    }
    return (await r.json()) as T
  }

  async function carregarTudo() {
    const [p, i, ind, n] = await Promise.all([
      ler<PedidoInstituicao[]>('/instituicoes/pedidos'),
      ler<Instituicao[]>('/instituicoes'),
      ler<Indicacao[]>('/instituicoes/indicacoes'),
      ler<NomeAntigo[]>('/instituicoes/nomes-antigos'),
    ])
    if (p) {
      setPedidos(p)
      setAjustes(Object.fromEntries(p.map((x) => [x.id, { nome: x.nome, sigla: x.sigla ?? '' }])))
    }
    if (i) setInstituicoes(i)
    if (ind) setIndicacoes(ind)
    if (n) setNomes(n)
  }

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((s) => {
    if (s.perfil !== 'administrador') {
      router.push('/acesso-negado?de=/instituicoes')
      return
    }
    setPronto(true)
    void carregarTudo()
  })

  async function enviar(caminho: string, metodo: string, corpo: unknown, sucesso: string, semAviso?: string): Promise<boolean> {
    if (ocupado) return false
    setErro('')
    setAviso('')
    setOcupado(true)
    try {
      const r = await fetchOuNulo(`${API}${caminho}`, {
        method: metodo,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
      })
      if (!r) {
        setErro(tComum('semConexao'))
        return false
      }
      if (!r.ok) {
        setErro(await lerErro(r, t('erroSalvar')))
        return false
      }
      // a decisao valeu, mas o e-mail de aviso nao saiu: a tela diz, para a pessoa ser avisada por outro meio
      const { aviso_enviado } = semAviso ? ((await r.json().catch(() => ({}))) as { aviso_enviado?: boolean }) : {}
      setAvisoFalhou(aviso_enviado === false)
      setAviso(semAviso && aviso_enviado === false ? semAviso : sucesso)
      await carregarTudo()
      return true
    } finally {
      setOcupado(false)
    }
  }

  async function aprovarPedido(p: PedidoInstituicao) {
    const a = ajustes[p.id] ?? { nome: p.nome, sigla: p.sigla ?? '' }
    const sim = await pedirConfirmacao({
      titulo: t('aprovarTitulo', { nome: a.nome }),
      texto: t('aprovarTexto', { admin: `${p.admin_nome} (${p.admin_email})` }),
      botao: t('aprovar'),
      cancelar: t('cancelar'),
    })
    if (!sim) return
    await enviar(`/instituicoes/pedidos/${p.id}/aprovar`, 'POST', { nome: a.nome.trim(), sigla: a.sigla.trim() || null }, t('aprovada', { nome: a.nome }), t('aprovadaSemAviso', { nome: a.nome }))
  }

  async function recusarPedido() {
    if (!recusa) return
    if (!recusa.motivo.trim()) {
      setErro(t('erroMotivo'))
      return
    }
    if (await enviar(`/instituicoes/pedidos/${recusa.id}/recusar`, 'POST', { motivo: recusa.motivo.trim() }, t('recusada'), t('recusadaSemAviso'))) setRecusa(null)
  }

  async function abrir(i: Instituicao) {
    setErro('')
    setEdicao(null)
    const [d, at] = await Promise.all([
      ler<Instituicao & { pessoas: Pessoa[] }>(`/instituicoes/${i.id}`),
      ler<Atividade[]>(`/instituicoes/${i.id}/atividades?limite=100`),
    ])
    if (d) setAberta(d)
    setAtividades(at ?? [])
  }

  async function salvarEdicao() {
    if (!aberta || !edicao) return
    if (await enviar(`/instituicoes/${aberta.id}`, 'PATCH', { nome: edicao.nome.trim(), sigla: edicao.sigla.trim() || null }, t('salva'))) {
      setEdicao(null)
      await abrir(aberta)
    }
  }

  async function mudarSituacao() {
    if (!aberta) return
    const suspender = aberta.situacao === 'ativa'
    const sim = await pedirConfirmacao({
      titulo: suspender ? t('suspenderTitulo', { nome: aberta.nome }) : t('reativarTitulo', { nome: aberta.nome }),
      texto: suspender ? t('suspenderTexto') : t('reativarTexto'),
      botao: suspender ? t('suspender') : t('reativar'),
      cancelar: t('cancelar'),
    })
    if (!sim) return
    if (await enviar(`/instituicoes/${aberta.id}`, 'PATCH', { situacao: suspender ? 'suspensa' : 'ativa' }, suspender ? t('suspensa') : t('reativada'))) {
      await abrir(aberta)
    }
  }

  async function mudarParceira() {
    if (!aberta) return
    const marcar = !aberta.parceira
    const sim = await pedirConfirmacao({
      titulo: marcar ? t('parceiraMarcarTitulo', { nome: aberta.nome }) : t('parceiraRemoverTitulo', { nome: aberta.nome }),
      texto: t('parceiraTexto'),
      botao: marcar ? t('parceiraMarcar') : t('parceiraRemover'),
      cancelar: t('cancelar'),
    })
    if (!sim) return
    if (await enviar(`/instituicoes/${aberta.id}/parceira`, 'PATCH', { parceira: marcar }, marcar ? t('parceiraMarcada') : t('parceiraRemovida'))) {
      await abrir(aberta)
    }
  }

  async function revisarIndicacao(ind: Indicacao, aprovar: boolean) {
    if (aprovar) {
      const sim = await pedirConfirmacao({
        titulo: t('indicacaoAprovarTitulo', { nome: ind.indicado_nome }),
        texto: t('indicacaoAprovarTexto', { instituicao: ind.instituicao }),
        botao: t('aprovar'),
        cancelar: t('cancelar'),
      })
      if (!sim) return
    }
    await enviar(`/instituicoes/indicacoes/${ind.id}/${aprovar ? 'aprovar' : 'recusar'}`, 'POST', undefined, aprovar ? t('indicacaoAprovada') : t('indicacaoRecusada'))
  }

  async function vincularNomes() {
    if (!destinoNomes || nomesEscolhidos.length === 0) {
      setErro(t('erroVincular'))
      return
    }
    const r = await fetchOuNulo(`${API}/instituicoes/${destinoNomes}/vincular-nomes`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ textos: nomesEscolhidos }),
    })
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroSalvar')))
      return
    }
    const d = await r.json().catch(() => ({}))
    setErro('')
    setAvisoFalhou(false)
    setAviso(t('vinculadas', { n: Number(d?.vinculadas) || 0 }))
    setNomesEscolhidos([])
    await carregarTudo()
  }

  const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(etiquetaIdioma(idioma)) : '—')
  const lugar = (x: { cidade: string | null; uf: string | null; pais: string }) =>
    [x.cidade, x.uf, x.pais !== 'Brasil' ? x.pais : null].filter(Boolean).join(' / ') || '—'

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-sm text-ink-3">{tComum('carregando')}</p>
      </main>
    )
  }

  const entrada = 'w-full rounded-lg border border-base-border bg-base-surface2 px-3 py-2 text-sm text-ink'
  const botao = 'rounded-md border border-base-border px-3 py-1.5 text-xs text-ink-2 hover:border-brand hover:text-brand-300 disabled:opacity-50'
  const ABAS: { chave: Aba; n: number }[] = [
    { chave: 'aguardando', n: pedidos.length },
    { chave: 'instituicoes', n: instituicoes.length },
    { chave: 'indicacoes', n: indicacoes.length },
    { chave: 'nomes', n: nomes.length },
  ]

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="min-w-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
          <div>
            <h1 className="titulo-pagina tela-entra mb-1">{t('titulo')}</h1>
            <p className="text-sm text-ink-3">{t('subtitulo')}</p>
          </div>

          <div role="tablist" aria-label={t('titulo')} className="flex flex-wrap gap-2">
            {ABAS.map(({ chave, n }) => (
              <button
                key={chave}
                type="button"
                role="tab"
                aria-selected={aba === chave}
                onClick={() => {
                  setAba(chave)
                  setAberta(null)
                }}
                className={`rounded-full border px-4 py-1.5 text-sm ${aba === chave ? 'border-brand bg-brand text-white' : 'border-base-border text-ink-2 hover:border-brand'}`}
              >
                {t(`abas.${chave}`)} ({n})
              </button>
            ))}
          </div>

          {erro && (
            <p className="text-sm text-red-500" role="alert">
              {erro}
            </p>
          )}
          {aviso && (
            <p className={`text-sm ${avisoFalhou ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300'}`} role="status">
              {aviso}
            </p>
          )}

          {aba === 'aguardando' && (
            <section className="space-y-4" role="tabpanel">
              <p className="text-xs text-ink-3">{t('aguardandoDica')}</p>
              {pedidos.length === 0 && <p className="text-sm text-ink-3">{t('nenhumPedido')}</p>}
              {pedidos.map((p) => {
                const a = ajustes[p.id] ?? { nome: p.nome, sigla: p.sigla ?? '' }
                return (
                  <article key={p.id} className="space-y-3 rounded-xl border border-base-border bg-base-surface p-4">
                    <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                      <div>
                        <label htmlFor={`nome-${p.id}`} className="mb-1 block text-xs text-ink-3">
                          {t('nomeAjustavel')}
                        </label>
                        <input
                          id={`nome-${p.id}`}
                          value={a.nome}
                          maxLength={200}
                          onChange={(e) => setAjustes({ ...ajustes, [p.id]: { ...a, nome: e.target.value } })}
                          className={entrada}
                        />
                      </div>
                      <div>
                        <label htmlFor={`sigla-${p.id}`} className="mb-1 block text-xs text-ink-3">
                          {t('sigla')}
                        </label>
                        <input
                          id={`sigla-${p.id}`}
                          value={a.sigla}
                          maxLength={30}
                          onChange={(e) => setAjustes({ ...ajustes, [p.id]: { ...a, sigla: e.target.value } })}
                          className={entrada}
                        />
                      </div>
                    </div>
                    <dl className="grid gap-x-6 gap-y-1 text-sm text-ink-2 sm:grid-cols-2">
                      <div>
                        <dt className="inline text-ink-3">{t('tipo')}: </dt>
                        <dd className="inline">{tTipo(p.tipo as Parameters<typeof tTipo>[0])}</dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-3">{t('lugar')}: </dt>
                        <dd className="inline">{lugar(p)}</dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-3">{t('administrador')}: </dt>
                        <dd className="inline">
                          {p.admin_nome}
                          {p.admin_cargo ? ` - ${p.admin_cargo}` : ''} ({p.admin_email})
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-3">{t('recebidoEm')}: </dt>
                        <dd className="inline">{data(p.criado_em)}</dd>
                      </div>
                    </dl>
                    {recusa?.id === p.id ? (
                      <div className="space-y-2">
                        <label htmlFor={`motivo-${p.id}`} className="block text-xs text-ink-3">
                          {t('motivoRecusa')}
                        </label>
                        <textarea
                          id={`motivo-${p.id}`}
                          rows={2}
                          maxLength={500}
                          value={recusa.motivo}
                          onChange={(e) => setRecusa({ id: p.id, motivo: e.target.value })}
                          className={entrada}
                        />
                        <div className="flex gap-2">
                          <button type="button" disabled={ocupado} onClick={recusarPedido} className={botao}>
                            {t('confirmarRecusa')}
                          </button>
                          <button type="button" onClick={() => setRecusa(null)} className={botao}>
                            {t('cancelar')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={ocupado || a.nome.trim().length < 3}
                          onClick={() => aprovarPedido(p)}
                          className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                        >
                          {t('aprovar')}
                        </button>
                        <button type="button" onClick={() => setRecusa({ id: p.id, motivo: '' })} className={botao}>
                          {t('recusar')}
                        </button>
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          )}

          {aba === 'instituicoes' && !aberta && (
            <section role="tabpanel" className="overflow-x-auto rounded-xl border border-base-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-base-surface text-ink-3">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t('instituicao')}</th>
                    <th className="px-4 py-3 font-medium">{t('tipo')}</th>
                    <th className="px-4 py-3 font-medium">{t('lugar')}</th>
                    <th className="px-4 py-3 font-medium">{t('situacao')}</th>
                    <th className="px-4 py-3 font-medium">{t('pessoas')}</th>
                    <th className="px-4 py-3 font-medium">{t('acoes')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-base-border">
                  {instituicoes.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-ink-3">
                        {t('nenhumaInstituicao')}
                      </td>
                    </tr>
                  )}
                  {instituicoes.map((i) => (
                    <tr key={i.id} className="text-ink-2">
                      <td className="px-4 py-3">
                        {i.nome}
                        {i.sigla ? <span className="ml-1 text-ink-3">({i.sigla})</span> : null}
                      </td>
                      <td className="px-4 py-3">{tTipo(i.tipo as Parameters<typeof tTipo>[0])}</td>
                      <td className="px-4 py-3">{lugar(i)}</td>
                      <td className="px-4 py-3">{t(`situacoes.${i.situacao}`)}</td>
                      <td className="px-4 py-3" title={Object.entries(i.pessoas_por_perfil).map(([p, n]) => `${tPerfil(p as Parameters<typeof tPerfil>[0])}: ${n}`).join(', ')}>
                        {total(i.pessoas_por_perfil)}
                      </td>
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => abrir(i)} className={botao}>
                          {t('abrir')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {aba === 'instituicoes' && aberta && (
            <section role="tabpanel" className="space-y-5">
              <button type="button" onClick={() => setAberta(null)} className={botao}>
                ← {t('voltarLista')}
              </button>
              <div className="space-y-3 rounded-xl border border-base-border bg-base-surface p-4">
                {edicao ? (
                  <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
                    <div>
                      <label htmlFor="editar-nome" className="mb-1 block text-xs text-ink-3">
                        {t('nomeAjustavel')}
                      </label>
                      <input id="editar-nome" value={edicao.nome} maxLength={200} onChange={(e) => setEdicao({ ...edicao, nome: e.target.value })} className={entrada} />
                    </div>
                    <div>
                      <label htmlFor="editar-sigla" className="mb-1 block text-xs text-ink-3">
                        {t('sigla')}
                      </label>
                      <input id="editar-sigla" value={edicao.sigla} maxLength={30} onChange={(e) => setEdicao({ ...edicao, sigla: e.target.value })} className={entrada} />
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={ocupado || edicao.nome.trim().length < 3} onClick={salvarEdicao} className={botao}>
                        {t('salvar')}
                      </button>
                      <button type="button" onClick={() => setEdicao(null)} className={botao}>
                        {t('cancelar')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold text-ink">
                      {aberta.nome}
                      {aberta.sigla ? <span className="ml-2 text-ink-3">({aberta.sigla})</span> : null}
                    </h2>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setEdicao({ nome: aberta.nome, sigla: aberta.sigla ?? '' })} className={botao}>
                        {t('editarNomeSigla')}
                      </button>
                      <button type="button" disabled={ocupado} onClick={mudarParceira} className={botao}>
                        {aberta.parceira ? t('parceiraRemover') : t('parceiraMarcar')}
                      </button>
                      <button
                        type="button"
                        disabled={ocupado}
                        onClick={mudarSituacao}
                        className="rounded-md border border-red-800/60 px-3 py-1.5 text-xs text-red-500 hover:bg-red-950/30 disabled:opacity-50 dark:text-red-300"
                      >
                        {aberta.situacao === 'ativa' ? t('suspender') : t('reativar')}
                      </button>
                    </div>
                  </div>
                )}
                <p className="text-sm text-ink-2">
                  {t(`situacoes.${aberta.situacao}`)} · {tTipo(aberta.tipo as Parameters<typeof tTipo>[0])} · {lugar(aberta)} · {t('aprovadaEm')} {data(aberta.aprovada_em)}
                  {aberta.parceira && <span className="ml-2 rounded-full bg-brand/15 px-2 py-0.5 text-xs font-semibold text-brand">{t('parceiraSelo')}</span>}
                </p>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">
                  {t('pessoasTitulo', { n: aberta.pessoas.length })}
                </h3>
                {aberta.pessoas.length === 0 ? (
                  <p className="text-sm text-ink-3">{t('semPessoas')}</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-base-border">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-base-surface text-ink-3">
                        <tr>
                          <th className="px-3 py-2 font-medium">{t('pessoa.nome')}</th>
                          <th className="px-3 py-2 font-medium">{t('pessoa.email')}</th>
                          <th className="px-3 py-2 font-medium">{t('pessoa.perfil')}</th>
                          <th className="px-3 py-2 font-medium">{t('pessoa.situacao')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-base-border">
                        {aberta.pessoas.map((p) => (
                          <tr key={p.id} className="text-ink-2">
                            <td className="px-3 py-2">{p.nome}</td>
                            <td className="px-3 py-2">{p.email}</td>
                            <td className="px-3 py-2">{tPerfil(p.perfil as Parameters<typeof tPerfil>[0])}</td>
                            <td className="px-3 py-2">{p.bloqueado ? t('pessoa.bloqueada') : p.ativo ? t('pessoa.ativa') : t('pessoa.inativa')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">{t('atividadesTitulo')}</h3>
                <ListaAtividades itens={atividades} nomes={Object.fromEntries(aberta.pessoas.map((p) => [p.id, p.nome]))} />
              </div>
            </section>
          )}

          {aba === 'indicacoes' && (
            <section role="tabpanel" className="space-y-3">
              <p className="text-xs text-ink-3">{t('indicacoesDica')}</p>
              {indicacoes.length === 0 && <p className="text-sm text-ink-3">{t('nenhumaIndicacao')}</p>}
              {indicacoes.map((ind) => (
                <article key={ind.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-base-border bg-base-surface p-4">
                  <div className="text-sm text-ink-2">
                    <p className="font-medium text-ink">
                      {ind.indicado_nome} ({ind.indicado_email})
                    </p>
                    <p>
                      {ind.instituicao} · {t('perfilAtual')}: {tPerfil(ind.perfil_atual as Parameters<typeof tPerfil>[0])} · {data(ind.criada_em)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => revisarIndicacao(ind, true)}
                      className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                    >
                      {t('aprovar')}
                    </button>
                    <button type="button" disabled={ocupado} onClick={() => revisarIndicacao(ind, false)} className={botao}>
                      {t('recusar')}
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}

          {aba === 'nomes' && (
            <section role="tabpanel" className="space-y-4">
              <p className="text-xs text-ink-3">{t('nomesDica')}</p>
              {nomes.length === 0 ? (
                <p className="text-sm text-ink-3">{t('nenhumNomeAntigo')}</p>
              ) : (
                <>
                  <fieldset className="space-y-1 rounded-xl border border-base-border bg-base-surface p-4">
                    <legend className="px-1 text-xs text-ink-3">{t('nomesEscolha')}</legend>
                    {nomes.map((n) => (
                      <label key={n.texto} className="flex items-center gap-2 text-sm text-ink-2">
                        <input
                          type="checkbox"
                          checked={nomesEscolhidos.includes(n.texto)}
                          onChange={(e) =>
                            setNomesEscolhidos(e.target.checked ? [...nomesEscolhidos, n.texto] : nomesEscolhidos.filter((x) => x !== n.texto))
                          }
                        />
                        <span>
                          “{n.texto}” · {t('nPessoas', { n: n.pessoas })}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-64">
                      <label htmlFor="destino-nomes" className="mb-1 block text-xs text-ink-3">
                        {t('nomesDestino')}
                      </label>
                      <select id="destino-nomes" value={destinoNomes} onChange={(e) => setDestinoNomes(e.target.value)} className={entrada}>
                        <option value="">{t('escolhaInstituicao')}</option>
                        {instituicoes.map((i) => (
                          <option key={i.id} value={String(i.id)}>
                            {i.sigla ? `${i.sigla} - ${i.nome}` : i.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button type="button" disabled={ocupado} onClick={vincularNomes} className={botao}>
                      {t('vincular')}
                    </button>
                  </div>
                  <p className="text-xs text-ink-3">{t('nomesNota')}</p>
                </>
              )}
            </section>
          )}
        </main>
      </div>
      {quadroConfirmacao}
    </div>
  )
}
