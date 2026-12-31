'use client'

/**
 * SEGMENTAR NOS MESMOS QUADROS (RDX-040): no modo Segmentar da nova tela, a pintura
 * e feita por cima dos quadros axial, sagital e coronal da Estacao, sem abrir outra
 * tela. A imagem de baixo e a do proprio motor: o corte, o zoom e o brilho sao os
 * que a pessoa ja estava vendo. Cada quadro recebe um pintor (o mesmo da Curadoria),
 * e os controles do quadro em uso ficam no painel da direita.
 *
 * O botao esquerdo pinta. A roda, o botao direito, o do meio e os controles do
 * quadro continuam da Estacao.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import type { Cena, Encaixe, Plano, Plano2d } from '../../lib/estacao/cena'
import type { GeometriaTomografia } from '../../lib/tomografia'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import { useComumDaPintura, type Comum, type DenteRapido, type Sementes3d } from '../../lib/pinturaNoQuadro'
import { useDenteRapido } from './useDenteRapido'
import { useSementes3d } from './useSementes3d'
import PintorSegmentacao from '../segmentacao/PintorSegmentacao'
import TintaDePassagem from '../segmentacao/TintaDePassagem'

const API = process.env.NEXT_PUBLIC_API_URL
/** passando os cortes depressa, so o corte em que a pessoa para e carregado; ate la, a TintaDePassagem */
const PAUSA_NO_CORTE_MS = 200
/** quadro mais estreito que isto, em pontos da tela, e o do celular */
const QUADRO_ESTREITO = 300
const PLANOS_DE_PINTAR: Plano2d[] = ['axial', 'sagital', 'coronal']
const SEM_DENTES: number[] = []

const igual = (a: Encaixe | null, b: Encaixe | null) => a === b || (!!a && !!b && (['origem', 'x', 'y'] as const).every((k) => a[k].every((v, i) => Math.abs(v - b[k][i]) < 0.01)))

interface DoQuadro {
  plano: Plano2d
  elemento: HTMLDivElement
  cena: () => Cena | null
  /** o corte na tela, contado a partir de 1 */
  corte: number | undefined
  /** o botao esquerdo pinta? senao, e da ferramenta da Estacao */
  pincel: boolean
  aoPegarPincel: () => void
  aoAtivar: (p: Plano2d) => void
  painel: HTMLElement | null
  comum: Comum
  sementes3d: Sementes3d | undefined
  dente: DenteRapido | undefined
  mostra: Record<Plano2d, Plano2d> | undefined
  temTeclado: () => boolean
  curationId: number
  refId: number
  podePublicar: boolean
  podeVolumetria: boolean
  aoCalibrar?: () => void
}

