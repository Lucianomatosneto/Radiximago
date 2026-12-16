'use client'

import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useSessaoAtual } from '../lib/useVerificarSessao'
import { paginaInicial } from '../lib/navegacao'
import { type LucideIcon, Building2, Camera, ChartColumn, Cpu, ClipboardList, GraduationCap, Inbox, UsersRound, LayoutDashboard, Library, Lightbulb, LogOut, MessagesSquare, Plug, ScrollText, Settings, Share2, SlidersHorizontal, Star, Tags, Users, Zap, Search, ScanLine, ChevronLeft, ChevronRight } from 'lucide-react'

interface ItemMenu {
  chave: string
  href: string
  ativo: boolean
  /** Perfis que veem este item. Omitido = visivel pra qualquer perfil
   * autenticado (ex.: Início, Pesquisa avançada, Banco de imagens). */
  perfis?: string[]
  /** icone da secao (lucide-react) - aparece no menu recolhido, com o nome em dica */
  icone: LucideIcon
  /** grupo do menu (05/12/2026, visual "glass sidebar"): titulo pequeno acima dos itens */
  secao: SecaoMenu
}

type SecaoMenu = 'principal' | 'imagens' | 'ensino' | 'curadoria' | 'administracao'
const ORDEM_SECOES: SecaoMenu[] = ['principal', 'imagens', 'ensino', 'curadoria', 'administracao']

const PERFIS_ADMIN_APENAS = ['administrador']
const PERFIS_ADMIN_E_CURADOR = ['administrador', 'curador']
// Quem pode enviar imagens novas (POST /images/upload no backend) - alem de
// administrador/curador, agora tambem professor. Ver PERFIS_ENVIO_IMAGENS
// em auth.py (backend) para o raciocinio completo.
const PERFIS_ENVIO_IMAGENS = ['administrador', 'curador', 'professor']

// COLUNA DE NAVEGACAO (05/12/2026, Documento Mestre 11.1; moderniza. 15/12/2026):
// sem uma cor por item. Icone + nome em tons neutros; o item da tela atual
// ganha DESTAQUE na cor da marca (fundo suave + barrinha a esquerda + icone e
// texto realcados) - a cor segue o tema (azul no classico, violeta no novo).
// Igual para todos os perfis; o que muda por perfil sao so os itens (permissoes).

