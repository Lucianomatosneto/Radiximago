'use client'

import AvisoEmail from '../../components/AvisoEmail'
import { useEffect, useId, useState, FormEvent, ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import DashboardCard from '../../components/DashboardCard'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import { etiquetaIdioma } from '../../lib/idioma'

const PERFIS = ['administrador', 'curador', 'professor', 'estudante', 'pesquisador', 'suporte'] as const

// Perfis que o admin pode conceder ao aprovar uma solicitacao de acesso -
// os mesmos autosolicitaveis pelo formulario publico (nao inclui
// administrador/suporte, que exigem criacao manual via "Novo usuário").
const PERFIS_CONCEDIVEIS = ['curador', 'professor', 'estudante', 'pesquisador'] as const

// Instituicoes (30/11/2026, etapa 2): o administrador da instituicao usa esta
// mesma tela, mas o servidor so devolve as pessoas dos 4 perfis da
// instituicao dele. Aqui escondemos o que ele nao pode fazer (criar, editar,
// excluir, ver excluidos, encerrar o acesso de todos) - a protecao de verdade
// esta no servidor; isto evita botoes que so dariam "acesso negado".
const PERFIL_GESTOR_INSTITUICAO = 'administrador_instituicao'

interface InstituicaoResumo {
  id: number
  nome: string
  sigla: string | null
}

// A intencao declarada pelo solicitante mapeia direto pra um dos perfis
// concediveis - so serve de sugestao inicial, o admin sempre confirma ou
// troca o perfil antes de aprovar.
function perfilSugeridoParaIntencao(intencao: string): string {
  return (PERFIS_CONCEDIVEIS as readonly string[]).includes(intencao) ? intencao : 'estudante'
}

interface Usuario {
  id: number
  nome: string
  email: string
  perfil: string
  instituicao: string | null
  /** instituicao cadastrada (30/11/2026); null = sem vinculo */
  instituicao_id?: number | null
  ativo: boolean
  bloqueado: boolean
  criado_em?: string
}

interface UsuarioExcluido {
  id: number
  nome: string
  email: string
  perfil: string
  instituicao: string | null
  excluido_em?: string
  excluido_por?: string | null
}

interface SolicitacaoAcesso {
  id: number
  nome: string
  email: string
  instituicao: string | null
  perfil_solicitado: string
  motivo: string | null
  status: string
  motivo_rejeicao: string | null
  criado_em?: string
  /** M2: o e-mail ja tem conta ativa (perfil dela) */
  conta_existente_perfil?: string | null
}

function formatarData(valor: string | undefined, idioma: string): string {
  if (!valor) return '—'
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return '—'
  return data.toLocaleDateString(etiquetaIdioma(idioma))
}

function statusDoUsuario(
  usuario: Usuario,
  t: ReturnType<typeof useTranslations>
): { label: string; classe: string } {
  if (usuario.bloqueado) {
    return { label: t('statusBloqueado'), classe: 'bg-red-500/15 text-red-300 border-red-600/40' }
  }
  if (!usuario.ativo) {
    return { label: t('statusInativo'), classe: 'bg-slate-500/15 text-slate-300 border-slate-600/40' }
  }
  return { label: t('statusAtivo'), classe: 'bg-emerald-500/15 text-emerald-300 border-emerald-600/40' }
}

async function extrairErro(response: Response, generica: string): Promise<string> {
  try {
    const dados = await response.json()
    if (typeof dados?.detail === 'string') return dados.detail
  } catch {
    // resposta sem corpo JSON legivel
  }
  return generica
}

// A janela leva o NOME do proprio titulo (aria-labelledby): o leitor de tela
// anuncia "Editar usuário, caixa de dialogo" (correcao de 13/11/2026)
function Modal({ titulo, children, onFechar, fecharRotulo }: { titulo: ReactNode; children: ReactNode; onFechar: () => void; fecharRotulo: string }) {
  const idTitulo = useId()
  // Esc fecha (= cancelar); clique fora tambem (reteste do M1, 01/11/2026)
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onFechar()
      }
    }
    document.addEventListener('keydown', aoTeclar, true)
    return () => document.removeEventListener('keydown', aoTeclar, true)
  }, [onFechar])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal="true" aria-labelledby={idTitulo}>
      <div className="w-full max-w-md rounded-xl border border-base-border bg-base-surface p-6 shadow-2xl">
        <h2 id={idTitulo} className="mb-4 text-lg font-semibold text-slate-100">
          {titulo}
        </h2>
        {children}
      </div>
      <button
        type="button"
        aria-label={fecharRotulo}
        onClick={onFechar}
        className="fixed inset-0 -z-10"
      />
    </div>
  )
}

// Lista FECHADA de meios de conferir a identidade (docs/SEGURANCA.md 3.4.1).
const MEIOS_CONFERENCIA = ['email_cadastrado', 'presencial', 'videochamada', 'responsavel_academico'] as const
type MeioConferencia = (typeof MEIOS_CONFERENCIA)[number]