function CamadaDoQuadro({ plano, elemento, cena, corte, pincel, aoPegarPincel, aoAtivar, painel, comum, sementes3d, dente, mostra, temTeclado, curationId, refId, podePublicar, podeVolumetria, aoCalibrar }: DoQuadro) {
  const t = useTranslations('Segmentacao')
  const camada = useRef<HTMLDivElement>(null)
  const ocupado = useRef(false)
  const semTintaDesde = useRef<number | null>(null)
  const [encaixe, setEncaixe] = useState<Encaixe | null>(() => cena()?.encaixeDoCorte?.(plano) ?? null)
  const [corteParado, setCorteParado] = useState(corte)

  // O motor desenha o corte novo antes de a tela terminar de trocar a tinta: nesse instante, a do corte de antes
  // ficava sobre a imagem errada (RDX-231). Some na hora, e volta com o corte certo
  const soDesteCorte = useRef(() => {})
  soDesteCorte.current = () => {
    const naImagem = cena()?.corteNaImagem?.(plano) ?? null
    if (camada.current) camada.current.style.opacity = naImagem !== null && corte !== undefined && naImagem !== corte ? '0' : ''
  }
  useLayoutEffect(() => soDesteCorte.current())

  // as pinturas deste plano, ja abertas: a do corte seguinte, ou de um salto, aparece junto com a imagem
  const { todasTc } = comum.valores
  useEffect(() => comum.mascaras.adiantar((todasTc ?? []).filter((s) => s.plano === plano && s.pixels !== 0).map((s) => s.mascara)), [comum.mascaras, todasTc, plano])

  // a camada acompanha a imagem: cada vez que o motor desenha, confere onde ela ficou
  useEffect(() => {
    const conferir = () => {
      const novo = cena()?.encaixeDoCorte?.(plano) ?? null
      soDesteCorte.current()
      setEncaixe((atual) => (igual(atual, novo) ? atual : novo))
    }
    conferir()
    elemento.addEventListener('CORNERSTONE_IMAGE_RENDERED', conferir)
    return () => elemento.removeEventListener('CORNERSTONE_IMAGE_RENDERED', conferir)
  }, [elemento, plano, cena])

  useEffect(() => {
    if (corte === corteParado) return
    const hora = setTimeout(() => setCorteParado(corte), PAUSA_NO_CORTE_MS)
    return () => clearTimeout(hora)
  }, [corte, corteParado])

  // O motor ouve o mouse no elemento do quadro, que esta em volta desta camada.
  // Com o pincel, o clique esquerdo e o duplo clique param aqui.
  useEffect(() => {
    const el = camada.current
    if (!el || !pincel) return
    const parar = (ev: Event) => ev.stopPropagation()
    const pararEsquerdo = (ev: MouseEvent) => { if (ev.button === 0) ev.stopPropagation() }
    const naRoda = (ev: WheelEvent) => {
      if (!ocupado.current) return
      ev.preventDefault() // no meio do traco, o corte e o zoom nao mudam
      ev.stopPropagation()
    }
    el.addEventListener('mousedown', pararEsquerdo)
    el.addEventListener('dblclick', parar)
    el.addEventListener('touchstart', parar, { passive: true })
    el.addEventListener('wheel', naRoda, { passive: false })
    return () => {
      ocupado.current = false
      el.removeEventListener('mousedown', pararEsquerdo)
      el.removeEventListener('dblclick', parar)
      el.removeEventListener('touchstart', parar)
      el.removeEventListener('wheel', naRoda)
    }
  }, [pincel])

  const mover = useCallback((dx: number, dy: number) => cena()?.moverArrastando(plano, dx, dy), [cena, plano])
  const zoom = useCallback((fator: number | null) => { if (fator === null) cena()?.restaurarZoom(); else cena()?.zoomPasso(plano, fator) }, [cena, plano])
  /** o aviso do clique fica na outra metade do quadro, para nao cobrir o ponto; em quadro de celular, so a primeira frase (RDX-298) */
  const [clique, setClique] = useState({ noAlto: false, estreito: false })
  // embaixo, no quadro inclinado, fica a faixa que explica por que ele nao aceita a pintura
  const embaixo = clique.noAlto && !!encaixe
  const lugarDoAviso = clique.estreito ? (embaixo ? 'bottom-1' : 'top-1') : embaixo ? 'bottom-10' : 'top-14'
  const noCorte = corte === corteParado
  return createPortal(
    // o clique nesta camada nao chega ao quadro pelo React (ela e um portal): avisa daqui
    // clique fora da area de pintar: a imagem do corte novo ainda nao chegou (RDX-298)
    <div ref={camada} onPointerDown={(ev) => { aoAtivar(plano); const r = ev.currentTarget.getBoundingClientRect(); setClique({ noAlto: ev.clientY < r.top + r.height / 2, estreito: r.width < QUADRO_ESTREITO }); if (ev.button === 0 && !(ev.target as Element).closest('[data-pintura], button')) dente?.recusar(plano, 'trocandoCorte') }} data-quadro-pintura={plano} data-corte={noCorte ? corteParado : undefined} className={`absolute inset-0 z-[2] ${pincel ? '' : 'pointer-events-none'}`}>
      {corteParado !== undefined && (
        <PintorSegmentacao
          key={`${plano}:${corteParado}`}
          curationId={curationId}
          orthancReferenceId={refId}
          dentesFicha={SEM_DENTES}
          urlImagem={`${API}/reconstrucao/${refId}/plano.png?plano=${plano}&indice=${corteParado - 1}`}
          corteTc={{ plano, corte: corteParado - 1 }}
          pessoal
          podePublicar={podePublicar}
          podeVolumetria={podeVolumetria}
          aoCalibrar={aoCalibrar}
          mostrarReslice={podeVolumetria}
          medindo={!pincel}
          aoEscolherFerramenta={aoPegarPincel}
          quadro={{ encaixe: noCorte ? encaixe : null, trocando: !noCorte, semTintaDesde, painel, comum, sementes3d, dente, mostra, temTeclado, ocupado, mover, zoom }}
        />
      )}
      {!noCorte && corte !== undefined && (
        <TintaDePassagem curationId={curationId} plano={plano} corte={corte - 1} encaixe={encaixe} comum={comum} comSecoes={podeVolumetria} semTintaDesde={semTintaDesde} />
      )}
      {/* no quadro de celular inclinado, a faixa ja diz o mesmo e ocupa o quadro */}
      {dente?.recusa?.plano === plano && !(clique.estreito && !encaixe && noCorte && painel) && (
        <p role="alert" className={`[text-shadow:none] pointer-events-none absolute inset-x-0 ${lugarDoAviso} z-10 mx-auto w-fit ${clique.estreito ? 'max-w-[94%] px-2 py-1 text-[11px] leading-tight' : 'max-w-[80%] px-3 py-1.5 text-xs'} rounded-lg bg-amber-300 text-center font-semibold text-slate-950 shadow-lg`} data-recusa-do-dente>{clique.estreito ? dente.recusa.texto.split(/(?<=\.) /)[0] : dente.recusa.texto}</p>
      )}
      {!encaixe && painel && (
        <p role="status" className="pointer-events-none absolute inset-x-0 bottom-9 z-10 mx-auto w-fit max-w-[80%] rounded-lg bg-black/75 px-3 py-1 text-center text-xs text-white">{t('quadros.inclinado')}</p>
      )}
    </div>,
    elemento,
  )
}