const ITENS_MENU: ItemMenu[] = [
  // Inicio (painel de indicadores) so para o administrador: para os demais
  // perfis o Inicio E o Banco de imagens (item repetido - 27/10/2026)
  { chave: 'inicio', href: '/dashboard', ativo: true, icone: LayoutDashboard, perfis: PERFIS_ADMIN_APENAS, secao: 'principal' },
  { chave: 'painelAdministrativo', href: '/painel-admin', ativo: true, icone: Settings, perfis: PERFIS_ADMIN_APENAS, secao: 'administracao' },
  // Instituicoes (30/11/2026): o administrador da instituicao tem a tela
  // "Minha instituicao" e usa Usuarios (so a instituicao dele); o
  // administrador do Radix tem a tela "Instituicoes"
  { chave: 'minhaInstituicao', href: '/minha-instituicao', ativo: true, icone: Building2, perfis: ['administrador_instituicao'], secao: 'administracao' },
  { chave: 'usuarios', href: '/usuarios', ativo: true, icone: Users, perfis: ['administrador', 'administrador_instituicao'], secao: 'administracao' },
  { chave: 'instituicoes', href: '/instituicoes', ativo: true, icone: Building2, perfis: PERFIS_ADMIN_APENAS, secao: 'administracao' },
  { chave: 'imagensRecebidas', href: '/imagens', ativo: true, icone: Inbox, perfis: PERFIS_ENVIO_IMAGENS, secao: 'curadoria' },
  { chave: 'curadoria', href: '/curadoria', ativo: true, icone: ClipboardList, perfis: ['administrador', 'curador', 'professor'], secao: 'curadoria' }, // professor: so as imagens dele, como sugestao (08/11/2026),
  { chave: 'segundaOpiniao', href: '/segunda-opiniao', ativo: true, icone: MessagesSquare, perfis: PERFIS_ADMIN_E_CURADOR, secao: 'curadoria' },
  // "Pesquisa avancada" saiu do menu: ja e acessada pelo Banco de imagens
  // (cartoes e botao) e por Minhas imagens
  { chave: 'bancoImagens', href: '/banco-imagens', ativo: true, icone: Library, secao: 'principal' },
  // etapa B (08/11/2026): arquivo ou camera do celular, para todos que enviam
  { chave: 'enviarImagem', href: '/enviar-imagem', ativo: true, icone: Camera, perfis: ['estudante', 'professor', 'curador', 'administrador'], secao: 'imagens' },
  // etapa C (08/11/2026): grupos de envio (cada um cuida dos seus); pesquisador tambem cria (17/11/2026)
  // 22/11/2026 (video): "Grupos" e "Meus grupos" viraram uma tela so, para todos os perfis
  { chave: 'grupos', href: '/grupos', ativo: true, icone: UsersRound, secao: 'ensino' },
  // Aulas (08/12/2026, item 7): pagina "Minhas aulas" para todos menos alunos
  // (os mesmos perfis que criam aulas/grupos). Os alunos recebem as aulas
  // dentro dos grupos, nao gerenciam aqui.
  { chave: 'aulas', href: '/aulas', ativo: true, icone: GraduationCap, perfis: ['professor', 'pesquisador', 'curador', 'administrador'], secao: 'ensino' },
  // 17/11/2026: grupos de que participo, convites recebidos e (estudante) procurar grupo
  { chave: 'minhasImagens', href: '/minhas-imagens', ativo: true, icone: Star, secao: 'imagens' },
  { chave: 'compartilhadasComigo', href: '/compartilhadas-comigo', ativo: true, icone: Share2, secao: 'imagens' },
  // etapa E (08/11/2026): pranchas recebidas - desde 29/11/2026 (ponto 18) sao a
  // aba "Pranchas" de Compartilhadas comigo (sem item proprio no menu)
  { chave: 'vocabulario', href: '/vocabulario', ativo: true, icone: Tags, perfis: PERFIS_ADMIN_E_CURADOR, secao: 'curadoria' },
  { chave: 'macros', href: '/macros', ativo: true, icone: Zap, perfis: PERFIS_ADMIN_E_CURADOR, secao: 'curadoria' },
  { chave: 'relatorios', href: '/relatorios', ativo: true, icone: ChartColumn, perfis: PERFIS_ADMIN_E_CURADOR, secao: 'curadoria' },
  { chave: 'auditoria', href: '/auditoria', ativo: true, icone: ScrollText, perfis: PERFIS_ADMIN_APENAS, secao: 'administracao' },
  { chave: 'integracoes', href: '/integracoes', ativo: true, icone: Plug, perfis: PERFIS_ADMIN_APENAS, secao: 'administracao' },
  // etapa D (08/11/2026): aparelhos de raio X da rede (so o administrador libera; suporte ve e testa)
  { chave: 'aparelhos', href: '/aparelhos', ativo: true, icone: Cpu, perfis: ['administrador', 'suporte'], secao: 'administracao' },
  { chave: 'configuracoes', href: '/configuracoes', ativo: true, icone: SlidersHorizontal, perfis: PERFIS_ADMIN_APENAS, secao: 'administracao' },
  // Sugestoes de melhoria (30/10/2026): todos enviam; o administrador ve a lista completa
  { chave: 'sugestoes', href: '/sugestoes', ativo: true, icone: Lightbulb, secao: 'ensino' },
]