export default function UsuariosPage() {
  const t = useTranslations('Usuarios')
  const tSF = useTranslations('SegundoFator')
  const tComum = useTranslations('Comum')
  const idioma = useLocale()
  const router = useRouter()
  // ids que ligam cada rotulo ao seu campo (htmlFor/id - correcao de 13/11/2026)
  const id = useId()
  const [autenticado, setAutenticado] = useState(false)
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  // ponto 25 (30/11/2026): contas de demonstracao fora dos cartoes de contagem
  const usuariosReais = usuarios.filter((u) => !u.email.toLowerCase().endsWith('@radiximago.example.com'))
  const [carregando, setCarregando] = useState(true)

  const [busca, setBusca] = useState('')
  const [filtroPerfil, setFiltroPerfil] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')

  const [edicao, setEdicao] = useState<{ usuario: Usuario; nome: string; instituicao: string } | null>(null)
  const [salvandoEdicao, setSalvandoEdicao] = useState(false)
  const [erroEdicao, setErroEdicao] = useState('')

  const [modalCriacaoAberto, setModalCriacaoAberto] = useState(false)
  const [criando, setCriando] = useState(false)
  const [erroCriacao, setErroCriacao] = useState('')
  const [formCriacao, setFormCriacao] = useState({
    nome: '',
    email: '',
    senha: '',
    perfil: 'estudante',
    instituicao: '',
  })

  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoAcesso[]>([])
  const [carregandoSolicitacoes, setCarregandoSolicitacoes] = useState(true)
  const [erroSolicitacoes, setErroSolicitacoes] = useState('')
  const [processandoSolicitacaoId, setProcessandoSolicitacaoId] = useState<number | null>(null)
  const [rejeicao, setRejeicao] = useState<{ solicitacao: SolicitacaoAcesso; motivo: string } | null>(null)
  const [erroRejeicao, setErroRejeicao] = useState('')
  const [avisoNaoEnviado, setAvisoNaoEnviado] = useState('')
  const [aprovacao, setAprovacao] = useState<{ solicitacao: SolicitacaoAcesso; perfil: string } | null>(null)
  const [erroAprovacao, setErroAprovacao] = useState('')

  const [exclusao, setExclusao] = useState<Usuario | null>(null)
  const [redefinicao, setRedefinicao] = useState<{ usuario: Usuario; meios: MeioConferencia[]; seguiu: boolean; erro: string; enviando: boolean } | null>(null)
  const [excluindo, setExcluindo] = useState(false)
  const [erroExclusao, setErroExclusao] = useState('')
  const [avisoAcessos, setAvisoAcessos] = useState('')

  const [mostrarExcluidos, setMostrarExcluidos] = useState(false)
  const [usuariosExcluidos, setUsuariosExcluidos] = useState<UsuarioExcluido[]>([])
  const [carregandoExcluidos, setCarregandoExcluidos] = useState(false)
  const [erroExcluidos, setErroExcluidos] = useState('')
  const [meuId, setMeuId] = useState<number | null>(null)
  // administrador da instituicao (true) ou administrador do Radix (false)
  const [gestorInstituicao, setGestorInstituicao] = useState(false)
  const [minhaInstituicao, setMinhaInstituicao] = useState<string>('')
  // administrador do Radix: filtro por instituicao ('' = todas, 'sem' = sem vinculo)
  const [instituicoes, setInstituicoes] = useState<InstituicaoResumo[]>([])
  const [filtroInstituicao, setFiltroInstituicao] = useState('')
  // CONFIRMACAO NA PROPRIA TELA (reteste do M1, 01/11/2026): a janela nativa
  // do navegador (window.confirm) podia ser aceita sozinha por ferramentas e
  // passar despercebida - agora e um quadro do Radix com Cancelar/Confirmar
  const [confirmacao, setConfirmacao] = useState<{ texto: string; botao: string; responder: (sim: boolean) => void } | null>(null)
  function pedirConfirmacao(texto: string, botao: string): Promise<boolean> {
    return new Promise((responder) => setConfirmacao({ texto, botao, responder }))
  }
  function responderConfirmacao(sim: boolean) {
    confirmacao?.responder(sim)
    setConfirmacao(null)
  }

  // sessao (Fase 3e): 401 -> login; sem conexao -> aviso + Tentar de novo
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao, { semConexao: avisarSemConexao }) => {
    async function buscarUsuarios() {
      try {
        const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/`, {
          credentials: 'include',
        })
        if (response.status === 401) {
          router.push('/login')
          return
        }
        if (response.status >= 500) {
          // servidor fora nao e motivo para deslogar nem "acesso negado" (Fase 3e)
          avisarSemConexao()
          return
        }
        if (!response.ok) {
          // 403 = logado, mas sem permissao (antes ia para o login)
          router.push('/acesso-negado?de=/usuarios')
          return
        }
        const dados: Usuario[] = await response.json()
        setUsuarios(dados)
        setCarregando(false)
      } catch {
        // sem conexao: antes ia ao login (Fase 3e)
        avisarSemConexao()
      }
    }

    async function buscarSolicitacoes() {
      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/users/access-requests?status_filtro=pendente`,
          { credentials: 'include' }
        )
        if (!response.ok) {
          setErroSolicitacoes(t('erroCarregarSolicitacoes'))
          return
        }
        const dados: SolicitacaoAcesso[] = await response.json()
        setSolicitacoes(dados)
      } catch {
        // sem conexao: avisa (antes a falha passava em silencio - 13/11/2026)
        setErroSolicitacoes(t('erroCarregarSolicitacoes'))
      } finally {
        setCarregandoSolicitacoes(false)
      }
    }

    if (sessao.perfil !== 'administrador' && sessao.perfil !== PERFIL_GESTOR_INSTITUICAO) {
      router.push('/acesso-negado?de=/usuarios')
      return
    }
    const ehGestor = sessao.perfil === PERFIL_GESTOR_INSTITUICAO
    setGestorInstituicao(ehGestor)
    setMeuId(sessao.id)
    setAutenticado(true)
    void buscarUsuarios()
    void buscarSolicitacoes()
    if (ehGestor) {
      void fetchOuNulo(`${process.env.NEXT_PUBLIC_API_URL}/instituicoes/minha`, { credentials: 'include' })
        .then((r) => (r && r.ok ? r.json() : null))
        .then((d) => setMinhaInstituicao(d?.sigla ? `${d.nome} (${d.sigla})` : d?.nome ?? ''))
        .catch(() => undefined)
    } else {
      void fetchOuNulo(`${process.env.NEXT_PUBLIC_API_URL}/instituicoes`, { credentials: 'include' })
        .then((r) => (r && r.ok ? r.json() : []))
        .then((d) => setInstituicoes(Array.isArray(d) ? d : []))
        .catch(() => undefined)
    }
  })

  const usuariosFiltrados = usuarios.filter((usuario) => {
    const termo = busca.trim().toLowerCase()
    const bateBusca =
      termo === '' ||
      usuario.nome.toLowerCase().includes(termo) ||
      usuario.email.toLowerCase().includes(termo)

    const batePerfil = filtroPerfil === '' || usuario.perfil === filtroPerfil

    const bateStatus =
      filtroStatus === '' ||
      (filtroStatus === 'bloqueado' && usuario.bloqueado) ||
      (filtroStatus === 'ativo' && usuario.ativo && !usuario.bloqueado)

    const bateInstituicao =
      filtroInstituicao === '' ||
      (filtroInstituicao === 'sem' ? !usuario.instituicao_id : String(usuario.instituicao_id ?? '') === filtroInstituicao)

    return bateBusca && batePerfil && bateStatus && bateInstituicao
  })

  async function alternarBloqueio(usuario: Usuario) {
    if (!autenticado) return
    // M1 (01/11/2026): bloquear pede confirmacao dizendo quem e o que acontece
    if (!usuario.bloqueado && !(await pedirConfirmacao(t('confirmarBloquear', { nome: usuario.nome, email: usuario.email }), t('simBloquear')))) return
    setAvisoAcessos('')
    const response = await fetchOuNulo(`${process.env.NEXT_PUBLIC_API_URL}/users/${usuario.id}/block`, {
      method: 'PATCH',
      credentials: 'include',
    })
    if (!response) {
      setAvisoAcessos(tComum('semConexao'))
      return
    }

    if (response.status === 401) {
      router.push('/login')
      return
    }
    if (!response.ok) {
      // antes a recusa era silenciosa; agora a mensagem do servidor aparece
      setAvisoAcessos(await extrairErro(response, t('erroBloquear')))
      return
    }

    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuario.id ? { ...u, bloqueado: !u.bloqueado } : u))
    )
  }

  // Encerrar acessos (OWASP ASVS 7.4.5): derruba as sessoes abertas - a
  // pessoa so precisa entrar de novo (para impedir o acesso, use Bloquear).
  async function encerrarAcessos(usuario: Usuario | null) {
    if (!autenticado) return
    if (!usuario && !(await pedirConfirmacao(t('confirmarEncerrarTodos'), t('simEncerrar')))) return
    if (usuario && !(await pedirConfirmacao(t('confirmarEncerrarUm', { nome: usuario.nome }), t('simEncerrar')))) return
    setAvisoAcessos('')
    const caminho = usuario ? `/users/${usuario.id}/encerrar-sessoes` : '/admin/sessoes/encerrar-todas'
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}${caminho}`, {
        method: 'POST',
        credentials: 'include',
      })
      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setAvisoAcessos(t('erroEncerrarAcessos'))
        return
      }
      const dados = await response.json()
      setAvisoAcessos(
        usuario
          ? t('acessosEncerrados', { quantidade: dados.encerradas ?? 0, nome: usuario.nome })
          : t('acessosTodosEncerrados', { quantidade: dados.encerradas ?? 0 })
      )
    } catch {
      setAvisoAcessos(t('erroEncerrarAcessos'))
    }
  }

  // Redefinir o login em duas etapas (pessoa perdeu o celular E os codigos
  // de recuperacao): apaga o cadastro do aplicativo e encerra os acessos;
  // no proximo login ela cadastra de novo. Exige confirmar a identidade antes.
  function redefinirSegundoFator(usuario: Usuario) {
    if (!autenticado) return
    setRedefinicao({ usuario, meios: [], seguiu: false, erro: '', enviando: false })
  }

  function alternarMeio(meio: MeioConferencia) {
    setRedefinicao((atual) =>
      atual ? { ...atual, erro: '', meios: atual.meios.includes(meio) ? atual.meios.filter((m) => m !== meio) : [...atual.meios, meio] } : atual
    )
  }

  // ASVS 6.4.4: o botao so funciona com DOIS meios de conferencia marcados e a
  // confirmacao do procedimento; o servidor confere de novo e registra na
  // auditoria quais meios foram usados (sem documento nem dado pessoal).
  async function confirmarRedefinicao() {
    if (!redefinicao || redefinicao.enviando || redefinicao.meios.length < 2 || !redefinicao.seguiu) return
    const { usuario, meios } = redefinicao
    setRedefinicao({ ...redefinicao, enviando: true, erro: '' })
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/${usuario.id}/redefinir-segundo-fator`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meios, procedimento_seguido: true }),
      })
      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        const dados = await response.json().catch(() => ({}))
        const msg = typeof dados?.detail === 'string' ? dados.detail : tSF('erroGenerico')
        setRedefinicao((atual) => (atual ? { ...atual, enviando: false, erro: msg } : atual))
        return
      }
      setRedefinicao(null)
      setAvisoAcessos(tSF('redefinido', { nome: usuario.nome }))
    } catch {
      setRedefinicao((atual) => (atual ? { ...atual, enviando: false, erro: tSF('erroGenerico') } : atual))
    }
  }

  function abrirExclusao(usuario: Usuario) {
    setErroExclusao('')
    setExclusao(usuario)
  }

  async function confirmarExclusao() {
    if (!exclusao || !autenticado) return
    setExcluindo(true)
    setErroExclusao('')

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/${exclusao.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroExclusao(await extrairErro(response, t('erroExcluirUsuario')))
        return
      }

      setUsuarios((prev) => prev.filter((u) => u.id !== exclusao.id))
      setExclusao(null)
    } catch {
      // sem conexao: avisa na janela; a pessoa continua na lista
      setErroExclusao(t('erroExcluirUsuario'))
    } finally {
      setExcluindo(false)
    }
  }

  async function alternarListaExcluidos() {
    if (mostrarExcluidos) {
      setMostrarExcluidos(false)
      return
    }
    setMostrarExcluidos(true)
    if (!autenticado || usuariosExcluidos.length > 0) return

    setCarregandoExcluidos(true)
    setErroExcluidos('')
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/deleted`, {
        credentials: 'include',
      })
      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroExcluidos(t('erroCarregarExcluidos'))
        return
      }
      const dados: UsuarioExcluido[] = await response.json()
      setUsuariosExcluidos(dados)
    } catch {
      setErroExcluidos(t('erroCarregarExcluidos'))
    } finally {
      setCarregandoExcluidos(false)
    }
  }

  function abrirAprovacao(solicitacao: SolicitacaoAcesso) {
    setErroAprovacao('')
    setAprovacao({ solicitacao, perfil: perfilSugeridoParaIntencao(solicitacao.perfil_solicitado) })
  }

  async function confirmarAprovacao(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!aprovacao || !autenticado) return

    setProcessandoSolicitacaoId(aprovacao.solicitacao.id)
    setErroAprovacao('')

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/users/access-requests/${aprovacao.solicitacao.id}/approve`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ perfil_concedido: aprovacao.perfil }),
        }
      )

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroAprovacao(await extrairErro(response, t('erroAprovarSolicitacao')))
        return
      }

      const { aviso_enviado, ...novoUsuario }: Usuario & { aviso_enviado?: boolean } = await response.json()
      // a decisao valeu; so o e-mail falhou (RDX-244)
      setAvisoNaoEnviado(aviso_enviado === false ? t('avisoNaoEnviado', { nome: novoUsuario.nome, decisao: 'aprovado' }) : '')
      setUsuarios((prev) => [...prev, novoUsuario])
      setSolicitacoes((prev) => prev.filter((s) => s.id !== aprovacao.solicitacao.id))
      setAprovacao(null)
    } catch {
      setErroAprovacao(t('erroAprovarSolicitacao'))
    } finally {
      setProcessandoSolicitacaoId(null)
    }
  }

  function abrirRejeicao(solicitacao: SolicitacaoAcesso) {
    setErroRejeicao('')
    setRejeicao({ solicitacao, motivo: '' })
  }

  async function confirmarRejeicao(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!rejeicao || !autenticado) return

    if (!rejeicao.motivo.trim()) {
      setErroRejeicao(t('erroMotivoRejeicaoObrigatorio'))
      return
    }

    setProcessandoSolicitacaoId(rejeicao.solicitacao.id)
    setErroRejeicao('')

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/users/access-requests/${rejeicao.solicitacao.id}/reject`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ motivo: rejeicao.motivo }),
        }
      )

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroRejeicao(await extrairErro(response, t('erroRejeitarSolicitacao')))
        return
      }

      const { aviso_enviado }: { aviso_enviado?: boolean } = await response.json()
      setAvisoNaoEnviado(aviso_enviado === false ? t('avisoNaoEnviado', { nome: rejeicao.solicitacao.nome, decisao: 'rejeitado' }) : '')
      setSolicitacoes((prev) => prev.filter((s) => s.id !== rejeicao.solicitacao.id))
      setRejeicao(null)
    } catch {
      setErroRejeicao(t('erroRejeitarSolicitacao'))
    } finally {
      setProcessandoSolicitacaoId(null)
    }
  }

  function abrirEdicao(usuario: Usuario) {
    setErroEdicao('')
    setEdicao({ usuario, nome: usuario.nome, instituicao: usuario.instituicao ?? '' })
  }

  async function salvarEdicao(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!edicao || !autenticado) return

    setSalvandoEdicao(true)
    setErroEdicao('')

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/users/${edicao.usuario.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            nome: edicao.nome,
            instituicao: edicao.instituicao.trim() || null,
          }),
        }
      )

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroEdicao(await extrairErro(response, t('erroSalvarAlteracoes')))
        return
      }

      const atualizado: Usuario = await response.json()
      setUsuarios((prev) => prev.map((u) => (u.id === atualizado.id ? atualizado : u)))
      setEdicao(null)
    } catch {
      setErroEdicao(t('erroSalvarAlteracoes'))
    } finally {
      setSalvandoEdicao(false)
    }
  }

  function abrirCriacao() {
    setErroCriacao('')
    setFormCriacao({ nome: '', email: '', senha: '', perfil: 'estudante', instituicao: '' })
    setModalCriacaoAberto(true)
  }

  async function criarUsuario(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!autenticado) return

    if (formCriacao.senha.length < 8) {
      setErroCriacao(t('erroSenhaCurta'))
      return
    }

    setCriando(true)
    setErroCriacao('')

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          nome: formCriacao.nome,
          email: formCriacao.email,
          senha: formCriacao.senha,
          perfil: formCriacao.perfil,
          instituicao: formCriacao.instituicao.trim() || null,
        }),
      })

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroCriacao(await extrairErro(response, t('erroCriarUsuario')))
        return
      }

      const novo: Usuario = await response.json()
      setUsuarios((prev) => [...prev, novo])
      setModalCriacaoAberto(false)
    } catch {
      setErroCriacao(t('erroCriarUsuario'))
    } finally {
      setCriando(false)
    }
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (carregando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />

      {/* min-w-0: sem isto a tabela larga empurrava a pagina para alem da tela
          (rolagem para os lados e menu do usuario escondido - reteste 01/11/2026);
          agora so a TABELA rola para os lados, dentro do quadro dela */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />

        <main className="min-w-0 flex-1 overflow-y-auto p-8">
          <h1 className="titulo-pagina tela-entra mb-1">{t('titulo')}</h1>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <p className="text-sm text-slate-500">
              {gestorInstituicao
                ? t('subtituloInstituicao', { instituicao: minhaInstituicao || '…' })
                : t('subtitulo')}
            </p>
            {!gestorInstituicao && (
            <button
              type="button"
              onClick={() => encerrarAcessos(null)}
              className="rounded-md border border-red-800/60 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950/40"
              title={t('encerrarAcessosTodosDica')}
            >
              {t('encerrarAcessosTodos')}
            </button>
            )}
          </div>
          {avisoAcessos && (
            <p className="-mt-3 mb-6 text-sm text-amber-300" role="status">
              {avisoAcessos}
            </p>
          )}

          {avisoNaoEnviado && (
            <p className="-mt-3 mb-6 text-sm text-amber-300" role="status">
              {avisoNaoEnviado}
            </p>
          )}
          {erroSolicitacoes && (
            <p className="-mt-3 mb-6 text-sm text-red-400" role="alert">
              {erroSolicitacoes}
            </p>
          )}

          {/* B1 (01/11/2026): os cartoes usam os MESMOS nomes do filtro "Perfil"
              (antes "Docentes" contava so professores) e clicar filtra a lista */}
          <div className="mb-2 grid grid-cols-2 gap-4 sm:grid-cols-3 2xl:grid-cols-6">
            {/* 30/11/2026 (relatorio, ponto 25): os cartoes contam as MESMAS
                pessoas que o Painel e os Relatorios - contas de demonstracao
                (@radiximago.example.com) ficam fora e sao informadas a parte;
                a lista abaixo continua mostrando todas, para gerenciar */}
            <DashboardCard
              label={t('cards.totalUsuarios')}
              valor={usuariosReais.length}
              detalhe={usuarios.length > usuariosReais.length ? t('cards.maisDemonstracao', { n: usuarios.length - usuariosReais.length }) : undefined}
              cor="blue"
              onClick={() => setFiltroPerfil('')}
              ativo={filtroPerfil === ''}
            />
            {(gestorInstituicao
              ? (['curador', 'professor', 'estudante', 'pesquisador'] as const)
              : (['administrador', 'curador', 'professor', 'estudante'] as const)
            ).map((perfil) => (
              <DashboardCard
                key={perfil}
                label={t(`cards.porPerfil.${perfil}`)}
                valor={usuariosReais.filter((u) => u.perfil === perfil).length}
                cor={perfil === 'administrador' ? 'purple' : perfil === 'curador' ? 'orange' : perfil === 'professor' ? 'teal' : perfil === 'pesquisador' ? 'purple' : 'green'}
                onClick={() => setFiltroPerfil(filtroPerfil === perfil ? '' : perfil)}
                ativo={filtroPerfil === perfil}
              />
            ))}
            <DashboardCard
              label={t('cards.convitesPendentes')}
              valor={solicitacoes.length}
              cor="amber"
              // leva ate a lista de pedidos (so faz sentido quando ha algum)
              onClick={
                solicitacoes.length > 0
                  ? () => document.getElementById('solicitacoes-pendentes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  : undefined
              }
            />
          </div>
          <p className="mb-8 text-xs text-slate-500">{t('cards.dicaFiltro')}</p>

          {!carregandoSolicitacoes && solicitacoes.length > 0 && (
            <div id="solicitacoes-pendentes" className="mb-8 scroll-mt-4">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
                {t('solicitacoesPendentesTitulo', { total: solicitacoes.length })}
              </h2>
              {/* A3 (01/11/2026): a regra de aprovacao, visivel para o administrador */}
              <p className="mb-3 text-xs text-slate-500">{t('regraAprovacao')}</p>
              <div className="overflow-x-auto rounded-xl border border-base-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-base-surface text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">{t('tabela.nome')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.email')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.perfilSolicitado')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.instituicao')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.motivo')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.recebidaEm')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.acoes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-base">
                    {solicitacoes.map((solicitacao) => (
                      <tr key={solicitacao.id} className="text-slate-200">
                        <td className="px-4 py-3">{solicitacao.nome}</td>
                        <td className="px-4 py-3 text-slate-400">
                          {solicitacao.email}
                          <AvisoEmail email={solicitacao.email} />
                          {solicitacao.conta_existente_perfil && (
                            <span className="mt-1 block text-xs font-semibold text-amber-600 dark:text-amber-300" role="note">
                              {t('jaTemConta', { perfil: t(`perfis.${solicitacao.conta_existente_perfil}` as Parameters<typeof t>[0]) })}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {t(`perfis.${solicitacao.perfil_solicitado}` as Parameters<typeof t>[0])}
                        </td>
                        <td className="px-4 py-3 text-slate-400">{solicitacao.instituicao || '—'}</td>
                        <td className="px-4 py-3 max-w-xs truncate text-slate-400" title={solicitacao.motivo || ''}>
                          {solicitacao.motivo || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-400">{formatarData(solicitacao.criado_em, idioma)}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => abrirAprovacao(solicitacao)}
                              // M2: nao aprova pedido de quem ja tem conta (duplicaria ou trocaria o perfil)
                              disabled={processandoSolicitacaoId === solicitacao.id || !!solicitacao.conta_existente_perfil}
                              title={solicitacao.conta_existente_perfil ? t('jaTemContaDica') : undefined}
                              className="rounded-md border border-emerald-700 px-3 py-1 text-xs text-emerald-300 hover:bg-emerald-900/30 disabled:opacity-60"
                            >
                              {t('aprovar')}
                            </button>
                            <button
                              type="button"
                              onClick={() => abrirRejeicao(solicitacao)}
                              disabled={processandoSolicitacaoId === solicitacao.id}
                              className="rounded-md border border-red-700 px-3 py-1 text-xs text-red-300 hover:bg-red-900/30 disabled:opacity-60"
                            >
                              {t('rejeitar')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={t('buscarPlaceholder')}
              className="w-64 rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-sm text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
            />

            <select
              value={filtroPerfil}
              onChange={(e) => setFiltroPerfil(e.target.value)}
              className="rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-sm text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
            >
              <option value="">{t('todosPerfis')}</option>
              {(gestorInstituicao ? PERFIS_CONCEDIVEIS : PERFIS).map((perfil) => (
                <option key={perfil} value={perfil}>
                  {t(`perfis.${perfil}` as Parameters<typeof t>[0])}
                </option>
              ))}
            </select>

            <select
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value)}
              className="rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-sm text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
            >
              <option value="">{t('todosStatus')}</option>
              <option value="ativo">{t('statusAtivo')}</option>
              <option value="bloqueado">{t('statusBloqueado')}</option>
            </select>

            {!gestorInstituicao && instituicoes.length > 0 && (
              <select
                value={filtroInstituicao}
                onChange={(e) => setFiltroInstituicao(e.target.value)}
                aria-label={t('filtroInstituicao')}
                className="max-w-xs rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-sm text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              >
                <option value="">{t('todasInstituicoes')}</option>
                {instituicoes.map((i) => (
                  <option key={i.id} value={String(i.id)}>
                    {i.sigla ? `${i.sigla} - ${i.nome}` : i.nome}
                  </option>
                ))}
                <option value="sem">{t('semInstituicaoCadastrada')}</option>
              </select>
            )}

            {!gestorInstituicao && (
            <>
            <button
              type="button"
              onClick={alternarListaExcluidos}
              className="ml-auto rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
            >
              {mostrarExcluidos ? t('ocultarExcluidos') : t('verExcluidos')}
            </button>

            <button
              type="button"
              onClick={abrirCriacao}
              className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
            >
              {t('novoUsuario')}
            </button>
            </>
            )}
          </div>

          {mostrarExcluidos && (
            <div className="mb-6">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
                {t('usuariosExcluidosTitulo')}{usuariosExcluidos.length > 0 ? ` (${usuariosExcluidos.length})` : ''}
              </h2>

              {erroExcluidos && (
                <p className="mb-2 text-xs text-red-400" role="alert">
                  {erroExcluidos}
                </p>
              )}

              <div className="overflow-x-auto rounded-xl border border-base-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-base-surface text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">{t('tabela.nome')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.email')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.perfil')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.instituicao')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.excluidoEm')}</th>
                      <th className="px-4 py-3 font-medium">{t('tabela.excluidoPor')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-base">
                    {carregandoExcluidos ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                          {tComum('carregando')}
                        </td>
                      </tr>
                    ) : usuariosExcluidos.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                          {t('nenhumExcluido')}
                        </td>
                      </tr>
                    ) : (
                      usuariosExcluidos.map((usuario) => (
                        <tr key={usuario.id} className="text-slate-400">
                          <td className="px-4 py-3 text-slate-300">{usuario.nome}</td>
                          <td className="px-4 py-3">{usuario.email}<AvisoEmail email={usuario.email} /></td>
                          <td className="px-4 py-3">{t(`perfis.${usuario.perfil}` as Parameters<typeof t>[0])}</td>
                          <td className="px-4 py-3">{usuario.instituicao || '—'}</td>
                          <td className="px-4 py-3">{formatarData(usuario.excluido_em, idioma)}</td>
                          <td className="px-4 py-3">{usuario.excluido_por || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-base-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-base-surface text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">{t('tabela.nome')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.email')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.perfil')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.status')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.instituicao')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.cadastradoEm')}</th>
                  <th className="px-4 py-3 font-medium">{t('tabela.acoes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-base">
                {usuariosFiltrados.map((usuario) => {
                  const status = statusDoUsuario(usuario, t)
                  return (
                    <tr key={usuario.id} className="text-slate-200">
                      <td className="px-4 py-3">{usuario.nome}</td>
                      <td className="px-4 py-3 text-slate-400">{usuario.email}<AvisoEmail email={usuario.email} /></td>
                      <td className="px-4 py-3">{t(`perfis.${usuario.perfil}` as Parameters<typeof t>[0])}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.classe}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-400">{usuario.instituicao || '—'}</td>
                      <td className="px-4 py-3 text-slate-400">{formatarData(usuario.criado_em, idioma)}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2">
                          {!gestorInstituicao && (
                          <button
                            type="button"
                            onClick={() => abrirEdicao(usuario)}
                            className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-brand hover:text-brand-300"
                          >
                            {t('editar')}
                          </button>
                          )}
                          {usuario.id === meuId ? (
                            // M1: a propria linha nao tem Bloquear/Encerrar/Excluir
                            <span className="self-center text-xs text-slate-500">{t('voceMesmo')}</span>
                          ) : (
                          <>
                          <button
                            type="button"
                            onClick={() => alternarBloqueio(usuario)}
                            className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-red-500 hover:text-red-300"
                          >
                            {usuario.bloqueado ? t('ativar') : t('bloquear')}
                          </button>
                          <button
                            type="button"
                            onClick={() => encerrarAcessos(usuario)}
                            title={t('encerrarAcessosDica')}
                            className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-amber-500 hover:text-amber-300"
                          >
                            {t('encerrarAcessos')}
                          </button>
                          </>
                          )}
                          <button
                            type="button"
                            onClick={() => redefinirSegundoFator(usuario)}
                            className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-amber-500 hover:text-amber-300"
                          >
                            {tSF('redefinir')}
                          </button>
                          {usuario.id !== meuId && !gestorInstituicao && (
                          <button
                            type="button"
                            onClick={() => abrirExclusao(usuario)}
                            className="rounded-md border border-red-800/60 px-3 py-1 text-xs text-red-300 hover:bg-red-950/40"
                          >
                            {t('excluir')}
                          </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}

                {usuariosFiltrados.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      {t('nenhumEncontrado')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </main>
      </div>

      {edicao && (
        <Modal titulo={t('modalEditarTitulo')} onFechar={() => setEdicao(null)} fecharRotulo={t('fechar')}>
          <form method="post" onSubmit={salvarEdicao} className="space-y-4">
            <div>
              <label htmlFor={`${id}-editar-nome`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoNome')}</label>
              <input
                id={`${id}-editar-nome`}
                type="text"
                required
                value={edicao.nome}
                onChange={(e) => setEdicao({ ...edicao, nome: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label htmlFor={`${id}-editar-instituicao`} className="mb-1 block text-sm font-medium text-slate-300">{t('tabela.instituicao')}</label>
              <input
                id={`${id}-editar-instituicao`}
                type="text"
                value={edicao.instituicao}
                onChange={(e) => setEdicao({ ...edicao, instituicao: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>

            {erroEdicao && (
              <p className="text-sm text-red-400" role="alert">
                {erroEdicao}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEdicao(null)}
                className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
              >
                {t('cancelar')}
              </button>
              <button
                type="submit"
                disabled={salvandoEdicao}
                className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
              >
                {salvandoEdicao ? t('salvando') : t('salvar')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalCriacaoAberto && (
        <Modal titulo={t('modalNovoTitulo')} onFechar={() => setModalCriacaoAberto(false)} fecharRotulo={t('fechar')}>
          <form method="post" onSubmit={criarUsuario} className="space-y-4">
            <div>
              <label htmlFor={`${id}-novo-nome`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoNome')}</label>
              <input
                id={`${id}-novo-nome`}
                type="text"
                required
                value={formCriacao.nome}
                onChange={(e) => setFormCriacao({ ...formCriacao, nome: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label htmlFor={`${id}-novo-email`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoEmail')}</label>
              <input
                id={`${id}-novo-email`}
                type="email"
                required
                value={formCriacao.email}
                onChange={(e) => setFormCriacao({ ...formCriacao, email: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
              <AvisoEmail email={formCriacao.email} />
            </div>
            <div>
              <label htmlFor={`${id}-novo-senha`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoSenha')}</label>
              <input
                id={`${id}-novo-senha`}
                type="password"
                required
                value={formCriacao.senha}
                onChange={(e) => setFormCriacao({ ...formCriacao, senha: e.target.value })}
                placeholder={t('campoSenhaPlaceholder')}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label htmlFor={`${id}-novo-perfil`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoPerfil')}</label>
              <select
                id={`${id}-novo-perfil`}
                value={formCriacao.perfil}
                onChange={(e) => setFormCriacao({ ...formCriacao, perfil: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              >
                {PERFIS.map((perfil) => (
                  <option key={perfil} value={perfil}>
                    {t(`perfis.${perfil}` as Parameters<typeof t>[0])}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-novo-instituicao`} className="mb-1 block text-sm font-medium text-slate-300">
                {t('campoInstituicaoOpcional')}
              </label>
              <input
                id={`${id}-novo-instituicao`}
                type="text"
                value={formCriacao.instituicao}
                onChange={(e) => setFormCriacao({ ...formCriacao, instituicao: e.target.value })}
                className="w-full rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>

            {erroCriacao && (
              <p className="text-sm text-red-400" role="alert">
                {erroCriacao}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalCriacaoAberto(false)}
                className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
              >
                {t('cancelar')}
              </button>
              <button
                type="submit"
                disabled={criando}
                className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
              >
                {criando ? t('criando') : t('criarUsuario')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmacao && (
        <Modal titulo={t('confirmarTitulo')} onFechar={() => responderConfirmacao(false)} fecharRotulo={t('fechar')}>
          <p className="mb-4 text-sm text-slate-400">{confirmacao.texto}</p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              data-acao="cancelar"
              autoFocus
              onClick={() => responderConfirmacao(false)}
              className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
            >
              {t('cancelar')}
            </button>
            <button
              type="button"
              data-acao="confirmar"
              onClick={() => responderConfirmacao(true)}
              className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600"
            >
              {confirmacao.botao}
            </button>
          </div>
        </Modal>
      )}

      {redefinicao && (
        <Modal titulo={tSF('redefinirTitulo', { nome: redefinicao.usuario.nome })} onFechar={() => setRedefinicao(null)} fecharRotulo={t('fechar')}>
          <p className="mb-3 text-sm text-slate-400">{tSF('redefinirExplicacao')}</p>
          <fieldset className="mb-3 space-y-2">
            <legend className="mb-1 text-sm font-medium text-slate-200">{tSF('meiosLegenda')}</legend>
            {MEIOS_CONFERENCIA.map((meio) => (
              <label key={meio} className="flex items-center gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={redefinicao.meios.includes(meio)}
                  onChange={() => alternarMeio(meio)}
                />
                {tSF(`meio_${meio}` as Parameters<typeof tSF>[0])}
              </label>
            ))}
          </fieldset>
          <label className="mb-3 flex items-start gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              className="mt-1"
              checked={redefinicao.seguiu}
              onChange={(e) => setRedefinicao({ ...redefinicao, seguiu: e.target.checked, erro: '' })}
            />
            {tSF('procedimentoSeguido')}
          </label>

          {redefinicao.erro && (
            <p className="mb-3 text-sm text-red-400" role="alert">
              {redefinicao.erro}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRedefinicao(null)}
              className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
            >
              {t('cancelar')}
            </button>
            <button
              type="button"
              onClick={confirmarRedefinicao}
              disabled={redefinicao.enviando || redefinicao.meios.length < 2 || !redefinicao.seguiu}
              className="rounded-md bg-amber-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-600 disabled:opacity-60"
            >
              {t('simRedefinir')}
            </button>
          </div>
        </Modal>
      )}

      {exclusao && (
        <Modal titulo={t('modalExcluirTitulo')} onFechar={() => setExclusao(null)} fecharRotulo={t('fechar')}>
          <p className="mb-4 text-sm text-slate-400">
            {t('confirmarExclusao', { nome: exclusao.nome, email: exclusao.email })}
          </p>

          {erroExclusao && (
            <p className="mb-3 text-sm text-red-400" role="alert">
              {erroExclusao}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setExclusao(null)}
              className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
            >
              {t('cancelar')}
            </button>
            <button
              type="button"
              onClick={confirmarExclusao}
              disabled={excluindo}
              className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-60"
            >
              {excluindo ? t('excluindo') : t('excluirUsuario')}
            </button>
          </div>
        </Modal>
      )}

      {aprovacao && (
        <Modal titulo={t('modalAprovarTitulo')} onFechar={() => setAprovacao(null)} fecharRotulo={t('fechar')}>
          <p className="mb-4 text-sm text-slate-400">
            {t('aprovandoPedidoDe', {
              nome: aprovacao.solicitacao.nome,
              email: aprovacao.solicitacao.email,
              perfil: t(`perfis.${aprovacao.solicitacao.perfil_solicitado}` as Parameters<typeof t>[0]),
            })}
          </p>
          <form method="post" onSubmit={confirmarAprovacao} className="space-y-4">
            <div>
              <p id={`${id}-perfil-conceder`} className="mb-1 block text-sm font-medium text-slate-300">
                {t('perfilAConceder')} <span className="text-red-400">*</span>
              </p>
              <div role="group" aria-labelledby={`${id}-perfil-conceder`} className="grid grid-cols-2 gap-2">
                {PERFIS_CONCEDIVEIS.map((perfil) => (
                  <button
                    key={perfil}
                    type="button"
                    onClick={() => setAprovacao({ ...aprovacao, perfil })}
                    className={`rounded-md border px-3 py-2 text-sm transition-colors ${
                      aprovacao.perfil === perfil
                        ? 'border-brand bg-brand text-white'
                        : 'border-slate-700 text-slate-300 hover:border-brand/50'
                    }`}
                  >
                    {t(`perfis.${perfil}` as Parameters<typeof t>[0])}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {t('ajudaPerfilConcedido')}
              </p>
            </div>

            {erroAprovacao && (
              <p className="text-sm text-red-400" role="alert">
                {erroAprovacao}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAprovacao(null)}
                className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
              >
                {t('cancelar')}
              </button>
              <button
                type="submit"
                disabled={processandoSolicitacaoId === aprovacao.solicitacao.id}
                className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-600 disabled:opacity-60"
              >
                {processandoSolicitacaoId === aprovacao.solicitacao.id ? t('aprovando') : t('aprovarSolicitacao')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {rejeicao && (
        <Modal titulo={t('modalRejeitarTitulo')} onFechar={() => setRejeicao(null)} fecharRotulo={t('fechar')}>
          <p className="mb-4 text-sm text-slate-400">
            {t('rejeitandoPedidoDe', { nome: rejeicao.solicitacao.nome, email: rejeicao.solicitacao.email })}
          </p>
          <form method="post" onSubmit={confirmarRejeicao} className="space-y-4">
            <div>
              <label htmlFor={`${id}-motivo-rejeicao`} className="mb-1 block text-sm font-medium text-slate-300">{t('campoMotivoRejeicao')}</label>
              <textarea
                id={`${id}-motivo-rejeicao`}
                required
                rows={3}
                value={rejeicao.motivo}
                onChange={(e) => setRejeicao({ ...rejeicao, motivo: e.target.value })}
                className="w-full resize-none rounded-md border border-slate-700 bg-base-surface2 px-3 py-2 text-slate-100 outline-hidden focus:border-brand focus:ring-1 focus:ring-brand"
                placeholder={t('motivoRejeicaoPlaceholder')}
              />
            </div>

            {erroRejeicao && (
              <p className="text-sm text-red-400" role="alert">
                {erroRejeicao}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejeicao(null)}
                className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500"
              >
                {t('cancelar')}
              </button>
              <button
                type="submit"
                disabled={processandoSolicitacaoId === rejeicao.solicitacao.id}
                className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-60"
              >
                {processandoSolicitacaoId === rejeicao.solicitacao.id ? t('rejeitando') : t('rejeitarSolicitacao')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
