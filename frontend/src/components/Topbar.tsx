'use client'

import { useEffect, useId, useRef, useState, FormEvent } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { BookOpen, ChevronDown, CircleHelp, GraduationCap, Microscope, Settings, ShieldCheck, UserRound, Wrench, type LucideIcon } from 'lucide-react'
import TrilhaNavegacao from './TrilhaNavegacao'
import { ROTAS_LARGURA_LIMITADA, casaRota, telaDaRota } from '../lib/navegacao'
import ThemeToggle from './ThemeToggle'
import VisualToggle from './VisualToggle'
import { useSessaoComEstado } from '../lib/useVerificarSessao'
import CentralAjuda from './ajuda/CentralAjuda'

// Icones do perfil (lucide-react, 01/11/2026 - antes eram emojis): um
// conjunto unico de icones, decorativos (aria-hidden; o perfil vai escrito)
const ICONE_PERFIL: Record<string, LucideIcon> = {
  administrador: Settings,
  curador: ShieldCheck,
  professor: BookOpen,
  estudante: GraduationCap,
  pesquisador: Microscope,
  suporte: Wrench,
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (!partes.length) return '?'
  return ((partes[0][0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase()
}

function IconePerfil({ perfil, className = 'h-4 w-4' }: { perfil: string; className?: string }) {
  const Icone = ICONE_PERFIL[perfil] ?? UserRound
  return <Icone aria-hidden="true" className={className} />
}

const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp']
const TAMANHO_MAXIMO_BYTES = 5 * 1024 * 1024

function urlCompleta(caminho: string): string {
  return `${process.env.NEXT_PUBLIC_API_URL}${caminho}`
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

export default function Topbar({
  acao,
  fixa = false,
}: {
  /** botao extra ao lado do logo (ex.: "Busca avançada" no Banco de imagens) */
  acao?: React.ReactNode
  /** a barra fica presa no topo ao rolar a tela */
  fixa?: boolean
} = {}) {
  const t = useTranslations('Topbar')
  const tNav = useTranslations('Navegacao')
  const router = useRouter()
  const rota = usePathname() || '/'

  // largura de leitura (~1200px) nas telas de texto/lista - ver globals.css
  useEffect(() => {
    const html = document.documentElement
    if (casaRota(rota, ROTAS_LARGURA_LIMITADA)) html.dataset.largura = 'limitada'
    else delete html.dataset.largura
  }, [rota])
  const [nome, setNome] = useState('')
  const [perfil, setPerfil] = useState('')
  const [fotoPerfilUrl, setFotoPerfilUrl] = useState('')
  const [menuAberto, setMenuAberto] = useState(false)
  const [ajudaAberta, setAjudaAberta] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const idTituloPerfil = useId()

  const [modalPerfilAberto, setModalPerfilAberto] = useState(false)
  const [arquivoSelecionado, setArquivoSelecionado] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erroFoto, setErroFoto] = useState('')

  // so mostra quem entrou depois que o servidor confirma; sem conexao fica
  // "Visitante" e confere de novo quando a internet volta (Fase 3e)
  const { sessao: sessaoAtual, estado: estadoSessao } = useSessaoComEstado()
  useEffect(() => {
    if (!sessaoAtual) return
    setNome(sessaoAtual.nome)
    setPerfil(sessaoAtual.perfil)
    setFotoPerfilUrl(sessaoAtual.foto_perfil_url ?? '')
  }, [sessaoAtual])

  // Esc fecha o menu do usuario (teclado)
  useEffect(() => {
    if (!menuAberto) return
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuAberto(false)
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [menuAberto])

  useEffect(() => {
    function aoClicarFora(evento: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(evento.target as Node)) {
        setMenuAberto(false)
      }
    }
    document.addEventListener('mousedown', aoClicarFora)
    return () => document.removeEventListener('mousedown', aoClicarFora)
  }, [])

  async function handleSair() {
    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })
    } catch {
      // mesmo se a chamada falhar (rede fora, etc.), ainda manda pro login -
      // o cookie so continua valido ate expirar, mas a UI nao deve travar
    }
    // recarrega a pagina inteira (nao so troca de tela): descarta da memoria
    // do navegador tudo o que foi carregado com o login (OWASP ASVS 14.3.1)
    window.location.replace('/login')
  }

  function abrirModalPerfil() {
    setMenuAberto(false)
    setErroFoto('')
    setArquivoSelecionado(null)
    setPreview('')
    setModalPerfilAberto(true)
  }

  function fecharModalPerfil() {
    if (enviando) return
    setModalPerfilAberto(false)
  }

  function selecionarArquivo(event: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = event.target.files?.[0]
    if (!arquivo) return

    if (!TIPOS_ACEITOS.includes(arquivo.type)) {
      setErroFoto(t('erroFormato'))
      return
    }
    if (arquivo.size > TAMANHO_MAXIMO_BYTES) {
      setErroFoto(t('erroTamanho'))
      return
    }

    setErroFoto('')
    setArquivoSelecionado(arquivo)
    setPreview(URL.createObjectURL(arquivo))
  }

  async function enviarFoto(event: FormEvent) {
    event.preventDefault()
    if (!arquivoSelecionado) return

    setEnviando(true)
    setErroFoto('')

    try {
      const formData = new FormData()
      formData.append('arquivo', arquivoSelecionado)

      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/me/avatar`, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      })

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroFoto(await extrairErro(response, t('erroEnviarFoto')))
        return
      }

      const dados = await response.json()
      setFotoPerfilUrl(dados.foto_perfil_url)
      setModalPerfilAberto(false)
    } catch {
      setErroFoto(t('erroEnviarFotoGenerico'))
    } finally {
      setEnviando(false)
    }
  }

  async function removerFoto() {
    setEnviando(true)
    setErroFoto('')

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/me/avatar`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (response.status === 401) {
        router.push('/login')
        return
      }
      if (!response.ok) {
        setErroFoto(await extrairErro(response, t('erroRemoverFoto')))
        return
      }

      setFotoPerfilUrl('')
      setArquivoSelecionado(null)
      setPreview('')
    } catch {
      setErroFoto(t('erroRemoverFotoGenerico'))
    } finally {
      setEnviando(false)
    }
  }

  const tela = telaDaRota(rota)
  const nomeDaTela = !tela ? '' : tela.tipo === 'inicio' ? tNav('inicio') : tela.tipo === 'numero' ? tNav('itemN', { id: tela.id }) : tNav(`segmentos.${tela.chave}` as Parameters<typeof tNav>[0])

  return (
    <>
    {/* 05/12/2026 (padrao "vidro", etapa 2): barra flutuante arredondada,
        no mesmo estilo do menu lateral */}
    <div className={`px-3 pt-3 print:hidden ${fixa ? 'sticky top-0 z-30' : 'relative z-30'}`}>
    <header
      // 29/11/2026 (relatorio, diretriz visual): barra em vidro fosco
      className="barra-topo vidro-forte flex h-16 items-center justify-between gap-2 rounded-[1.75rem] border px-3 sm:h-[4.5rem] sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-4">
        {/* 05/12/2026 (pedido do Luciano): sem o logo azul - a marca ja
            esta no menu lateral (e e ela que leva a pagina inicial). Aqui
            fica o nome da tela atual. So visual: o titulo da tela (h1) e a
            trilha ja dizem o mesmo ao leitor de tela. */}
        {nomeDaTela && (
          <p aria-hidden="true" data-testid="tela-atual" className="flex min-w-0 items-center gap-2.5 pl-2 text-base font-semibold tracking-tight text-ink sm:text-lg">
            <span className="h-2 w-2 shrink-0 rounded-full bg-teal-500 shadow-[0_0_10px_rgba(45,212,191,0.8)] dark:bg-teal-300" />
            <span className="truncate">{nomeDaTela}</span>
          </p>
        )}
        {acao}
      </div>

      <div className="flex items-center gap-1 sm:gap-3 lg:gap-6">
        <VisualToggle />
        <ThemeToggle />

        {/* Central de ajuda: busca por qualquer recurso do sistema */}
        <button
          type="button"
          onClick={() => setAjudaAberta(true)}
          aria-haspopup="dialog"
          aria-expanded={ajudaAberta}
          className="flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-sm text-ink-2 hover:text-ink sm:min-h-0 sm:py-2 border-slate-300/70 bg-white/60 hover:border-teal-500/60 dark:border-white/15 dark:bg-white/[0.06] dark:hover:border-white/35"
        >
          <CircleHelp aria-hidden="true" className="h-5 w-5 sm:h-4 sm:w-4" /> <span className="sr-only sm:not-sr-only">{t('ajuda')}</span>
        </button>
        <CentralAjuda aberta={ajudaAberta} onFechar={() => setAjudaAberta(false)} perfil={perfil || null} />

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuAberto((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuAberto}
            aria-controls="menu-usuario"
            className="flex min-h-[44px] items-center gap-2 rounded-full border p-1 text-sm sm:py-1.5 sm:pl-1.5 sm:pr-3 border-slate-300/70 bg-white/60 hover:border-teal-500/60 dark:border-white/15 dark:bg-white/[0.06] dark:hover:border-white/35"
          >
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-teal-300 to-teal-500 text-sm text-slate-950 sm:h-8 sm:w-8">
              {fotoPerfilUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={urlCompleta(fotoPerfilUrl)} alt="" className="h-full w-full object-cover" />
              ) : (
                <>
                  {/* celular (<640px): iniciais do nome; maior: icone do perfil */}
                  <span aria-hidden="true" className="text-xs font-semibold text-ink sm:hidden">{iniciais(nome)}</span>
                  <span className="hidden sm:inline"><IconePerfil perfil={perfil} /></span>
                </>
              )}
            </span>
            <span className="sr-only text-left leading-tight sm:not-sr-only">
              {/* BUG-33 (06/12/2026): enquanto a sessao carrega, "Carregando…"
                  (antes aparecia "Visitante"); sem login ou sem internet, "Visitante" */}
              <span className="block text-[11px] text-slate-400">{nome || (estadoSessao === 'conferindo' ? t('carregandoSessao') : t('visitante'))}</span>
              <span className="block font-medium text-ink">
                {perfil ? t(`perfis.${perfil}` as Parameters<typeof t>[0]) : '—'}
              </span>
            </span>
            <ChevronDown aria-hidden="true" className={`hidden h-4 w-4 text-slate-500 sm:block transition-transform ${menuAberto ? 'rotate-180' : ''}`} />
          </button>

          {menuAberto && (
            <div id="menu-usuario" role="menu" aria-label={nome || t('visitante')} className="vidro-forte absolute right-0 z-20 mt-2 w-52 overflow-hidden rounded-2xl border p-1.5 shadow-xl">
              <button
                type="button"
                role="menuitem"
                onClick={abrirModalPerfil}
                className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-ink-2 hover:bg-slate-900/[0.05] hover:text-ink dark:hover:bg-white/[0.08]"
              >
                {t('meuPerfil')}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleSair}
                className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-status-danger hover:bg-red-500/10"
              >
                {t('sair')}
              </button>
            </div>
          )}
        </div>
      </div>

      {modalPerfilAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby={idTituloPerfil} className="w-full max-w-sm rounded-2xl border border-base-border bg-base-surface p-6 shadow-2xl">
            <h2 id={idTituloPerfil} className="mb-1 text-lg font-semibold text-ink">{t('meuPerfil')}</h2>
            <p className="mb-5 text-sm text-slate-400">{t('escolhaFoto')}</p>

            <div className="mb-5 flex justify-center">
              <span className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-base-border bg-base-surface2 text-3xl">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="" className="h-full w-full object-cover" />
                ) : fotoPerfilUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urlCompleta(fotoPerfilUrl)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <IconePerfil perfil={perfil} className="h-10 w-10" />
                )}
              </span>
            </div>

            <form method="post" onSubmit={enviarFoto} className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-400">
                  {t('fotoAjuda')}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={selecionarArquivo}
                  className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-brand/15 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-300 hover:file:bg-brand/25"
                />
              </label>

              {erroFoto && (
                <p className="text-sm text-red-400" role="alert">
                  {erroFoto}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  disabled={!arquivoSelecionado || enviando}
                  className="rounded-lg bg-brand hover:bg-brand-hover px-4 py-2 text-sm font-medium text-white shadow-glow transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {enviando ? t('enviando') : t('salvarFoto')}
                </button>
                {fotoPerfilUrl && (
                  <button
                    type="button"
                    onClick={removerFoto}
                    disabled={enviando}
                    className="rounded-lg border border-red-800/60 px-4 py-2 text-sm text-red-300 hover:bg-red-950/40 disabled:opacity-50"
                  >
                    {t('removerFotoAtual')}
                  </button>
                )}
                <Link
                  href="/meus-acessos"
                  onClick={fecharModalPerfil}
                  className="rounded-lg border border-base-border px-4 py-2 text-center text-sm text-slate-300 hover:border-brand hover:text-brand-300"
                >
                  {t('meusAcessos')}
                </Link>
                <Link
                  href="/termos"
                  onClick={fecharModalPerfil}
                  className="rounded-lg border border-base-border px-4 py-2 text-center text-sm text-slate-300 hover:border-brand hover:text-brand-300"
                >
                  {t('termosPrivacidade')}
                </Link>
                <button
                  type="button"
                  onClick={fecharModalPerfil}
                  disabled={enviando}
                  className="rounded-lg border border-base-border px-4 py-2 text-sm text-slate-300 hover:border-slate-500 disabled:opacity-50"
                >
                  {t('fechar')}
                </button>
              </div>
            </form>
          </div>
          <button
            type="button"
            aria-label={t('fechar')}
            onClick={fecharModalPerfil}
            className="fixed inset-0 -z-10"
          />
        </div>
      )}
    </header>
    </div>
    {perfil && <TrilhaNavegacao perfil={perfil} />}
    </>
  )
}
