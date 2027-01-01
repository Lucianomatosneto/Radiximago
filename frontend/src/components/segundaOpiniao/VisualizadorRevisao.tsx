'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Marcacao } from '../../lib/marcacoes'
import { textoMarcacao } from '../../lib/descricaoCuradoria'
import VisualizadorNativo2D from '../visualizador/VisualizadorNativo2D'
import type { ViewerInfo } from './tipos'

function origemDe(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

function estudoDe(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).searchParams.get('StudyInstanceUIDs')?.split(',')[0] ?? null
  } catch {
    return null
  }
}

const AVISO = 'pointer-events-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-sm'
const Alfinete = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z" />
    <circle cx="12" cy="11" r="2" />
  </svg>
)

// O OHIF com TODAS as ferramentas dele (medir, zoom, janela, girar...),
// sem a coluna "Studies" (radixRecolherEstudos=1 - ver
// ohif/app-config.template.js). As marcacoes do curador sao desenhadas DENTRO
// do OHIF (mesma mensagem usada no visualizador da Pesquisa) e acompanham
// zoom e arraste; o botao no canto liga/desliga (aparece SEMPRE - pedido do
// video, 22/11/2026). As marcacoes SUGERIDAS pelo revisor vao junto, com
// sugerida: true - o OHIF as desenha tracejadas em rosa - e nao somem quando
// as do curador sao escondidas.
export default function VisualizadorRevisao({
  carregando,
  viewerInfo,
  marcacoes,
  mostrarMarcacoes,
  onAlternarMarcacoes,
  marcacoesSugeridas = [],
  aguardandoParecer = false,
}: {
  carregando: boolean
  viewerInfo: ViewerInfo | null
  marcacoes: Marcacao[]
  mostrarMarcacoes: boolean
  onAlternarMarcacoes: () => void
  marcacoesSugeridas?: Marcacao[]
  /** o pedido ainda espera o parecer de alguem */
  aguardandoParecer?: boolean
}) {
  const t = useTranslations('SegundaOpiniao.visualizador')
  const tDescricao = useTranslations('DescricaoCuradoria')
  const tToggle = useTranslations('Curadoria.visualizador')
  const ohifRef = useRef<HTMLIFrameElement>(null)
  const url = viewerInfo?.abrivel ? viewerInfo.viewer_url : null
  const urlOhif = url ? `${url}${url.includes('?') ? '&' : '?'}radixRecolherEstudos=1` : null
  const origem = origemDe(url)
  const estudo = estudoDe(url)
  // alternador: visor 2D nativo (padrao) x OHIF. Se o nativo nao abrir, o erro
  // oferece "Ver no OHIF" (aoVerNoOhif) e o alternador tambem troca a qualquer hora.
  const [nativo, setNativo] = useState(true)
  const podeNativo = !!estudo

  const enviarRef = useRef<() => void>(() => {})
  enviarRef.current = () => {
    const janela = ohifRef.current?.contentWindow
    if (!janela || !origem || !estudo) return
    const lista = [
      ...(mostrarMarcacoes
        ? marcacoes.map((m, i) => ({ ...m, texto: `${tDescricao('marcacaoN', { numero: i + 1 })}: ${textoMarcacao(m)}` }))
        : []),
      ...marcacoesSugeridas.map((m, i) => ({
        ...m,
        sugerida: true,
        texto: `${t('sugestaoN', { numero: i + 1 })}: ${textoMarcacao(m)}`,
      })),
    ]
    janela.postMessage(
      {
        tipo: 'radix-marcacoes',
        estudos: { [estudo]: lista },
        visiveis: lista.length ? [estudo] : [],
        foco: null,
        holofote: false,
        espacoDireita: 0,
      },
      origem
    )
  }
  useEffect(() => {
    enviarRef.current()
  })
  useEffect(() => {
    if (!origem) return
    function aoReceber(ev: MessageEvent) {
      if (ev.origin !== origem) return
      const d = ev.data as { tipo?: unknown } | null
      if (d && d.tipo === 'radix-ohif-pronto') enviarRef.current()
    }
    window.addEventListener('message', aoReceber)
    return () => window.removeEventListener('message', aoReceber)
  }, [origem])

  return (
    // tela-estacao: o quadro e preto nos dois temas; no claro, os textos saiam escuros sobre ele (RDX-259)
    <div className="tela-estacao relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-base-border bg-black">
      <div className="relative min-h-0 flex-1">
        {carregando ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">{t('carregando')}</div>
        ) : nativo && podeNativo ? (
          <VisualizadorNativo2D
            key={`nativo-${estudo}`}
            estudo={estudo!}
            serie={null}
            marcacoes={marcacoes}
            marcacoesSugeridas={marcacoesSugeridas}
            mostrarMarcacoes={mostrarMarcacoes}
            aoVerNoOhif={() => setNativo(false)}
          />
        ) : urlOhif ? (
          <iframe ref={ohifRef} key={urlOhif} src={urlOhif} referrerPolicy="origin" title={t('titulo')} className="h-full w-full border-0" />
        ) : viewerInfo?.codigo === 'imagem_retirada' ? (
          // sem "Tentar de novo" nem OHIF: tentar outra vez nao muda nada (RDX-318)
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-slate-200">
            <p className="font-semibold">{t('retirada')}</p>
            {aguardandoParecer && <p className="max-w-md text-slate-300">{t('retiradaPedido')}</p>}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-400">
            {viewerInfo?.motivo ?? t('indisponivel')}
          </div>
        )}
      </div>

      {/* tudo embaixo, numa faixa que quebra a linha: em cima ficam as ferramentas da imagem, que o
          botao do OHIF e a legenda cobriam (RDX-266). Em tela pequena, fora da imagem */}
      <div className="flex flex-wrap items-center gap-2 p-3 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0 lg:z-10">
        {urlOhif && marcacoes.length === 0 && (
          <p className={`${AVISO} border-white/30 bg-black/60 text-slate-200`}>
            <Alfinete />
            {t('semMarcacoesCurador')}
          </p>
        )}
        {urlOhif && marcacoes.length > 0 && (
          <button
            type="button"
            onClick={onAlternarMarcacoes}
            aria-pressed={mostrarMarcacoes}
            className={`${AVISO} transition ${
              mostrarMarcacoes
                ? 'border-amber-300 bg-amber-300/20 text-amber-100'
                : 'border-white/30 bg-black/60 text-slate-200 hover:border-amber-300/70'
            }`}
          >
            <Alfinete />
            {t(mostrarMarcacoes ? 'esconderMarcacoes' : 'mostrarMarcacoes', { total: marcacoes.length })}
          </button>
        )}
        {urlOhif && marcacoesSugeridas.length > 0 && (
          <p className={`${AVISO} border-pink-400 bg-black/70 text-pink-200`}>
            <span aria-hidden="true" className="inline-block w-5 border-t-2 border-dashed border-pink-400" />
            {t('legendaSugeridas', { total: marcacoesSugeridas.length })}
          </p>
        )}
        {podeNativo && !carregando && (
          <button
            type="button"
            onClick={() => setNativo((v) => !v)}
            aria-pressed={nativo}
            title={nativo ? tToggle('usarOhif') : tToggle('usarNativo')}
            className={`${AVISO} transition ${
              nativo ? 'border-sky-400 bg-sky-700 text-white' : 'border-sky-400/60 bg-black/70 text-sky-200 hover:bg-black/90'
            }`}
          >
            {nativo ? tToggle('ohifRotulo') : tToggle('nativoRotulo')}
            {!nativo && <span className="rounded-sm bg-sky-400/30 px-1 text-[10px] uppercase">{tToggle('beta')}</span>}
          </button>
        )}
      </div>
    </div>
  )
}
