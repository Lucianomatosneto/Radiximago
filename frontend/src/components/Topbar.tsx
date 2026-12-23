'use client'

import { useEffect, useId, useRef, useState, FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Image from 'next/image'
import { BookOpen, ChevronDown, CircleHelp, GraduationCap, Microscope, Settings, ShieldCheck, UserRound, Wrench, type LucideIcon } from 'lucide-react'
import TrilhaNavegacao from './TrilhaNavegacao'
import { ROTAS_LARGURA_LIMITADA, casaRota, paginaInicial } from '../lib/navegacao'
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
}: {
  /** botao extra ao lado do logo (ex.: "Busca avançada" no Banco de imagens) */
  acao?: React.ReactNode
  /** (mantido por compatibilidade; a barra agora e sempre fixa em largura total) */
  fixa?: boolean
} = {}) {
  const t = useTranslations('Topbar')
  const router = useRouter()
  const rota = usePathname() || '/'

  // 19/12/2026 (pedido do Luciano): a barra do topo passou a ser uma faixa de
  // LARGURA TOTAL e fixa, com a logo + descricao dentro dela. Enquanto ela esta
  // montada, marca o <html data-topbar> para o conteudo das telas descer abaixo
  // dela (regra global em globals.css) e a barra lateral comecar abaixo dela.
  useEffect(() => {
    document.documentElement.dataset.topbar = ''
    return () => { delete document.documentElement.dataset.topbar }
  }, [])

  // largura de leitura (~1200px) nas telas de texto/lista - ver globals.css
  useEffect(() => {
    const html = document.documentElement
    if (casaRota(rota, ROTAS_LARGURA_LIMITADA)) html.dataset.largura = 'limitada'
    else delete html.dataset.largura
    // a Estacao nao tem esta barra: sem limpar ao sair, a marca ficava e encolhia
    // os quadros para 2 px (RDX-081)
    return () => { delete html.dataset.largura }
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


  return (
    <>
    {/* 05/12/2026 (padrao "vidro", etapa 2): barra flutuante arredondada,
        no mesmo estilo do menu lateral */}
    <div className="print:hidden fixed inset-x-0 top-0 z-40">
    <header
      // 19/12/2026 (pedido do Luciano): barra do topo em LARGURA TOTAL, encostada
      // no canto superior esquerdo, com a logo + descricao DENTRO dela. Degrade
      // animado (barra-login-degrade) igual ao da tela de entrada.
      className="barra-topo barra-login-degrade flex h-16 items-center justify-between gap-3 border-b border-white/15 px-4 sm:h-20 sm:px-6"
    >
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        {/* 19/12/2026: a marca (logo + nome + descricao) agora fica DENTRO da
            barra do topo, a esquerda (saiu da barra lateral). */}
        <Link
          href={paginaInicial(perfil)}
          aria-label="Rádix Imago — ir para a página inicial"
          className="flex min-w-0 items-center gap-3 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        >
          <Image
            src="/assets/simbolo-radix-glossy.svg"
            alt=""
            aria-hidden="true"
            width={512}
            height={512}
            priority
            className="h-12 w-12 shrink-0 drop-shadow-[0_0_10px_rgba(45,212,191,0.35)] sm:h-[60px] sm:w-[60px]"
          />
          <span className="min-w-0" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.55)' }}>
            <span className="block truncate text-lg font-bold tracking-tight text-white sm:text-xl">Rádix Imago</span>
            <span className="hidden truncate text-[12px] text-white/85 md:block md:text-[13px]">Biblioteca global de imagens para ensino e pesquisa em saúde</span>
          </span>
        </Link>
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
          className="flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-sm text-ink-2 hover:text-ink sm:min-h-0 sm:py-2 border-slate-300/70 bg-white/60 hover:border-brand-hover/60 dark:border-white/15 dark:bg-white/[0.06] dark:hover:border-white/35"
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
            className="flex min-h-[44px] items-center gap-2 rounded-full border p-1 text-sm sm:py-1.5 sm:pl-1.5 sm:pr-3 border-slate-300/70 bg-white/60 hover:border-brand-hover/60 dark:border-white/15 dark:bg-white/[0.06] dark:hover:border-white/35"
          >
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-brand-300 to-brand text-sm text-slate-950 sm:h-8 sm:w-8">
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

      {/* 18/12 (auditoria #7): o modal vai por PORTAL no document.body. Dentro
          da Topbar (que tem backdrop-filter), o position:fixed contava a partir
          da Topbar e o modal abria fora da tela (top negativo). No body, o
          `fixed inset-0` cobre a tela inteira e o modal fica centralizado. */}
      {modalPerfilAberto && createPortal(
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
        </div>,
        document.body,
      )}
    </header>
    </div>
    {perfil && <TrilhaNavegacao perfil={perfil} />}
    </>
  )
}
