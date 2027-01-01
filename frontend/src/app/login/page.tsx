'use client'

import { useCallback, useEffect, useRef, useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Image from 'next/image'
import SeletorIdioma from '../../components/SeletorIdioma'
import CenaLogin from '../../components/login/CenaLogin'
import type { ControleCena } from '../../components/login/motorCenaLogin'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import { paginaInicial } from '../../lib/navegacao'
import { enderecoQueGuardaSessao, type EnderecoPublicado } from '../../lib/enderecoPublicado'
import { esquecerSessao, obterSessaoAtual } from '../../lib/sessao'
import {
  CadastroAplicativo,
  CampoCodigo,
  CodigosRecuperacao,
  type DadosCadastro,
} from '../../components/segundoFator/PartesSegundoFator'

// Login em duas etapas (backend app/modules/mfa.py): depois da senha certa,
// perfis com poder (administrador, suporte, curadoria) - e quem ligou por
// opcao - recebem um "desafio" em vez da sessao:
// - "codigo": digitar o codigo do aplicativo (ou um de recuperacao);
// - "cadastro": 1o acesso, cadastrar o aplicativo pelo QR code.
interface EtapaSegundoFator {
  tipo: 'codigo' | 'cadastro'
  desafio: string
}

const API = process.env.NEXT_PUBLIC_API_URL

// Tela de entrada do RÁDIX IMAGO - layout "Monolito" (aprovado em 07/10/2026):
// titulo grande e formulario minimalista a esquerda; a direita, globo
// branco-gelo girando sobre o fundo "noite ate turquesa", com 7 imagens
// ilustrativas (geradas por IA, sem dados de pacientes) correndo em duas
// faixas retas. Uma etiqueta embaixo do globo mostra a area da imagem em
// destaque. (29/11/2026: sem leitura de hemisferio e sem barra de controles.)

// Area de cada imagem (mesma ordem de CenaLogin) e a cor da etiqueta,
// alinhada a paleta dos cartoes do Banco de imagens.
// mesma ordem de IMAGENS_LOGIN (components/login/CenaLogin.tsx)
const AREAS = [
  { chave: 'areaOdontologia', cor: '#F97316' },
  { chave: 'areaOdontologia', cor: '#F59E0B' },
  { chave: 'areaRadiologia', cor: '#14B8A6' },
  { chave: 'areaOdontologia', cor: '#FB923C' },
  { chave: 'areaOdontologia', cor: '#F97316' },
  { chave: 'areaRadiologia', cor: '#3B82F6' },
  { chave: 'areaOdontologia', cor: '#F59E0B' },
] as const

const FUNDO =
  'radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.45), transparent 70%),' +
  'linear-gradient(180deg, #000 0%, #000 38%, #032826 70%, #0B5E58 100%)'

export default function LoginPage() {
  const t = useTranslations('Login')
  const tComum = useTranslations('Comum')
  const router = useRouter()
  const controleRef = useRef<ControleCena | null>(null)
  const [foco, setFoco] = useState(-1)
  const aoMudarFoco = useCallback((i: number) => setFoco(i), [])
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [erro, setErro] = useState('')
  // voltou porque recusou o termo de ciencia (components/TermoCiencia.tsx)
  useEffect(() => {
    const busca = new URLSearchParams(window.location.search)
    if (busca.get('termo') === 'recusado') setErro(t('termoRecusado'))
    if (busca.get('termos') === 'recusados') setErro(t('termosRecusados'))
  }, [t])
  // aberta por um endereco que nao guarda o login (ex.: localhost com o Radix publicado)
  const [enderecoCerto, setEnderecoCerto] = useState<EnderecoPublicado | null>(null)
  useEffect(() => setEnderecoCerto(enderecoQueGuardaSessao(API, window.location)), [])
  const [carregando, setCarregando] = useState(false)
  const tSF = useTranslations('SegundoFator')
  const [etapa, setEtapa] = useState<EtapaSegundoFator | null>(null)
  const [cadastro, setCadastro] = useState<DadosCadastro | null>(null)
  const [codigo, setCodigo] = useState('')
  const [codigosRecuperacao, setCodigosRecuperacao] = useState<string[] | null>(null)
  const [codigosTrocados, setCodigosTrocados] = useState(false)
  const [perfilFinal, setPerfilFinal] = useState('')

  async function irParaInicio(perfil: string) {
    // acabou de entrar: a sessao mudou sem recarregar a pagina (D-8, 07/12/2026)
    esquecerSessao()
    // RDX-058: o servidor aceitou, mas o navegador guardou a sessao? Se nao
    // guardou, a proxima tela mandaria de volta para ca sem explicar nada.
    // (A resposta valida e reaproveitada pela proxima tela; falta de conexao
    // nao prende ninguem aqui: a proxima tela sabe tratar.)
    if ((await obterSessaoAtual()).estado === 'invalida') {
      setCodigosRecuperacao(null)
      voltarAoInicio(t('erroSessaoNaoGuardada'))
      return
    }
    // Etapa E (08/11/2026): o link do e-mail (ex.: prancha recebida) pede o
    // login e depois VOLTA para onde a pessoa queria ir - so caminhos deste
    // proprio site (comecam com "/" e nunca "//"), nunca outro endereco.
    const volta = new URLSearchParams(window.location.search).get('volta')
    if (volta && /^\/(?![/\\])[A-Za-z0-9\-/?=&_.%]*$/.test(volta)) {
      router.replace(volta)
      return
    }
    // Admin continua indo pro dashboard com os indicadores; o administrador
    // da instituicao vai para "Minha instituicao" (30/11/2026); os demais
    // perfis vao direto pro banco de imagens, que passou a ser a tela
    // inicial deles.
    router.replace(paginaInicial(perfil))
  }

  function voltarAoInicio(mensagem = '') {
    setEtapa(null)
    setCadastro(null)
    setCodigo('')
    setErro(mensagem)
  }

  async function iniciarCadastro(desafio: string) {
    const r = await fetchOuNulo(`${API}/auth/login/cadastro-mfa/iniciar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ desafio }),
      credentials: 'include',
    })
    if (!r) {
      voltarAoInicio(tComum('semConexao'))
      return
    }
    if (r.status === 401) {
      voltarAoInicio(tSF('erroExpirado'))
      return
    }
    if (!r.ok) {
      voltarAoInicio(tSF('erroGenerico'))
      return
    }
    setCadastro(await r.json())
  }

  async function enviarCodigo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!etapa || carregando || !codigo.trim()) return
    setErro('')
    setCarregando(true)
    try {
      const caminho = etapa.tipo === 'cadastro' ? '/auth/login/cadastro-mfa/confirmar' : '/auth/login/segundo-fator'
      const r = await fetch(`${API}${caminho}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ desafio: etapa.desafio, codigo: codigo.trim() }),
        credentials: 'include',
      })
      if (r.status === 429) {
        setErro(tSF('erroMuitasTentativas'))
        setCodigo('')
        return
      }
      if (r.status === 401) {
        const dados = await r.json().catch(() => ({}))
        // desafio vencido/esgotado: volta para a senha; codigo errado: tenta de novo
        if (typeof dados?.detail === 'string' && dados.detail.startsWith('Etapa expirada')) {
          voltarAoInicio(tSF('erroExpirado'))
        } else {
          setErro(tSF('erroCodigo'))
          setCodigo('')
        }
        return
      }
      if (!r.ok) {
        setErro(tSF('erroGenerico'))
        return
      }
      const dados = await r.json()
      if (Array.isArray(dados.codigos_recuperacao)) {
        // 1o cadastro (ou troca por seguranca): mostra os codigos de
        // recuperacao UMA vez antes de entrar
        setPerfilFinal(dados.perfil)
        setCodigosTrocados(dados.codigos_recuperacao_trocados === true)
        setCodigosRecuperacao(dados.codigos_recuperacao)
        return
      }
      await irParaInicio(dados.perfil)
    } catch {
      setErro(tSF('erroGenerico'))
    } finally {
      setCarregando(false)
    }
  }

  /** Mensagem clara para cada recusa do login (o servidor manda o motivo em "codigo"). */
  function mensagemDeRecusa(status: number, dados: { codigo?: string; minutos?: number }): string {
    if (status === 429 && dados.codigo === 'conta_travada') {
      const minutos = Number(dados.minutos) || 15
      const tempo = minutos >= 60 ? t('tempoHoras', { n: Math.round(minutos / 60) }) : t('tempoMinutos', { n: minutos })
      return t('erroContaTravada', { tempo })
    }
    if (status === 429) return t('erroMuitasTentativasRede')
    if (dados.codigo === 'conta_bloqueada') return t('erroContaBloqueada')
    if (dados.codigo === 'conta_inativa') return t('erroContaInativa')
    return t('erroCredenciais')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (carregando) return

    const formData = new FormData(event.currentTarget)
    const emailPreenchido = String(formData.get('email') ?? '').trim()
    const senhaPreenchida = String(formData.get('senha') ?? '').trim()

    if (!emailPreenchido || !senhaPreenchida) {
      setErro(t('erroCamposVazios'))
      return
    }

    setErro('')
    setCarregando(true)

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: emailPreenchido, password: senhaPreenchida }),
        // O backend seta um cookie httpOnly com o token na resposta deste
        // login (ver auth.py) - credentials: 'include' e o que faz o
        // navegador aceitar/guardar esse cookie. A sessao inteira passa a
        // viver so nele; nada de token/perfil/nome fica em localStorage.
        credentials: 'include',
      })

      if (response.status === 401) {
        setErro(t('erroCredenciais'))
        return
      }
      // 18/11/2026: cada motivo com a sua mensagem (antes, "Nao foi possivel
      // entrar" para tudo, e a pessoa nao sabia que a conta estava travada)
      if (response.status === 429 || response.status === 403) {
        const dados: { codigo?: string; minutos?: number } = await response.json().catch(() => ({}))
        setErro(mensagemDeRecusa(response.status, dados))
        return
      }

      if (!response.ok) {
        setErro(t('erroGenerico'))
        return
      }

      const dados = await response.json()
      if (dados.segundo_fator === 'codigo' || dados.segundo_fator === 'cadastro') {
        setEtapa({ tipo: dados.segundo_fator, desafio: dados.desafio })
        setCodigo('')
        if (dados.segundo_fator === 'cadastro') await iniciarCadastro(dados.desafio)
        return
      }
      await irParaInicio(dados.perfil)
    } catch {
      setErro(t('erroGenerico'))
    } finally {
      setCarregando(false)
    }
  }

  const sombraTexto = { textShadow: '0 1px 10px rgba(0,0,0,.95)' }
  // campo EM CAIXA (e-mail/senha) - mesmo estilo dos campos com holofote das
  // telas de busca/curadoria: borda, fundo e cantos arredondados (18/12/2026)
  const caixaCampo =
    'w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 text-[15px] text-white outline-hidden transition placeholder:text-slate-400 focus:border-brand-300'
  // no celular o globo e o verde claro da base passam por tras dos textos (RDX-162)
  const fundoNoCelular = 'max-lg:self-start max-lg:rounded-xl max-lg:bg-black/70 max-lg:px-3 max-lg:py-2'
  const area = foco >= 0 ? AREAS[foco] : null

  return (
    <main className="tela-login relative isolate min-h-screen overflow-x-hidden text-white" style={{ background: FUNDO }}>
      {/* animacao da etiqueta da area em destaque */}
      <style>{'@keyframes etiquetaEntra{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){.etiqueta-area{animation:none!important}}'}</style>
      <CenaLogin controleRef={controleRef} aoMudarFoco={aoMudarFoco} />

      {/* barra superior com o MESMO degrade animado da palavra RADIX IMAGO;
          so o idioma (a marca fica no canto superior esquerdo da coluna) */}
      <header className="barra-login-degrade relative z-20 flex h-12 items-center justify-end border-b border-white/15 px-4 lg:fixed lg:inset-x-0 lg:top-0">
        <SeletorIdioma />
      </header>

      <div className="relative z-10 flex min-h-screen flex-col px-5 pb-16 pt-6 lg:block lg:p-0">
        {/* coluna esquerda: titulo, acesso e caracteristicas */}
        <section
          aria-label={t('acessoSistema')}
          className="flex flex-col lg:fixed lg:bottom-9 lg:left-0 lg:top-12 lg:w-[640px] lg:justify-between lg:overflow-y-auto lg:pl-10 lg:pr-[clamp(40px,6vw,96px)] lg:py-8"
        >
          {/* 18/12/2026: marca no canto superior esquerdo - SIMBOLO com fundo
              transparente + texto em HTML (30% maior), sem "da unidade a
              universalidade" e sem a logo pequena. Fica dentro do <h1>. */}
          {/* 18/12/2026: "RADIX IMAGO" AO LADO do simbolo; a frase embaixo
              (pode quebrar). Simbolo GLOSSY em vetor (tres camadas, sem planeta/
              espermatozoide, com brilho/reflexos - efeito glossy, sem emenda). */}
          <div className="flex flex-col items-start">
            <h1 className="flex items-center gap-3 min-[400px]:gap-4">
              <Image
                src="/assets/simbolo-radix-glossy.svg"
                alt=""
                aria-hidden
                width={512}
                height={512}
                priority
                className="h-[120px] w-[120px] shrink-0 min-[400px]:h-[160px] min-[400px]:w-[160px] drop-shadow-[0_0_26px_rgba(45,212,191,0.45)] sm:h-[196px] sm:w-[196px]"
              />
              {/* degrade animado (branco -> verde-agua -> turquesa -> azul claro);
                  sem text-shadow, que apareceria por dentro do texto transparente */}
              <span className="titulo-login-animado block text-[36px] min-[400px]:text-[44px] font-extrabold leading-none tracking-wide sm:text-[54px]">
                RADIX IMAGO
              </span>
            </h1>
            {/* descricao embaixo, pode quebrar; cor teal da cena, nao roxa */}
            <p className={`mt-4 max-w-[480px] text-[18px] font-medium uppercase leading-snug tracking-[0.16em] text-[#99f6e4]/90 sm:text-[20px] ${fundoNoCelular}`} style={sombraTexto}>
              {t('tituloDestaque1')} {t('tituloDestaque2')}
            </p>
          </div>

          <div className="mt-[42vh] lg:hidden" aria-hidden="true" />

          {codigosRecuperacao ? (
            <div className={`mt-8 max-w-[430px] lg:mt-10 ${fundoNoCelular}`}>
              <CodigosRecuperacao codigos={codigosRecuperacao} aoContinuar={() => irParaInicio(perfilFinal)} variante="escura" trocados={codigosTrocados} />
            </div>
          ) : etapa ? (
            <form method="post" onSubmit={enviarCodigo} noValidate className={`mt-8 flex max-w-[430px] flex-col gap-4 lg:mt-10 ${fundoNoCelular}`} style={sombraTexto}>
              <p className="text-lg font-semibold text-white">
                {etapa.tipo === 'cadastro' ? tSF('tituloCadastro') : tSF('tituloCodigo')}
              </p>
              {etapa.tipo === 'cadastro' ? (
                cadastro && <CadastroAplicativo dados={cadastro} explicacao={tSF('explicacaoCadastro')} variante="escura" />
              ) : (
                <p className="text-sm text-white/90">{tSF('explicacaoCodigo')}</p>
              )}
              <CampoCodigo valor={codigo} aoMudar={setCodigo} aceitaRecuperacao={etapa.tipo === 'codigo'} variante="escura" />
              {erro && (
                <p className="rounded-md bg-red-950/70 px-3 py-2 text-sm text-red-200" role="alert">{erro}</p>
              )}
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={carregando || !codigo.trim()}
                  className="min-w-[160px] rounded-full bg-blue-600 px-7 py-3 text-[15px] font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {carregando ? tSF('confirmando') : tSF('confirmar')}
                </button>
                <button type="button" onClick={() => voltarAoInicio()} className="text-sm text-white/80 hover:text-white">
                  {tSF('voltar')}
                </button>
              </div>
            </form>
          ) : (
          <form method="post" onSubmit={handleSubmit} noValidate className="mt-8 flex max-w-[540px] flex-col gap-4 lg:mt-10">
              {enderecoCerto && (
                <p className="rounded-md border border-amber-300/40 bg-amber-950/80 px-3 py-2 text-sm text-amber-100" role="status">
                  {t('avisoEndereco')}{' '}
                  <a href={enderecoCerto.link} className="font-semibold text-white underline">{t('irParaEndereco', { endereco: enderecoCerto.nome })}</a>
                </p>
              )}
              {/* 18/12/2026: e-mail e senha LADO A LADO numa CAIXA com HOLOFOTE,
                  igual as telas de busca/curadoria - cartao com borda + campos em
                  caixa; o campo em foco acende em teal e o outro apaga */}
              <div className="busca-holofote rounded-2xl border border-white/12 bg-black/25 p-4 backdrop-blur-xs max-lg:bg-black/60">
              <div className="grade-busca grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
              <div>
                <label htmlFor="email" className="mb-1.5 block text-[13px] font-medium text-slate-200" style={sombraTexto}>{t('email')}</label>
                <input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={caixaCampo} placeholder={t('emailPlaceholder')} />
              </div>
              <div>
                <label htmlFor="senha" className="mb-1.5 block text-[13px] font-medium text-slate-200" style={sombraTexto}>{t('senha')}</label>
                <div className="relative">
                  <input id="senha" name="senha" type={mostrarSenha ? 'text' : 'password'} autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} className={`${caixaCampo} pr-10`} placeholder="••••••••" />
                  <button
                    type="button"
                    onClick={() => setMostrarSenha((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition-colors hover:text-white focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-300"
                    aria-label={mostrarSenha ? t('ocultarSenha') : t('mostrarSenha')}
                  >
                    {mostrarSenha ? (
                      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                        <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
                        <path d="M9.9 4.2A9.8 9.8 0 0 1 12 4c5 0 9 5 9 8a12 12 0 0 1-2.2 3M6.1 6.1C3.8 7.6 2.3 10 2.3 12c0 0 4 8 9.7 8a9 9 0 0 0 3.3-.6" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                        <path d="M2.3 12S6 5 12 5s9.7 7 9.7 7-3.7 7-9.7 7-9.7-7-9.7-7Z" stroke="currentColor" strokeWidth={1.8} />
                        <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth={1.8} />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
              </div>
              </div>
              {erro && (
                <p className="rounded-md bg-red-950/70 px-3 py-2 text-sm text-red-200" role="alert">{erro}</p>
              )}
  
              {/* 18/12/2026: botao Entrar com efeito GLOSSY - fundo em degrade
                  (claro em cima, escuro embaixo), borda superior iluminada,
                  profundidade interna e uma faixa de brilho de vidro no topo */}
              <button
                type="submit"
                disabled={carregando}
                className="group relative mt-1 flex min-w-[200px] items-center justify-center self-start overflow-hidden rounded-full bg-gradient-to-b from-sky-400 via-blue-600 via-28% to-blue-700 px-9 py-3.5 text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_-3px_8px_rgba(0,0,0,0.28),0_10px_26px_-8px_rgba(37,99,235,0.9)] transition hover:brightness-110 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300 disabled:opacity-60"
              >
                {/* brilho de vidro (glossy) so acima das letras: por cima delas, o contraste caia para 2,7 (RDX-162) */}
                <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[28%] rounded-t-full bg-gradient-to-b from-white/45 to-transparent" />
                <span className="relative z-[1] inline-flex items-center gap-2">
                  {carregando ? t('entrando') : t('entrar')}
                  {!carregando && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  )}
                </span>
              </button>

              {/* 18/12/2026: os tres links lado a lado, abaixo do botao Entrar */}
              <div className={`mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] ${fundoNoCelular}`}>
                <Link href="/solicitar-acesso" className="text-blue-300 hover:text-blue-200 hover:underline" style={sombraTexto}>{t('primeiroAcesso')}</Link>
                <Link href="/instituicao/cadastro" className="text-blue-300 hover:text-blue-200 hover:underline" style={sombraTexto}>{t('cadastrarInstituicao')}</Link>
                <Link href="/esqueci-senha" className="text-blue-300 hover:text-blue-200 hover:underline" style={sombraTexto}>{t('esqueciSenha')}</Link>
              </div>
            </form>
          )}

          {/* 18/12/2026: "Conheca" na base da coluna (preenche a metade esquerda) */}
          <Link href="/conheca" className={`group inline-flex items-center gap-2 self-start text-[14px] font-medium text-blue-300 transition hover:text-blue-200 max-lg:mt-3 ${fundoNoCelular}`} style={sombraTexto}>
            {t('conhecaRadix')}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </section>

        {/* 29/11/2026 (relatorio, ponto 03): a barra de controles do globo
            (parar, girar, zoom +/-, redefinir) saiu da tela de login. As
            ferramentas de imagem das telas internas nao mudam. */}

        {/* etiqueta unica: area da imagem em destaque */}
        {area && (
          <div className="pointer-events-none fixed bottom-14 left-[calc(640px+(100%-640px)/2)] z-10 hidden -translate-x-1/2 lg:block" aria-live="polite">
            <span
              key={foco}
              className="etiqueta-area animate-[etiquetaEntra_.45s_cubic-bezier(.2,.8,.2,1)_both] inline-flex items-center gap-3 rounded-full border py-2.5 pl-3 pr-5 text-[17px] font-semibold text-white"
              style={{ borderColor: area.cor, background: `linear-gradient(rgba(0,0,0,.4), rgba(0,0,0,.4)), linear-gradient(135deg, ${area.cor}cc, ${area.cor}66)`, boxShadow: `0 0 22px -4px ${area.cor}` }}
            >
              <span className="rounded-full bg-black/25 px-2 py-0.5 font-mono text-[11px] tracking-widest">{String(foco + 1).padStart(2, '0')}</span>
              {t(area.chave)}
            </span>
          </div>
        )}

        {/* 29/11/2026 (relatorio, ponto 02): sem legenda geografica
            (hemisferio/continente) no canto inferior direito */}
      </div>

      {/* rodape: so os Termos a direita ("Conheca" foi para a coluna esquerda) */}
      <footer className="fixed inset-x-0 bottom-0 z-20 flex h-9 items-center justify-end gap-2 border-t border-white/10 bg-black/70 px-4 text-[12px] text-slate-300 backdrop-blur-xs">
        {/* Termos de Uso e Politica de Privacidade: sempre disponiveis, sem login */}
        <a href="/termos" className="shrink-0 text-slate-300 underline hover:text-white">{t('linkTermos')}</a>
      </footer>
    </main>
  )
}