// `recolhivel`: estado INICIAL do menu na PRIMEIRA pintura (uma faixa fina com
// o botao "☰"). 15/12/2026 (decisao do Luciano, reve a P7 de 13/12): no
// COMPUTADOR o menu abre por padrao logo apos a montagem (ver o useEffect de
// armazenamento, mais abaixo), para ficar mais visivel; no CELULAR segue
// recolhido. A escolha de quem recolher/abrir fica lembrada neste navegador e
// tem prioridade sobre o padrao.
export default function Sidebar({ recolhivel = true }: { recolhivel?: boolean } = {}) {
  const t = useTranslations('Sidebar')
  const [recolhido, setRecolhido] = useState(recolhivel)
  // celular e tablet estreito (<768px): o menu comeca recolhido em TODAS as
  // telas (o menu aberto ocupava mais da metade da largura do celular)
  const [telaEstreita, setTelaEstreita] = useState(false)
  useEffect(() => {
    const consulta = window.matchMedia('(max-width: 767px)')
    const aplicar = () => {
      setTelaEstreita(consulta.matches)
      if (consulta.matches) setRecolhido(true)
    }
    aplicar()
    consulta.addEventListener('change', aplicar)
    return () => consulta.removeEventListener('change', aplicar)
  }, [])
  const pathname = usePathname()
  const [perfil, setPerfil] = useState<string | null>(null)

  // sem sessao confirmada (inclusive sem conexao): so os itens de todos;
  // a internet volta e o menu confere de novo (Fase 3e)
  const sessaoAtual = useSessaoAtual()
  useEffect(() => setPerfil(sessaoAtual?.perfil ?? null), [sessaoAtual])

  // Quantas imagens chegaram em "Compartilhadas comigo" e ainda nao foram
  // vistas - mostrado como um numero ao lado do item do menu.
  const [novasCompartilhadas, setNovasCompartilhadas] = useState(0)
  // Grupos (17/11/2026): convites que a pessoa tem para responder (em "Meus
  // grupos") e pedidos esperando por ela nos grupos que criou (em "Grupos")
  const [pendGrupos, setPendGrupos] = useState({ convites: 0, pedidos: 0, imagensNovas: 0 })
  // So conta depois que o servidor confirma quem entrou E os termos estao
  // aceitos (decisao D11, 07/12/2026): antes disso o servidor recusaria os
  // dois pedidos e cada recusa viraria "Acesso negado" na Auditoria.
  const sessaoConfirmada = sessaoAtual !== null
  useEffect(() => {
    if (!sessaoConfirmada) return
    let cancelado = false
    function contar() {
      // 01/11/2026 (A2): com a aba escondida nao consulta (a tela chamava o
      // servidor a cada minuto mesmo sem ninguem olhando)
      if (document.visibilityState === 'hidden') return
      // imagens do banco compartilhadas comigo e ainda nao vistas
      const ler = (caminho: string) =>
        fetch(`${process.env.NEXT_PUBLIC_API_URL}${caminho}`, { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .then((dados) => (dados?.quantidade as number) ?? 0)
          .catch(() => 0)
      void ler('/shares/recebidas/novas').then((a) => {
        if (!cancelado) setNovasCompartilhadas(a)
      })
      void fetch(`${process.env.NEXT_PUBLIC_API_URL}/grupos/pendencias`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((dados) => {
          if (!cancelado) {
            setPendGrupos({
              convites: Number(dados?.convites) || 0,
              pedidos: Number(dados?.pedidos) || 0,
              imagensNovas: Number(dados?.imagens_novas) || 0,
            })
          }
        })
        .catch(() => undefined)
    }
    contar()
    const id = setInterval(contar, 120000)
    window.addEventListener('radix-compartilhadas-vistas', contar)
    window.addEventListener('radix-grupos-mudou', contar)
    document.addEventListener('visibilitychange', contar)
    return () => {
      cancelado = true
      clearInterval(id)
      window.removeEventListener('radix-compartilhadas-vistas', contar)
      window.removeEventListener('radix-grupos-mudou', contar)
      document.removeEventListener('visibilitychange', contar)
    }
  }, [sessaoConfirmada])

  // A Curadoria abre a primeira imagem em tela cheia automaticamente, sem
  // exigir clique extra do usuario - mas requestFullscreen() so e aceito
  // pelo navegador DENTRO (ou bem perto) de uma interacao real do
  // usuario. Tentar pedir tela cheia DEPOIS que os dados da Curadoria
  // terminam de carregar (fetches assincronos: criar ficha, buscar
  // viewer-url, buscar ficha completa) quase sempre estoura essa janela
  // - e exatamente por isso que a abordagem antiga (useEffect + listener
  // de fallback em pointerdown/keydown, tentando reagir DEPOIS que os
  // dados chegam) nunca foi confiavel.
  //
  // A correcao: pedir tela cheia AQUI, no PROPRIO clique no item
  // "Curadoria" do menu - o momento mais cedo e mais confiavel possivel
  // pra uma interacao do usuario, antes mesmo da navegacao/carregamento
  // comecar. O alvo e document.documentElement (o <html> inteiro, nao um
  // elemento especifico da pagina de Curadoria) de proposito: como essa
  // navegacao e client-side (Next.js App Router), document.documentElement
  // e o MESMO objeto DOM antes e depois da troca de rota (o root layout -
  // <html>/<body> - nunca e desmontado numa navegacao interna, so o
  // conteudo da pagina dentro dele troca) - entao a tela cheia pedida
  // aqui sobrevive a transicao pra /curadoria sem interrupcao. Pedir
  // fullscreen num elemento ESPECIFICO da Curadoria (como se fazia antes,
  // com visualizadorRef) e inviavel a partir daqui: esse elemento so
  // existe depois que o React da pagina de destino renderiza, o que so
  // acontece DEPOIS da navegacao - ja tarde demais pra ativacao do clique
  // valer.
  //
  // A Curadoria (curadoria/page.tsx) fica responsavel por: 1) esconder
  // Topbar/cabecalho quando detectar tela cheia (a Fullscreen API nao
  // esconde nada sozinha quando o alvo e a pagina inteira, diferente de
  // quando o alvo e um elemento especifico); 2) sair da tela cheia
  // quando o curador navega pra outra tela (senao "vazaria" pra
  // qualquer pagina seguinte, ja que document.documentElement persiste).
  function aoClicarCuradoria() {
    document.documentElement.requestFullscreen().catch(() => {
      // Navegador pode negar (varia por navegador/SO, mais comum do que
      // o ideal na pratica) - a Curadoria continua funcionando
      // normalmente, so sem a tela cheia automatica; ha 2 redes de
      // seguranca dentro dela (ver curadoria/page.tsx): uma tentativa
      // silenciosa no primeiro clique/tecla do curador la dentro, e o
      // botao manual "Tela cheia" (sempre visivel, garantia final).
    })
  }

  async function handleSair() {
    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })
    } catch {
      // segue pro login mesmo se a chamada falhar - nao trava a UI
    }
    // recarrega a pagina inteira: descarta da memoria do navegador o que foi
    // carregado com o login (OWASP ASVS 14.3.1)
    window.location.replace('/login')
  }

  // Antes do perfil carregar (1o render, GET /auth/me ainda em voo), nao
  // mostra os itens restritos - evita um "flash" deles pra quem nao tem
  // acesso.
  const itensVisiveis = ITENS_MENU.filter((item) => !item.perfis || (perfil !== null && item.perfis.includes(perfil)))

  // numero ao lado do item (0 = sem numero) e o texto para o leitor de tela
  function contador(chave: string): { n: number; rotulo: string } {
    if (chave === 'compartilhadasComigo') return { n: novasCompartilhadas, rotulo: t('novasCompartilhadas', { quantidade: novasCompartilhadas }) }
    // "Grupos" (tela unica desde 22/11/2026): pedidos nos grupos que criei +
    // convites para responder + imagens novas nos grupos de que participo
    if (chave === 'grupos') {
      const n = pendGrupos.pedidos + pendGrupos.convites + pendGrupos.imagensNovas
      const partes = [
        pendGrupos.pedidos > 0 ? t('pendentesGrupos', { quantidade: pendGrupos.pedidos }) : '',
        pendGrupos.convites > 0 ? t('convitesNovos', { quantidade: pendGrupos.convites }) : '',
        pendGrupos.imagensNovas > 0 ? t('imagensNovas', { quantidade: pendGrupos.imagensNovas }) : '',
      ].filter(Boolean)
      return { n, rotulo: partes.join(t('e')) }
    }
    return { n: 0, rotulo: '' }
  }

  // ---------------------------------------------------------------- visual
  // MENU EM VIDRO (05/12/2026, pedido do Luciano, modelo "glass sidebar"):
  // painel flutuante de vidro fosco, itens agrupados em secoes com titulo
  // pequeno, busca de telas (Ctrl+K), item atual em capsula, contadores e,
  // recolhido, um trilho de icones com o nome numa etiqueta ao passar o
  // mouse. A escolha recolhido/aberto fica lembrada neste navegador.
  const [busca, setBusca] = useState('')
  const campoBusca = useRef<HTMLInputElement>(null)
  useEffect(() => {
    try {
      // 15/12/2026 (decisao do Luciano, reve a P7): no computador o menu ABRE
      // por padrao, para ficar mais visivel. Quem recolher tem a escolha
      // lembrada neste navegador (tem prioridade). No celular (tela estreita)
      // segue recolhido, senao ocupa mais da metade da tela.
      if (window.matchMedia('(max-width: 767px)').matches) return
      const salvo = window.localStorage.getItem(CHAVE_RECOLHIDO)
      setRecolhido(salvo === '1')
    } catch {
      // navegador sem armazenamento: segue o padrao da tela
    }
  }, [])
  function alternar() {
    setRecolhido((v) => {
      try { window.localStorage.setItem(CHAVE_RECOLHIDO, v ? '0' : '1') } catch { /* sem armazenamento */ }
      return !v
    })
  }
  // Ctrl+K (ou Cmd+K): procurar uma tela do menu
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        setRecolhido(false)
        window.setTimeout(() => campoBusca.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])

  const termo = busca.trim().toLocaleLowerCase()
  const itensFiltrados = itensVisiveis.filter((item) => item.ativo && (!termo || t(`itens.${item.chave}`).toLocaleLowerCase().includes(termo)))
  const secoes = ORDEM_SECOES.map((secao) => ({ secao, itens: itensFiltrados.filter((i) => i.secao === secao) })).filter((g) => g.itens.length > 0)

  const botaoRecolher = (
    <button
      type="button"
      onClick={alternar}
      aria-expanded={!recolhido}
      title={recolhido ? t('abrirMenu') : t('recolherMenu')}
      aria-label={recolhido ? t('abrirMenu') : t('recolherMenu')}
      className="absolute -right-3 top-1/2 -translate-y-1/2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-lg transition hover:scale-105 dark:border-white/25 dark:bg-white/90"
    >
      {recolhido ? <ChevronRight aria-hidden="true" className="h-4 w-4 text-slate-900" /> : <ChevronLeft aria-hidden="true" className="h-4 w-4 text-slate-900" />}
    </button>
  )

  const marca = (
    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-brand-300 to-brand text-white shadow-[0_0_18px_-2px_rgb(var(--rgb-brand)/0.55)]">
      <ScanLine className="h-5 w-5" />
    </span>
  )

  // MENU RECOLHIDO: trilho de icones em capsula, com separadores entre as
  // secoes e o nome numa etiqueta ao passar o mouse (ou com o teclado)
  if (recolhido) {
    return (
      <div className="sticky top-0 z-40 h-screen shrink-0 self-start p-3 print:hidden">
        <aside className="vidro-forte relative flex h-full w-16 flex-col items-center justify-between rounded-[2rem] border py-4" aria-label={t('navegacao')}>
          {botaoRecolher}
          <div className="flex min-h-0 flex-col items-center gap-2 overflow-y-auto overflow-x-visible">
            <Link href={paginaInicial(perfil)} aria-label={t('irInicio')} className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
              {marca}
            </Link>
            <button type="button" onClick={() => { setRecolhido(false); window.setTimeout(() => campoBusca.current?.focus(), 0) }}
              aria-label={t('buscar')} className="group relative mt-1 flex h-10 w-10 items-center justify-center rounded-full text-ink-3 hover:bg-slate-900/[0.06] hover:text-ink dark:hover:bg-white/10">
              <Search aria-hidden="true" className="h-[18px] w-[18px]" />
              <Etiqueta texto={t('buscar')} />
            </button>
            <nav className="flex flex-col items-center gap-1">
              {secoes.map(({ secao, itens }, n) => (
                <div key={secao} className="flex flex-col items-center gap-1">
                  {n > 0 && <span aria-hidden="true" className="my-1 h-px w-6 bg-slate-900/10 dark:bg-white/15" />}
                  {itens.map((item) => {
                    const Icone = item.icone
                    const estaAtivo = pathname === item.href || pathname?.startsWith(`${item.href}/`)
                    const rotulo = t(`itens.${item.chave}`)
                    const c = contador(item.chave)
                    return (
                      <Link
                        key={item.chave}
                        href={item.href}
                        aria-label={rotulo}
                        aria-current={estaAtivo ? 'page' : undefined}
                        onClick={item.chave === 'curadoria' ? aoClicarCuradoria : undefined}
                        className={`group relative flex h-10 w-10 items-center justify-center rounded-full transition ${estaAtivo ? 'bg-brand/15 text-ink ring-1 ring-brand/40 dark:bg-brand/25' : 'text-ink-3 hover:bg-slate-900/[0.06] hover:text-ink dark:hover:bg-white/10'}`}
                      >
                        <Icone aria-hidden="true" className={`h-[18px] w-[18px] ${estaAtivo ? 'text-brand-300' : ''}`} />
                        {c.n > 0 && <span aria-hidden="true" className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-white dark:ring-slate-900" />}
                        <Etiqueta texto={rotulo} numero={c.n} />
                      </Link>
                    )
                  })}
                </div>
              ))}
            </nav>
          </div>
          <button type="button" onClick={handleSair} aria-label={t('sair')} className="group relative flex h-10 w-10 items-center justify-center rounded-full text-status-danger hover:bg-red-500/15">
            <LogOut aria-hidden="true" className="h-[18px] w-[18px]" />
            <Etiqueta texto={t('sair')} />
          </button>
        </aside>
      </div>
    )
  }

  return (
    <div className={`z-40 h-screen shrink-0 self-start p-3 print:hidden ${telaEstreita ? 'fixed left-0 top-0' : 'sticky top-0'}`}>
      <aside className={`vidro-forte relative flex h-full w-64 flex-col rounded-[1.75rem] border ${telaEstreita ? 'shadow-2xl' : ''}`} aria-label={t('navegacao')}>
        {botaoRecolher}
        <div className="flex items-center gap-3 px-5 pb-3 pt-5">
          {/* a marca leva a pagina inicial do perfil (antes era o logo da barra do topo) */}
          <Link href={paginaInicial(perfil)} aria-label={t('irInicio')} className="flex min-w-0 items-center gap-3 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
            {marca}
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-ink">Rádix Imago</span>
              <span className="block truncate text-[11px] text-ink-3">{t('subtitulo')}</span>
            </span>
          </Link>
        </div>
        <div className="px-4 pb-2">
          <label className="flex items-center gap-2 rounded-full border border-slate-300/70 bg-white/60 px-3 py-2 text-sm text-ink-3 focus-within:border-brand dark:border-white/15 dark:bg-white/[0.06] dark:focus-within:border-white/35">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="sr-only">{t('buscar')}</span>
            <input
              ref={campoBusca}
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setBusca('') }}
              placeholder={t('buscar')}
              className="min-w-0 flex-1 bg-transparent text-ink placeholder:text-ink-3 focus:outline-none"
            />
            <kbd aria-hidden="true" className="rounded-md border border-slate-300/70 px-1.5 dark:border-white/15 py-0.5 font-mono text-[10px] text-ink-3">Ctrl K</kbd>
          </label>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          {secoes.length === 0 && <p className="px-3 py-2 text-xs text-ink-3">{t('nadaEncontrado')}</p>}
          {secoes.map(({ secao, itens }) => (
            <div key={secao} className="mt-2">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{t(`secoes.${secao}`)}</p>
              <div className="flex flex-col gap-0.5">
                {itens.map((item) => {
                  // Destaque do item ativo: rota atual === href do item, ou uma
                  // sub-rota dele. Apenas leitura de rota - visual.
                  const estaAtivo = pathname === item.href || pathname?.startsWith(`${item.href}/`)
                  const c = contador(item.chave)
                  return (
                    <Link
                      key={item.chave}
                      href={item.href}
                      aria-current={estaAtivo ? 'page' : undefined}
                      onClick={item.chave === 'curadoria' ? aoClicarCuradoria : undefined}
                      // A1 (22/11/2026): a AREA do clique fica parada
                      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        estaAtivo
                          ? 'bg-brand/10 text-ink ring-1 ring-brand/30 dark:bg-brand/20 dark:ring-brand/40'
                          : 'text-ink-2 hover:bg-slate-900/[0.05] hover:text-ink dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      {estaAtivo && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r bg-brand-300" />}
                      <item.icone aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 ${estaAtivo ? 'text-brand-300' : 'text-ink-3 group-hover:text-ink-2'}`} />
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                        <span className="truncate">{t(`itens.${item.chave}`)}</span>
                        {c.n > 0 && (
                          <span className="rounded-full bg-brand px-1.5 text-[11px] font-bold leading-5 text-white" aria-label={c.rotulo}>
                            {c.n}
                          </span>
                        )}
                      </span>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-900/10 px-3 py-3 dark:border-white/10">
          <button
            type="button"
            onClick={handleSair}
            className="flex w-full items-center gap-3 rounded-full px-3 py-2 text-left text-sm font-medium text-status-danger transition-colors hover:bg-red-500/10"
          >
            <LogOut aria-hidden="true" className="h-4 w-4" />
            {t('sair')}
          </button>
        </div>
      </aside>
    </div>
  )
}

const CHAVE_RECOLHIDO = 'radix-menu-recolhido'

/** etiqueta (pilula) ao lado do icone do menu recolhido: o nome e o contador.
 *  Fica "fixa" na tela (fora do menu), porque a lista de icones rola e
 *  cortaria uma etiqueta presa dentro dela. So visual: o leitor de tela ja
 *  ouve o nome pelo aria-label do icone. */
function Etiqueta({ texto, numero = 0 }: { texto: string; numero?: number }) {
  const ancora = useRef<HTMLSpanElement>(null)
  const [posicao, setPosicao] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const alvo = ancora.current?.parentElement
    if (!alvo) return
    const mostrar = () => {
      const r = alvo.getBoundingClientRect()
      setPosicao({ x: r.right + 12, y: r.top + r.height / 2 })
    }
    const esconder = () => setPosicao(null)
    alvo.addEventListener('mouseenter', mostrar)
    alvo.addEventListener('focus', mostrar)
    alvo.addEventListener('mouseleave', esconder)
    alvo.addEventListener('blur', esconder)
    return () => {
      alvo.removeEventListener('mouseenter', mostrar)
      alvo.removeEventListener('focus', mostrar)
      alvo.removeEventListener('mouseleave', esconder)
      alvo.removeEventListener('blur', esconder)
    }
  }, [])
  return (
    <span ref={ancora} aria-hidden="true">
      {posicao && createPortal(
        <span
          aria-hidden="true"
          style={{ left: posicao.x, top: posicao.y }}
          className="pointer-events-none fixed z-[60] flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-900 shadow-lg dark:border-white/25 dark:bg-white/90"
        >
          {texto}
          {numero > 0 && <span className="rounded-full bg-slate-900/10 px-1.5 font-mono text-[10px]">{numero}</span>}
        </span>,
        document.body,
      )}
    </span>
  )
}
