'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useSessaoAtual } from '../lib/useVerificarSessao'
import { type LucideIcon, Building2, Camera, ChartColumn, Cpu, ClipboardList, Inbox, UsersRound, LayoutDashboard, Library, Lightbulb, LogOut, MessagesSquare, Plug, ScrollText, Settings, Share2, SlidersHorizontal, Star, Tags, Users, Zap } from 'lucide-react'

interface ItemMenu {
  chave: string
  href: string
  ativo: boolean
  /** Perfis que veem este item. Omitido = visivel pra qualquer perfil
   * autenticado (ex.: Início, Pesquisa avançada, Banco de imagens). */
  perfis?: string[]
  /** icone da secao (lucide-react) - aparece no menu recolhido, com o nome em dica */
  icone: LucideIcon
}

const PERFIS_ADMIN_APENAS = ['administrador']
const PERFIS_ADMIN_E_CURADOR = ['administrador', 'curador']
// Quem pode enviar imagens novas (POST /images/upload no backend) - alem de
// administrador/curador, agora tambem professor. Ver PERFIS_ENVIO_IMAGENS
// em auth.py (backend) para o raciocinio completo.
const PERFIS_ENVIO_IMAGENS = ['administrador', 'curador', 'professor']

// COLUNA DE NAVEGACAO (05/12/2026, Documento Mestre 11.1, decisao do Luciano:
// "pode mudar de cor, minimalista"): sem uma cor por item. Icone + nome em
// tons neutros; o item da tela atual ganha fundo suave e uma barrinha
// verde-agua a esquerda (o mesmo detalhe da Estacao). Igual para todos os
// perfis; o que muda por perfil sao so os itens (permissoes).

const ITENS_MENU: ItemMenu[] = [
  // Inicio (painel de indicadores) so para o administrador: para os demais
  // perfis o Inicio E o Banco de imagens (item repetido - 27/10/2026)
  { chave: 'inicio', href: '/dashboard', ativo: true, icone: LayoutDashboard, perfis: PERFIS_ADMIN_APENAS },
  { chave: 'painelAdministrativo', href: '/painel-admin', ativo: true, icone: Settings, perfis: PERFIS_ADMIN_APENAS },
  // Instituicoes (30/11/2026): o administrador da instituicao tem a tela
  // "Minha instituicao" e usa Usuarios (so a instituicao dele); o
  // administrador do Radix tem a tela "Instituicoes"
  { chave: 'minhaInstituicao', href: '/minha-instituicao', ativo: true, icone: Building2, perfis: ['administrador_instituicao'] },
  { chave: 'usuarios', href: '/usuarios', ativo: true, icone: Users, perfis: ['administrador', 'administrador_instituicao'] },
  { chave: 'instituicoes', href: '/instituicoes', ativo: true, icone: Building2, perfis: PERFIS_ADMIN_APENAS },
  { chave: 'imagensRecebidas', href: '/imagens', ativo: true, icone: Inbox, perfis: PERFIS_ENVIO_IMAGENS },
  { chave: 'curadoria', href: '/curadoria', ativo: true, icone: ClipboardList, perfis: ['administrador', 'curador', 'professor'] }, // professor: so as imagens dele, como sugestao (08/11/2026),
  { chave: 'segundaOpiniao', href: '/segunda-opiniao', ativo: true, icone: MessagesSquare, perfis: PERFIS_ADMIN_E_CURADOR },
  // "Pesquisa avancada" saiu do menu: ja e acessada pelo Banco de imagens
  // (cartoes e botao) e por Minhas imagens
  { chave: 'bancoImagens', href: '/banco-imagens', ativo: true, icone: Library },
  // etapa B (08/11/2026): arquivo ou camera do celular, para todos que enviam
  { chave: 'enviarImagem', href: '/enviar-imagem', ativo: true, icone: Camera, perfis: ['estudante', 'professor', 'curador', 'administrador'] },
  // etapa C (08/11/2026): grupos de envio (cada um cuida dos seus); pesquisador tambem cria (17/11/2026)
  // 22/11/2026 (video): "Grupos" e "Meus grupos" viraram uma tela so, para todos os perfis
  { chave: 'grupos', href: '/grupos', ativo: true, icone: UsersRound },
  // 17/11/2026: grupos de que participo, convites recebidos e (estudante) procurar grupo
  { chave: 'minhasImagens', href: '/minhas-imagens', ativo: true, icone: Star },
  { chave: 'compartilhadasComigo', href: '/compartilhadas-comigo', ativo: true, icone: Share2 },
  // etapa E (08/11/2026): pranchas recebidas - desde 29/11/2026 (ponto 18) sao a
  // aba "Pranchas" de Compartilhadas comigo (sem item proprio no menu)
  { chave: 'vocabulario', href: '/vocabulario', ativo: true, icone: Tags, perfis: PERFIS_ADMIN_E_CURADOR },
  { chave: 'macros', href: '/macros', ativo: true, icone: Zap, perfis: PERFIS_ADMIN_E_CURADOR },
  { chave: 'relatorios', href: '/relatorios', ativo: true, icone: ChartColumn, perfis: PERFIS_ADMIN_E_CURADOR },
  { chave: 'auditoria', href: '/auditoria', ativo: true, icone: ScrollText, perfis: PERFIS_ADMIN_APENAS },
  { chave: 'integracoes', href: '/integracoes', ativo: true, icone: Plug, perfis: PERFIS_ADMIN_APENAS },
  // etapa D (08/11/2026): aparelhos de raio X da rede (so o administrador libera; suporte ve e testa)
  { chave: 'aparelhos', href: '/aparelhos', ativo: true, icone: Cpu, perfis: ['administrador', 'suporte'] },
  { chave: 'configuracoes', href: '/configuracoes', ativo: true, icone: SlidersHorizontal, perfis: PERFIS_ADMIN_APENAS },
  // Sugestoes de melhoria (30/10/2026): todos enviam; o administrador ve a lista completa
  { chave: 'sugestoes', href: '/sugestoes', ativo: true, icone: Lightbulb },
]