export default function PinturaNosQuadros({ ligada, serie, refId, curationId, elementos, visiveis, cortes, ativo, cena, mostra, espesso, pincel, aoPegarPincel, aoAtivar, temTeclado, podePublicar, podeVolumetria, aoCalibrar, telaSeparada }: {
  /** false guarda a ferramenta e a estrutura escolhida, sem desenhar nada */
  ligada: boolean
  serie: string | null
  refId: number
  curationId: number
  elementos: Record<Plano, RefObject<HTMLDivElement | null>>
  visiveis: Plano2d[]
  cortes: Partial<Record<Plano, number>>
  ativo: Plano
  cena: () => Cena | null
  /** o plano que cada quadro mostra */
  mostra?: Record<Plano2d, Plano2d>
  /** o quadro mostra varios cortes somados */
  espesso: boolean
  pincel: boolean
  aoPegarPincel: () => void
  /** a pessoa clicou neste quadro: ele passa a ser o quadro em uso */
  aoAtivar: (p: Plano2d) => void
  temTeclado: () => boolean
  podePublicar: boolean
  podeVolumetria: boolean
  aoCalibrar?: () => void
  /** a tela propria da Pintura, para quando nao da para pintar nos quadros */
  telaSeparada: ReactNode
}) {
  const t = useTranslations('Segmentacao')
  const comum = useComumDaPintura()
  const daSemente = useSementes3d({ cena, curationId, comum })
  const dente = useDenteRapido({ cena, curationId, comum, mostra, aoCalibrar, aoPegarPincel })
  // qualquer uma das duas gravando varios cortes para a pintura
  const sementes3d = { ...daSemente, gravando: daSemente.gravando || dente.gravando }
  const [painel, setPainel] = useState<HTMLElement | null>(null)
  const [geo, setGeo] = useState<Pick<GeometriaTomografia, 'serie_uid'> | 'falhou' | null>(null)
  const ultimo = useRef<Plano2d>('axial')
  if (ativo !== 'tresD') ultimo.current = ativo
  const [vez, setVez] = useState(0)

  // a pintura vale para a serie que o servidor le; na de outra, o corte seria outro
  useEffect(() => {
    if (!ligada) return
    let vivo = true
    setGeo(null)
    fetchOuNulo(`${API}/reconstrucao/${refId}/geometria`, { credentials: 'include' })
      .then(async (r) => vivo && setGeo(r?.ok ? await r.json() : 'falhou'))
      .catch(() => vivo && setGeo('falhou'))
    return () => { vivo = false }
  }, [refId, ligada, vez])

  const noComando = useMemo(() => (visiveis.includes(ultimo.current) ? ultimo.current : visiveis[0]), [visiveis, ativo]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ligada) return null
  if (geo === null) return <p className="p-3 text-xs text-slate-300">{t('carregando')}</p>
  if (geo === 'falhou' || geo.serie_uid !== serie) {
    return (
      <div className="space-y-2 p-3 text-xs text-slate-300">
        <p role="status">{t(geo === 'falhou' ? 'quadros.falhou' : 'quadros.outraSerie')}</p>
        {geo === 'falhou' && <button type="button" onClick={() => setVez((v) => v + 1)} className="mr-2 underline">{t('pendente.tentar')}</button>}
        {telaSeparada}
      </div>
    )
  }
  // `dark`: a Estacao e sempre escura, mesmo com o Radix no tema claro
  return (
    <div className="dark wrap-anywhere p-2">
      {visiveis.length === 0 && <p role="status" className="text-xs text-slate-300">{t('quadros.semPlano')}</p>}
      {espesso && <p role="note" className="mb-2 rounded-lg border border-amber-300/40 bg-amber-300/10 px-2 py-1 text-[11px] text-amber-100">{t('quadros.espesso')}</p>}
      <div ref={setPainel} data-painel-pintura />
      {podeVolumetria && dente.janela}
      {PLANOS_DE_PINTAR.filter((p) => visiveis.includes(p)).map((p) => {
        const elemento = elementos[p].current
        return elemento && (
          <CamadaDoQuadro key={p} plano={p} elemento={elemento} cena={cena} corte={cortes[p]} pincel={pincel} aoPegarPincel={aoPegarPincel} aoAtivar={aoAtivar}
            painel={p === noComando ? painel : null} comum={comum} sementes3d={podeVolumetria ? sementes3d : undefined} dente={podeVolumetria ? dente : undefined} mostra={mostra} temTeclado={temTeclado}
            curationId={curationId} refId={refId} podePublicar={podePublicar} podeVolumetria={podeVolumetria} aoCalibrar={aoCalibrar} />
        )
      })}
    </div>
  )
}
