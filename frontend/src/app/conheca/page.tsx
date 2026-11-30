import type { JSX } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Logo from '../../components/Logo'
import SeletorIdioma from '../../components/SeletorIdioma'
import GaleriaRolante from '../../components/GaleriaRolante'

interface Recurso {
  chave: string
  icone: JSX.Element
  destaque?: boolean
  /** ocupa 2 colunas em telas largas */
  largo?: boolean
}

function IconeVoz() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  )
}

function IconeAnotacoes() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4z" strokeLinejoin="round" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  )
}

function IconeCheck() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
      <path d="m5 12 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconeCuradoria() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M9 3v4M15 3v4M4 7h16v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m9 13 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconeAnonimizacao() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M12 3 4 6.5V11c0 4.8 3.4 9.3 8 10.5 4.6-1.2 8-5.7 8-10.5V6.5L12 3Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconePesquisa() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" strokeLinecap="round" />
    </svg>
  )
}

function IconeSegundaOpiniao() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4c-1.2 0-2.4-.3-3.4-.8L3 20l1-6.2a8.4 8.4 0 1 1 17-2.3Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconeBanco() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" strokeLinecap="round" />
      <path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" strokeLinecap="round" />
    </svg>
  )
}

function IconeAuditoria() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M9 3h6l5 5v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 12h6M9 16h4" strokeLinecap="round" />
    </svg>
  )
}

function IconeTomografia() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M12 3v18M3 12h18" strokeLinecap="round" />
    </svg>
  )
}

function IconeVocabulario() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6">
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z" strokeLinejoin="round" />
      <path d="M4 19a2 2 0 0 1 2-2h13M8 7h7M8 11h5" strokeLinecap="round" />
    </svg>
  )
}

function IconePessoa({ tipo }: { tipo: 'estudante' | 'professor' | 'curador' | 'pesquisador' }) {
  const caminhos: Record<typeof tipo, JSX.Element> = {
    estudante: <path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" strokeLinecap="round" strokeLinejoin="round" />,
    professor: <path d="M4 5h16v11H4zM8 20h8M12 16v4M8 9h8M8 12h5" strokeLinecap="round" strokeLinejoin="round" />,
    curador: <path d="M12 3 4 6.5V11c0 4.8 3.4 9.3 8 10.5 4.6-1.2 8-5.7 8-10.5V6.5L12 3Zm-3 9 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />,
    pesquisador: <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 15h9" strokeLinecap="round" strokeLinejoin="round" />,
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6" aria-hidden="true">
      {caminhos[tipo]}
    </svg>
  )
}

function IconeDente() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-6 w-6" aria-hidden="true">
      <path d="M7 3c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 7 .5 3 1 6.5 2.5 6.5S9.5 18 10 16c.4-1.4 1-2 2-2s1.6.6 2 2c.5 2 1 5 2.5 5s2-3.5 2.5-6.5c.5-2.5 2-4 2-7C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3Z" strokeLinejoin="round" />
    </svg>
  )
}

// 30/11/2026 (relatorio, ponto 01): grade regular de 3 colunas, 4 linhas
// completas (os dois diferenciais - voz e tomografia - ocupam 2 colunas);
// a grade irregular anterior parecia improvisada. Entraram tomografia/
// reconstrucoes e vocabulario controlado, que ja existem no sistema
const RECURSOS: Recurso[] = [
  { chave: 'curadoria', icone: <IconeCuradoria /> },
  { chave: 'voz', icone: <IconeVoz />, destaque: true, largo: true },
  { chave: 'tomografia', icone: <IconeTomografia />, largo: true },
  { chave: 'pesquisa', icone: <IconePesquisa /> },
  { chave: 'vocabulario', icone: <IconeVocabulario /> },
  { chave: 'anonimizacao', icone: <IconeAnonimizacao /> },
  { chave: 'anotacoes', icone: <IconeAnotacoes /> },
  { chave: 'segundaOpiniao', icone: <IconeSegundaOpiniao /> },
  { chave: 'banco', icone: <IconeBanco /> },
  { chave: 'auditoria', icone: <IconeAuditoria /> },
]