// `recolhivel`: a tela pede o menu RECOLHIDO (uma faixa fina com o botao
// "☰"), para sobrar espaco para o conteudo (ex.: grade de imagens da
// Pesquisa). O botao abre o menu inteiro e outro clique recolhe de novo.
export default function Sidebar({ recolhivel = false }: { recolhivel?: boolean } = {}) {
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
  const podeRecolher = recolhivel || telaEstreita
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
  useEffect(() => {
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
  }, [])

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

  const botaoRecolher = podeRecolher && (
    <button
      type="button"
      onClick={() => setRecolhido((v) => !v)}
      aria-expanded={!recolhido}
      title={recolhido ? t('abrirMenu') : t('recolherMenu')}
      aria-label={recolhido ? t('abrirMenu') : t('recolherMenu')}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-base-border text-slate-300 transition hover:border-brand hover:text-brand-300"
    >
      {recolhido ? (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
      )}
    </button>
  )

  // MENU RECOLHIDO (01/11/2026): os icones das secoes, com o nome numa dica
  // ao passar o mouse ou focar pelo teclado (e no aria-label)
  if (podeRecolher && recolhido) {
    return (
      <aside className="relative z-40 flex h-screen w-14 shrink-0 flex-col items-center justify-between border-r border-base-border bg-base vidro-forte py-4 print:hidden" aria-label={t('navegacao')}>
        <div className="flex flex-col items-center gap-3">
          {botaoRecolher}
          <nav className="flex flex-col items-center gap-1">
            {itensVisiveis.filter((item) => item.ativo).map((item) => {
              const Icone = item.icone
              const estaAtivo = pathname === item.href || pathname?.startsWith(`${item.href}/`)
              const rotulo = t(`itens.${item.chave}`)
              return (
                <Link
                  key={item.chave}
                  href={item.href}
                  aria-label={rotulo}
                  aria-current={estaAtivo ? 'page' : undefined}
                  onClick={item.chave === 'curadoria' ? aoClicarCuradoria : undefined}
                  className={`group relative flex h-10 w-10 items-center justify-center rounded-lg transition ${estaAtivo ? 'bg-brand/15 text-brand ring-1 ring-brand' : 'text-slate-400 hover:bg-base-surface2 hover:text-ink'}`}
                >
                  <Icone aria-hidden="true" className="h-5 w-5" />
                  {contador(item.chave).n > 0 && (
                    <span aria-hidden="true" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-400" />
                  )}
                  <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-base-border bg-base-surface px-2 py-1 text-xs font-medium text-ink shadow-lg group-hover:block group-focus-visible:block">
                    {rotulo}
                  </span>
                </Link>
              )
            })}
          </nav>
        </div>
        <button type="button" onClick={handleSair} aria-label={t('sair')} className="group relative flex h-10 w-10 items-center justify-center rounded-lg text-status-danger hover:bg-red-950/30">
          <LogOut aria-hidden="true" className="h-5 w-5" />
          <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-base-border bg-base-surface px-2 py-1 text-xs font-medium text-ink shadow-lg group-hover:block group-focus-visible:block">
            {t('sair')}
          </span>
        </button>
      </aside>
    )
  }

  return (
    <aside className={`flex h-screen w-60 shrink-0 flex-col justify-between border-r border-base-border bg-base vidro-forte lg:w-64 ${telaEstreita ? 'fixed left-0 top-0 z-40 shadow-2xl' : ''}`} aria-label={t('navegacao')}>
      <div>
        <div className="flex items-center justify-between border-b border-base-border px-6 py-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{t('navegacao')}</p>
          {botaoRecolher}
        </div>

        <nav className="mt-3 flex flex-col gap-0.5 px-3">
          {itensVisiveis.map((item) => {
            if (!item.ativo) {
              return (
                <span
                  key={item.chave}
                  className="cursor-not-allowed rounded-lg px-3 py-2 text-sm text-slate-500 opacity-50"
                >
                  {t(`itens.${item.chave}`)}
                </span>
              )
            }

            // Destaque do item ativo: rota atual === href do item, ou uma
            // sub-rota dele (ex.: /visualizar/123 mantem "Banco de imagens"
            // aceso quando aplicavel). Apenas leitura de rota - visual.
            const estaAtivo = pathname === item.href || pathname?.startsWith(`${item.href}/`)

            return (
              <Link
                key={item.chave}
                href={item.href}
                aria-current={estaAtivo ? 'page' : undefined}
                onClick={item.chave === 'curadoria' ? aoClicarCuradoria : undefined}
                // A1 (22/11/2026): a AREA do clique fica parada; so o texto
                // sobe ao passar o mouse. Antes o item inteiro subia e o
                // clique perto da borda de baixo soltava fora dele (a tela
                // nao abria no primeiro clique).
                className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  estaAtivo ? 'bg-brand/10 text-ink' : 'text-ink-2 hover:bg-base-surface2 hover:text-ink'
                }`}
              >
                {estaAtivo && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-teal-400" />}
                <item.icone aria-hidden="true" className={`h-4 w-4 shrink-0 ${estaAtivo ? 'text-teal-500 dark:text-teal-300' : 'text-ink-3 group-hover:text-ink-2'}`} />
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="truncate">{t(`itens.${item.chave}`)}</span>
                  {contador(item.chave).n > 0 && (
                    <span
                      className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold leading-5 text-black"
                      aria-label={contador(item.chave).rotulo}
                    >
                      {contador(item.chave).n}
                    </span>
                  )}
                </span>
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="border-t border-base-border px-3 py-4">
        <button
          type="button"
          onClick={handleSair}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-status-danger transition-colors hover:bg-red-500/10"
        >
          <LogOut aria-hidden="true" className="h-4 w-4" />
          {t('sair')}
        </button>
      </div>
    </aside>
  )
}