const CONFIANCA = ['piloto', 'lgpd', 'anonimizado', 'auditoria', 'local'] as const
const AREAS_EXPANSAO = [
  { chave: 'radiologia', cor: '#3B82F6' },
  { chave: 'anatomia', cor: '#EF4444' },
  { chave: 'biologia', cor: '#A855F7' },
  { chave: 'vida', cor: '#22C55E' },
] as const
const PILARES = ['tipos', 'perfis', 'anonimo', 'rastreio'] as const
const PASSOS = ['envio', 'anonimizacao', 'curadoria', 'ensino'] as const
const PUBLICO = ['estudante', 'professor', 'curador', 'pesquisador'] as const
const SEGURANCA = ['anonimizacao', 'perfis', 'auditoria', 'voz', 'privadas', 'naoDiagnostico'] as const

function Rotulo({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[11px] uppercase tracking-[.22em] text-teal-700 dark:text-teal-300">{children}</p>
}

// Pagina de apresentacao do RADIX IMAGO (/conheca), acessada pelo link
// "Conheca o Radix Imago" da tela de entrada - divulgacao, bancas e novos
// usuarios. 30/11/2026 (relatorio de auditoria, ponto 01): reformulada para
// transmitir profissionalismo, preservando todo o conteudo anterior:
//   - barra do topo fixa em vidro; menu da pagina em telas largas;
//   - PRIMEIRA TELA: selo, titulo, chamada, botoes, selos de confianca e a
//     galeria rolando, tudo visivel sem rolar (pedido de outubro mantido);
//   - numeros (so fatos verificaveis), como funciona (4 etapas numeradas e
//     ligadas), recursos (grade uniforme), para quem (icones no lugar de
//     emojis), piloto e expansao, seguranca, chamada final e rodape;
//   - textos corrigidos para nao prometer o que nao existe: "100%
//     anonimizado" e "Conforme a LGPD" (ainda sem RIPD/CEP) viraram
//     "anonimizacao em camadas, validada pelo curador" e "desenhado segundo
//     a LGPD"; a origem das imagens deixou de citar a UFSC;
//   - aviso de que nao se destina a diagnostico no rodape.
// Imagens da galeria: ilustrativas geradas por IA (sem dados de pacientes).
export default function ConhecaPage() {
  const t = useTranslations('Inicio')
  const tLogin = useTranslations('Login')
  const secao = 'scroll-mt-24 pt-24'
  const titulo2 = 'mt-2 max-w-2xl text-balance text-3xl font-semibold tracking-tight text-ink md:text-[2.15rem] md:leading-tight'

  return (
    <div className="min-h-screen">
      {/* barra do topo fixa, em vidro */}
      <header className="vidro sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo variante="navbar" />
          <nav aria-label={t('menu')} className="hidden items-center gap-6 text-sm lg:flex">
            {(
              [
                ['#como-funciona', t('comoFunciona.rotulo')],
                ['#recursos', t('recursosRotulo')],
                ['#para-quem', t('publico.rotulo')],
                ['#expansao', t('expansao.rotulo')],
                ['#seguranca', t('seguranca.rotulo')],
              ] as const
            ).map(([href, texto]) => (
              <a key={href} href={href} className="text-ink-3 transition-colors hover:text-ink">
                {texto}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-sm sm:gap-3">
            <SeletorIdioma />
            <Link href="/solicitar-acesso" className="hidden rounded-lg px-3 py-2 text-ink-2 transition-colors hover:text-ink sm:inline">
              {t('solicitarAcesso')}
            </Link>
            <Link href="/login" className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white shadow-lg shadow-blue-500/25 transition hover:bg-blue-500">
              {t('entrar')}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col px-4 sm:px-6">
        {/* 1. PRIMEIRA TELA: chamada + galeria rolando, sem precisar rolar */}
        <section className="flex min-h-[calc(100svh-64px)] flex-col justify-center gap-5 py-5">
          <div className="animar-entrada flex flex-col items-center text-center">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3.5 py-1 font-mono text-[11px] uppercase tracking-[.2em] text-teal-700 dark:text-teal-300">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-400" aria-hidden="true" />
              {t('selo')}
            </p>
            <h1 className="titulo-pagina text-balance text-[clamp(30px,4.2vw,54px)]! leading-[1.05]! tracking-[-0.035em]!">
              {tLogin('tituloDestaque1')}
              <span className="block text-teal-600 dark:text-teal-300">{tLogin('tituloDestaque2')}</span>
            </h1>
            <p className="texto-legivel mt-4 max-w-2xl text-balance text-base leading-relaxed text-ink-2 md:text-lg">{t('chamada')}</p>
            <div className="mt-5 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Link
                href="/solicitar-acesso"
                className="group inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 px-7 py-3 text-[15px] font-semibold text-white shadow-[0_10px_26px_-10px_rgba(37,99,235,.9)] transition hover:bg-blue-500"
              >
                {t('solicitarAcesso')}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
              <a href="#como-funciona" className="vidro inline-flex items-center justify-center rounded-full border px-6 py-3 text-[15px] font-semibold text-ink transition hover:border-teal-400/50">
                {t('verComoFunciona')}
              </a>
            </div>
            {/* selos de confianca */}
            <ul aria-label={t('destaques.rotulo')} className="mt-4 flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink-3">
              {CONFIANCA.map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5">
                  <span className="text-teal-600 dark:text-teal-300">
                    <IconeCheck />
                  </span>
                  {t(`confianca.${c}`)}
                </li>
              ))}
            </ul>
          </div>

          {/* imagens rolando: ja na primeira tela */}
          <GaleriaRolante compacta />
        </section>

        {/* 2. NUMEROS (so fatos verificaveis) */}
        <section aria-labelledby="titulo-numeros">
          <h2 id="titulo-numeros" className="sr-only">
            {t('pilares.titulo')}
          </h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {PILARES.map((p) => (
              <li key={p} className="vidro rounded-2xl border px-5 py-6">
                <p className="text-4xl font-semibold tracking-tight text-ink">{t(`pilares.itens.${p}.valor`)}</p>
                <p className="mt-1.5 text-sm leading-snug text-ink-3">{t(`pilares.itens.${p}.texto`)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 3. COMO FUNCIONA */}
        <section id="como-funciona" className={secao}>
          <Rotulo>{t('comoFunciona.rotulo')}</Rotulo>
          <h2 className={titulo2}>{t('comoFunciona.titulo')}</h2>
          <ol className="relative mt-10 grid grid-cols-1 gap-4 md:grid-cols-4">
            {/* linha que liga as etapas (telas largas) */}
            <span aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-[19px] hidden h-px bg-linear-to-r from-teal-400/50 via-teal-400/30 to-teal-400/50 md:block" />
            {PASSOS.map((passo, i) => (
              <li key={passo} className="relative flex flex-col items-start md:items-center md:text-center">
                <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full border border-teal-400/40 bg-base font-mono text-sm font-semibold text-teal-700 dark:text-teal-300">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-base font-semibold text-ink">{t(`comoFunciona.passos.${passo}.titulo`)}</h3>
                <p className="mt-1.5 max-w-[16rem] text-sm leading-relaxed text-ink-3">{t(`comoFunciona.passos.${passo}.texto`)}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* 4. RECURSOS (grade uniforme) */}
        <section id="recursos" className={secao}>
          <Rotulo>{t('recursosRotulo')}</Rotulo>
          <h2 className={titulo2}>{t('recursosTitulo')}</h2>
          <ul className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {RECURSOS.map((recurso) => (
              <li
                key={recurso.chave}
                className={`rounded-2xl border p-6 transition-colors ${recurso.largo ? 'lg:col-span-2' : ''} ${
                  recurso.destaque
                    ? 'border-blue-500/30 bg-linear-to-br from-blue-500/10 to-cyan-400/5 hover:border-blue-400/50'
                    : 'vidro hover:border-teal-400/40'
                }`}
              >
                <div
                  className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${
                    recurso.destaque
                      ? 'bg-linear-to-br from-blue-500 to-cyan-400 text-white shadow-lg shadow-blue-500/30'
                      : 'bg-blue-500/10 text-blue-700 dark:bg-white/10 dark:text-blue-300'
                  }`}
                  aria-hidden="true"
                >
                  {recurso.icone}
                </div>
                <h3 className="text-base font-semibold text-ink">{t(`recursos.${recurso.chave}.titulo`)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-3">{t(`recursos.${recurso.chave}.descricao`)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 5. PARA QUEM */}
        <section id="para-quem" className={secao}>
          <Rotulo>{t('publico.rotulo')}</Rotulo>
          <h2 className={titulo2}>{t('publico.titulo')}</h2>
          <ul className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PUBLICO.map((p) => (
              <li key={p} className="vidro rounded-2xl border p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300">
                  <IconePessoa tipo={p} />
                </span>
                <h3 className="mt-4 text-base font-semibold text-ink">{t(`publico.itens.${p}.titulo`)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-3">{t(`publico.itens.${p}.texto`)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 6. PILOTO (ODONTOLOGIA) E EXPANSAO PARA OUTRAS AREAS */}
        <section id="expansao" className={secao}>
          <Rotulo>{t('expansao.rotulo')}</Rotulo>
          <h2 className={titulo2}>{t('expansao.titulo')}</h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">{t('expansao.texto')}</p>
          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-[1.1fr_1.6fr]">
            {/* agora: piloto */}
            <div className="relative overflow-hidden rounded-2xl border border-orange-400/40 bg-linear-to-br from-orange-500/15 to-amber-400/5 p-6">
              <span className="inline-flex items-center gap-2 rounded-full bg-orange-500/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" aria-hidden="true" />
                {t('expansao.agora')}
              </span>
              <h3 className="mt-4 flex items-center gap-2 text-2xl font-semibold text-ink">
                <span className="text-orange-600 dark:text-orange-300">
                  <IconeDente />
                </span>
                {t('expansao.piloto.titulo')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{t('expansao.piloto.texto')}</p>
            </div>
            {/* depois: expansao */}
            <div className="vidro rounded-2xl border p-6">
              <span className="inline-flex items-center gap-2 rounded-full bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                {t('expansao.depois')}
              </span>
              <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {AREAS_EXPANSAO.map((a) => (
                  <li key={a.chave} className="flex items-center gap-2.5 rounded-xl border border-dashed border-[rgba(15,23,42,.15)] px-3 py-2.5 text-sm text-ink-2 dark:border-white/15">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: a.cor }} aria-hidden="true" />
                    {t(`expansao.areas.${a.chave}`)}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-ink-3">{t('expansao.nota')}</p>
            </div>
          </div>
        </section>

        {/* 7. SEGURANCA E PRIVACIDADE */}
        <section id="seguranca" className={secao}>
          <div className="vidro grid grid-cols-1 gap-8 rounded-3xl border p-8 md:grid-cols-[1fr_1.4fr] md:p-10">
            <div>
              <Rotulo>{t('seguranca.rotulo')}</Rotulo>
              <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight text-ink">{t('seguranca.titulo')}</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-3">{t('seguranca.texto')}</p>
            </div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SEGURANCA.map((s) => (
                <li key={s} className="flex items-start gap-2.5 text-sm leading-snug text-ink-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300">
                    <IconeCheck />
                  </span>
                  {t(`seguranca.itens.${s}`)}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 8. CHAMADA FINAL */}
        <section className="pb-16 pt-24">
          <div className="relative overflow-hidden rounded-3xl border border-blue-500/30 bg-linear-to-br from-blue-600/20 via-cyan-500/10 to-teal-500/10 px-6 py-12 text-center sm:px-8">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-ink">{t('ctaFinal.titulo')}</h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-2">{t('ctaFinal.texto')}</p>
            <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link href="/solicitar-acesso" className="rounded-full bg-blue-600 px-7 py-3 text-[15px] font-semibold text-white shadow-lg shadow-blue-500/25 transition hover:bg-blue-500">
                {t('ctaFinal.botao')}
              </Link>
              <Link href="/login" className="vidro rounded-full border px-6 py-3 text-[15px] font-semibold text-ink transition hover:border-teal-400/50">
                {t('entrar')}
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 9. RODAPE INSTITUCIONAL */}
      <footer className="border-t border-white/10">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-6 py-8 text-center text-xs text-slate-500">
          <Logo variante="footer" />
          <p className="max-w-2xl">{t('rodapeInstitucional')}</p>
          <p className="max-w-2xl">{t('naoDiagnostico')}</p>
          <p>{tLogin('avisoIA')}</p>
        </div>
      </footer>
    </div>
  )
}
