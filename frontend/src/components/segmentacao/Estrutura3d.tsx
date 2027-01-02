'use client'

/**
 * ESTRUTURA PINTADA EM 3D (Documento Mestre, Parte 5.3 - 05/12/2026).
 *
 * Abre em tela inteira (visual grafite/vidro da Estacao) a superficie 3D da
 * estrutura pintada nos cortes da tomografia (ex.: "Dente 36"):
 *  - girar (arrastar), aproximar/afastar (roda), deslocar (botao do meio);
 *  - vistas prontas, opacidade, superficie suavizada ou "em blocos" (voxel);
 *  - preencher os cortes nao pintados entre dois cortes axiais proximos
 *    (so para o 3D; a pintura do curador nao muda);
 *  - "Atualizar" depois de refinar a pintura nos cortes;
 *  - salvar o resultado: STL (em mm, no sistema do proprio exame - encaixa
 *    na tomografia original) e foto PNG.
 * Uso educacional: nao e planejamento clinico.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent as CliqueDoReact } from 'react'
import { createPortal } from 'react-dom'
import { useLugarDaJanela } from '../useLugarDaJanela'
import { useFormatter, useTranslations } from 'next-intl'
import { Box, Camera, Download, RefreshCw, X } from 'lucide-react'
import { BRANCO_DO_DENTE, buscarEstrutura3d, desempacotarVoxels, ehDente, nomeArquivo3d, type Estrutura3d as Dados3d } from '../../lib/segmentacao3d'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { desempacotarTons, mapaDeDensidade, porcentagem, REFERENCIA_MINIMA } from '../../lib/densidade3d'
import type { Cena3dEstrutura, LeituraNo3d, Vista3d } from './cena3dEstrutura'
import { CortesNoPonto } from './CortesNoPonto'
import { CortesDoPedaco } from './CortesDoPedaco'
import { escalaEstranha } from '../../lib/escalaDoDente'
import ProcurarTintaFora, { type MudarTinta, type PedacoEscolhido } from './ProcurarTintaFora'
import { fotoComLegenda, LegendaDaDensidade } from './LegendaDaDensidade'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, FOCO, FUNDO, VIDRO } from '../estacao/estilo'

const CLIQUE_DUPLO_MS = 500
/** ate aqui, em pontos da tela, apertar e soltar e toque, e nao giro */
const TOQUE_PX = 5
const GIRO_DO_TECLADO: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }
const MODOS = ['superficie', 'densidade', 'transparente'] as const
type ModoDo3d = (typeof MODOS)[number]
const VISTAS: Vista3d[] = ['frente', 'tras', 'direita', 'esquerda', 'cima', 'baixo']

function baixar(url: string, nome: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export default function Estrutura3d({ curationId, nome, onFechar, pessoal = false, aoCalibrar, mudarTinta }: { curationId: number; nome: string; onFechar: () => void; pessoal?: boolean; aoCalibrar?: () => void
  /** quem abriu a janela pinta esta estrutura, e sabe gravar com a pintura parada (RDX-364) */
  mudarTinta?: MudarTinta }) {
  const t = useTranslations('Segmentacao.tres')
  const lugar = useLugarDaJanela()
  const formato = useFormatter()
  const comEscala = useMarcaDeEscala()
  const areaRef = useRef<HTMLDivElement>(null)
  const janelaRef = useRef<HTMLDivElement>(null)
  const cenaRef = useRef<Cena3dEstrutura | null>(null)
  const [pronta, setPronta] = useState(false)
  const [dados, setDados] = useState<Dados3d | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  /** a placa de video parou: nada mais e desenhado ate abrir a janela de novo */
  const [semPlaca, setSemPlaca] = useState(false)
  const [interpolar, setInterpolar] = useState(true)
  const [suavizar, setSuavizar] = useState(true)
  const [opacidade, setOpacidade] = useState(1)
  /** RDX-179: null = a de abrir (dente, branco; o resto, a cor da pintura) */
  const [corEscolhida, setCor] = useState<string | null>(null)
  const [triangulos, setTriangulos] = useState(0)
  const [tamanhoMm, setTamanhoMm] = useState<[number, number, number] | null>(null)
  const [versao, setVersao] = useState(0)
  /** RDX-173: STL de exame nao calibrado so sai depois de a pessoa ver o tamanho */
  const [avisando, setAvisando] = useState(false)
  const avisoRef = useRef<HTMLDivElement>(null)
  const botaoStl = useRef<HTMLButtonElement>(null)
  const avisava = useRef(false)
  // a Estacao tambem ouve o Esc e redesenha: trocar o ouvinte no meio da tecla perdia o Esc
  const aoEsc = useRef(() => {})
  const [baixado, setBaixado] = useState('')
  // RDX-362: densidade na superficie. Abre desligada; os tons so sao pedidos quando a pessoa liga
  const [modo, setModo] = useState<ModoDo3d>('superficie')
  const comMapa = modo !== 'superficie'
  const estavaPorDentro = useRef(false)
  const [comTons, setComTons] = useState(false)
  const [laranja, setLaranja] = useState(true)
  const [erroDosTons, setErroDosTons] = useState('')
  const [leitura, setLeitura] = useState<LeituraNo3d | 'vazio' | null>(null)
  const apertou = useRef<[number, number] | null>(null)
  const irAosCortes = useContext(CortesNoPonto)
  const mapa = useMemo(() => {
    if (!dados?.tons) return null
    const [x, y, z] = dados.dimensoes
    return mapaDeDensidade(desempacotarVoxels(dados.dados, x * y * z), desempacotarTons(dados.tons), dados.dimensoes, dados.espacamento_mm, dados.origem_mm)
  }, [dados])
  /** RDX-364: o pedaco apontado que esta em destaque */
  const [pedaco, setPedaco] = useState<PedacoEscolhido | null>(null)
  useEffect(() => { if (pedaco) setModo('superficie') }, [pedaco])
  const calibrado = dados?.calibrado
  const comparavel = !!mapa && mapa.referencia >= REFERENCIA_MINIMA
  const pintada = modo === 'densidade' && comparavel
  const porDentro = modo === 'transparente' && comparavel
  const ponto = leitura && leitura !== 'vazio' ? leitura.ponto : null
  const podeIr = !!irAosCortes && !!dados?.grade_paciente_mm
  /** os cortes estao por baixo desta janela: vao ao ponto lido quando ela fecha */
  const fechar = () => {
    if (ponto && dados && podeIr) {
      const grade = dados.grade_paciente_mm!
      irAosCortes!({
        paciente: [ponto[0] + grade[0], ponto[1] + grade[1], ponto[2] + grade[2]],
        voxel: [0, 1, 2].map((i) => Math.max(0, Math.round(ponto[i] / dados.espacamento_mm[i]))) as [number, number, number],
      })
    }
    onFechar()
  }
  aoEsc.current = () => (avisando ? setAvisando(false) : fechar())

  const ler = (x: number, y: number) => setLeitura(cenaRef.current?.ler(x, y) ?? 'vazio')
  const aoTeclarNaArea = useRef((_e: KeyboardEvent) => {})
  aoTeclarNaArea.current = (e) => {
    if (document.activeElement !== areaRef.current?.parentElement || e.ctrlKey || e.metaKey || e.altKey) return
    const giro = GIRO_DO_TECLADO[e.key]
    if (giro) cenaRef.current?.girar(...giro)
    else if ((e.key === 'Enter' || e.key === ' ') && comMapa && mapa) ler(0.5, 0.5)
    else return
    e.preventDefault()
  }

  // cena: carregada so no navegador (vtk.js usa WebGL)
  useEffect(() => {
    let vivo = true
    void import('./cena3dEstrutura')
      .then(({ criarCena3dEstrutura }) => {
        if (!vivo || !areaRef.current) return
        cenaRef.current = criarCena3dEstrutura(areaRef.current, () => { setModo('superficie'); setSemPlaca(true) })
        setPronta(true)
      })
      .catch(() => vivo && setErro(t('erroCena')))
    const aoRedimensionar = () => cenaRef.current?.redimensionar()
    window.addEventListener('resize', aoRedimensionar)
    return () => {
      vivo = false
      window.removeEventListener('resize', aoRedimensionar)
      cenaRef.current?.destruir()
      cenaRef.current = null
    }
  }, [t])

  // dados: de novo ao ligar/desligar o preenchimento ou ao "Atualizar"
  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    buscarEstrutura3d(curationId, nome, interpolar, pessoal, comTons)
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => {
        if (!vivo) return
        if (!comTons) return setErro(e.message)
        // o 3D comum continua: so a densidade nao veio
        setErroDosTons(t('densidade.erro', { motivo: e.message }))
        setModo('superficie')
        setComTons(false)
      })
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
  }, [curationId, nome, interpolar, versao, pessoal, comTons, t])

  const cor = corEscolhida ?? (dados && ehDente(dados) ? BRANCO_DO_DENTE : dados?.cor ?? BRANCO_DO_DENTE)
  // antes da superficie, e separado dela: trocar a cor nao remonta o 3D
  useEffect(() => { if (dados) cenaRef.current?.cor(cor) }, [cor, dados, pronta])

  // antes da superficie: ela ja nasce com a cor certa. Os tons vao em todo modo: a leitura do ponto precisa deles
  useEffect(() => { cenaRef.current?.densidade(mapa, pintada, laranja) }, [pintada, mapa, laranja, pronta])

  useEffect(() => {
    if (!pronta || !dados || !cenaRef.current) return
    setLeitura(null)
    const { triangulos: n, tamanhoMm: tamanho } = cenaRef.current.mostrar(dados, { suavizar })
    setTriangulos(n)
    setTamanhoMm(tamanho)
    setBaixado('') // o arquivo que saiu ja nao e o que esta na tela
  }, [pronta, dados, suavizar])

  useEffect(() => {
    if (!pronta || (!porDentro && !estavaPorDentro.current)) return
    estavaPorDentro.current = porDentro
    if (cenaRef.current?.porDentro(porDentro ? mapa : null) !== false) return
    estavaPorDentro.current = false
    setModo('superficie')
    setErroDosTons(t('densidade.lento'))
  }, [pronta, porDentro, mapa, t])

  const destacava = useRef(false)
  useEffect(() => {
    if (!pronta || (!pedaco && !destacava.current)) return
    destacava.current = !!pedaco
    cenaRef.current?.destacar(pedaco?.no3d ?? null)
  }, [pronta, pedaco])

  useEffect(() => {
    cenaRef.current?.opacidade(opacidade)
  }, [opacidade, pronta])

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      // as teclas sao desta janela: a Estacao, por baixo, trocava de ferramenta (o Esc a levava
      // para "Linhas"). O que o navegador faz com elas (Tab, setas do controle) continua
      e.stopPropagation()
      if (e.key === 'Escape') aoEsc.current()
      else aoTeclarNaArea.current(e)
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [])

  // o foco vem para a janela e, ao fechar, volta para onde estava
  const temLugar = !!lugar
  useEffect(() => {
    if (!temLugar) return
    const antes = document.activeElement as HTMLElement | null
    janelaRef.current?.focus()
    return () => { if (antes?.isConnected) antes.focus() }
  }, [temLugar])

  // o aviso fica no fim do painel, que rola; ao sair dele, o foco volta ao botao
  useEffect(() => {
    if (avisando) avisoRef.current?.focus()
    else if (avisava.current) botaoStl.current?.focus()
    avisava.current = avisando
  }, [avisando])

  const salvarStl = useCallback(() => {
    setAvisando(false)
    const blob = cenaRef.current?.stl()
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const arquivo = nomeArquivo3d(nome, curationId, 'stl', calibrado)
    baixar(url, arquivo)
    setBaixado(arquivo)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, [nome, curationId, calibrado])

  const salvarFoto = useCallback(async () => {
    const png = await cenaRef.current?.foto()
    if (!png) return
    const pronto = pintada || porDentro ? await fotoComLegenda(png, porDentro ? 'transparente' : 'densidade', laranja, { menos: t('densidade.menos'), mais: t('densidade.mais'), aviso: t('densidade.avisoDaFoto') }) : png
    baixar(pronto, nomeArquivo3d(nome, curationId, 'png'))
  }, [nome, curationId, pintada, porDentro, laranja, t])

  const mm = (n: number) => formato.number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const tamanho = tamanhoMm && t('tamanho', { x: mm(tamanhoMm[0]), y: mm(tamanhoMm[1]), z: mm(tamanhoMm[2]) })
  const planos = dados ? Object.entries(dados.cortes_pintados) : []

  /** RDX-234: o segundo clique de um duplo caia no botao que fica por baixo do X (ja foi "Sair da conta") */
  function fecharNoX(e: CliqueDoReact) {
    const [x, y] = [e.clientX, e.clientY]
    const engolir = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 24) return // foi noutro lugar: e um clique de verdade
      ev.preventDefault()
      ev.stopPropagation()
    }
    window.addEventListener('click', engolir, true)
    setTimeout(() => window.removeEventListener('click', engolir, true), CLIQUE_DUPLO_MS)
    fechar()
  }

  if (!lugar) return null
  return createPortal(
    <div ref={janelaRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('titulo', { nome })} className="tela-estacao outline-none fixed inset-0 z-[70] flex flex-col text-slate-100" style={{ background: FUNDO }}>
      <header className={`m-2 flex items-center gap-3 rounded-xl px-4 py-2 ${VIDRO}`}>
        <Box className="h-5 w-5 text-brand-300" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t('titulo', { nome })}</h2>
        <button type="button" onClick={fecharNoX} className={`rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white ${FOCO}`} aria-label={t('fechar')} title={t('fechar')}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2 max-[800px]:flex-col">
        <div
          tabIndex={0}
          role="group"
          aria-label={t('area')}
          className={`group relative min-w-0 flex-1 overflow-hidden rounded-xl border border-white/[0.08] ${FOCO}`}
          // toque curto le o ponto; arrastar gira, como sempre
          onPointerDownCapture={(e) => { apertou.current = e.button === 0 && e.isPrimary && !(e.target as Element).closest('button') ? [e.clientX, e.clientY] : null }}
          onPointerUpCapture={(e) => {
            const de = apertou.current
            apertou.current = null
            if (!de || !comMapa || !mapa || Math.hypot(e.clientX - de[0], e.clientY - de[1]) > TOQUE_PX) return
            const r = areaRef.current!.getBoundingClientRect()
            ler((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
          }}
        >
          <div ref={areaRef} className="absolute inset-0" data-testid="area-3d" />
          {comMapa && <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 hidden h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white mix-blend-difference group-focus-visible:block" />}
          {(carregando || erro || semPlaca) && (
            <p role={erro || semPlaca ? 'alert' : 'status'} className="absolute inset-x-0 top-4 mx-auto w-fit max-w-[80%] rounded-full bg-black/70 px-4 py-1.5 text-center text-xs">
              {semPlaca ? t('densidade.placa') : erro || t('carregando')}
            </p>
          )}
          {/* sobre o 3D, e nao no painel: la embaixo, a pessoa tocava e nao via o numero */}
          {comMapa && mapa && (
            <div data-faixa className="pointer-events-none absolute inset-x-2 top-3 flex flex-col items-center gap-1 text-center text-xs">
              <p role="status" data-leitura className="rounded-lg bg-black/80 px-3 py-1.5 text-sm font-semibold text-white empty:hidden">
                {leitura && (leitura === 'vazio' || leitura.tom === null ? t('densidade.semTinta') : [
                  comparavel && t('densidade.porcento', { pct: Math.round(porcentagem(mapa, leitura.tom)) }),
                  `${dados?.tons_em_hu ? '' : '≈ '}${Math.round(leitura.tom)} HU`,
                ].filter(Boolean).join(' · '))}
              </p>
              {ponto && irAosCortes && (podeIr ? (
                <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-black/80 px-2 py-1">
                  <button type="button" onClick={fechar} className={`pointer-events-auto rounded-lg px-2 py-1 font-semibold ${ALTERNAR_LIGADO} ${FOCO}`}>{t('densidade.verNosCortes')}</button>
                  <span className="text-slate-200">{t('densidade.aoFechar')}</span>
                </div>
              ) : <p className="rounded-lg bg-black/80 px-2 py-1 text-slate-200">{t('densidade.inclinado')}</p>)}
            </div>
          )}
          {pedaco && <CortesDoPedaco p={pedaco} />}
          <p className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-[11px] text-slate-300">{t('mouse')}</p>
        </div>
        <aside className={`flex w-72 shrink-0 max-[800px]:max-h-[45%] max-[800px]:w-full flex-col gap-3 overflow-y-auto rounded-xl p-3 text-xs ${VIDRO}`} aria-label={t('painel')}>
          {dados && (
            <section className="space-y-1">
              <h3 className="font-semibold text-white">{t('sobre')}</h3>
              <p className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: dados.cor }} aria-hidden="true" />
                {dados.nome}
                {dados.dente ? ` · ${t('dente', { dente: dados.dente })}` : ''}
              </p>
              <p className="text-slate-300">
                {t('cortes', { total: planos.reduce((s, [, n]) => s + n, 0) })}: {planos.map(([p, n]) => `${t(`plano.${p}`)} ${n}`).join(' · ')}
              </p>
              <p className="text-slate-300">{comEscala(t('volume', { mm3: formato.number(dados.volume_mm3, { maximumFractionDigits: 1 }) }), dados.calibrado)}</p>
              {tamanho && <p className="text-slate-300">{comEscala(tamanho, dados.calibrado)}</p>}
              <p className="text-slate-400">{t('triangulos', { total: triangulos })}</p>
              {calibrado === false && (
                <div data-escala className="space-y-1.5 rounded-lg border border-amber-300/50 bg-amber-400/10 px-2 py-1.5 text-amber-100">
                  <p>{t(ehDente(dados) && tamanhoMm && escalaEstranha(dados, tamanhoMm) ? 'avisoDaEscala.estranha' : 'avisoDaEscala.comum')}</p>
                  {aoCalibrar ? <button type="button" onClick={() => { onFechar(); aoCalibrar() }} className={BOTAO_SECUNDARIO}>{t('avisoDaEscala.calibrar')}</button> : <p>{t('semEscala.comoCalibrar')}</p>}
                </div>
              )}
            </section>
          )}
          <section className="space-y-1.5">
            <h3 className="font-semibold text-white">{t('ver')}</h3>
            <div className="grid grid-cols-3 gap-1">
              {VISTAS.map((v) => (
                <button key={v} type="button" onClick={() => cenaRef.current?.vista(v)} disabled={!dados} className={`rounded-lg px-1.5 py-1 ${ALTERNAR_DESLIGADO} ${FOCO} disabled:opacity-40`}>
                  {t(`vista.${v}`)}
                </button>
              ))}
            </div>
            {!porDentro && (
              <div className="flex gap-1">
                <button type="button" aria-pressed={suavizar} onClick={() => setSuavizar(true)} className={`flex-1 rounded-lg px-2 py-1 ${suavizar ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                  {t('suave')}
                </button>
                <button type="button" aria-pressed={!suavizar} onClick={() => setSuavizar(false)} className={`flex-1 rounded-lg px-2 py-1 ${!suavizar ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                  {t('voxel')}
                </button>
              </div>
            )}
            {suavizar && !porDentro && <p className="text-slate-400">{t('suaveDica')}</p>}
            {!porDentro && <label className="block text-slate-300">
              {t('opacidade', { pct: Math.round(opacidade * 100) })}
              <input type="range" min={10} max={100} value={Math.round(opacidade * 100)} onChange={(e) => setOpacidade(Number(e.target.value) / 100)} className="w-full accent-brand" />
            </label>}
            {dados && !pintada && !porDentro && (
              <div role="group" aria-label={t('cor')} className="flex flex-wrap items-center gap-1.5">
                <span className="flex flex-1 items-center gap-2 text-slate-300">
                  <span aria-hidden="true">{t('cor')}</span>
                  <input type="color" aria-label={t('corOutra')} title={t('corOutra')} value={cor} onChange={(e) => setCor(e.target.value)} className={`h-6 w-9 cursor-pointer rounded border border-white/20 bg-transparent p-0.5 ${FOCO}`} />
                </span>
                {[['corBranca', BRANCO_DO_DENTE], ['corDaPintura', dados.cor]].map(([texto, valor]) => (
                  <button key={texto} type="button" aria-pressed={cor === valor} onClick={() => setCor(valor)} className={`rounded-lg px-2 py-1 ${cor === valor ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                    {t(texto as 'corBranca' | 'corDaPintura')}
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-start gap-2 text-slate-300">
              <input type="checkbox" checked={interpolar} onChange={(e) => setInterpolar(e.target.checked)} className="mt-0.5 accent-brand" />
              <span>{t('interpolar')}</span>
            </label>
          </section>
          <section className="space-y-1.5" data-densidade>
            <h3 className="font-semibold text-white">{t('densidade.titulo')}</h3>
            <div role="group" aria-label={t('densidade.modos')} className="flex gap-1">
              {MODOS.map((m) => (
                <button key={m} type="button" aria-pressed={modo === m} disabled={!dados || semPlaca} className={`flex-1 rounded-lg px-1.5 py-1 ${modo === m ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO} disabled:opacity-40`}
                        onClick={() => { setErroDosTons(''); setLeitura(null); cenaRef.current?.tirarMarca(); setModo(m); if (m !== 'superficie') setComTons(true) }}>
                  {t(`densidade.modo.${m}`)}
                </button>
              ))}
            </div>
            {erroDosTons && <p role="alert" className="text-amber-200">{erroDosTons}</p>}
            {comMapa && !dados?.tons && <p role="status" className="text-slate-300">{t('densidade.carregando')}</p>}
            {comMapa && mapa && (
              <>
                {comparavel ? (
                  <>
                    <LegendaDaDensidade modo={modo === 'transparente' ? 'transparente' : 'densidade'} laranja={laranja} />
                    {modo === 'densidade' && (
                      <label className="flex items-start gap-2 text-slate-300">
                        <input type="checkbox" checked={!laranja} onChange={(e) => setLaranja(!e.target.checked)} className="mt-0.5 accent-brand" />
                        <span>{t('densidade.soMenos')}</span>
                      </label>
                    )}
                    <p className="text-slate-300">{t(modo === 'transparente' ? 'densidade.explicaDentro' : 'densidade.explica')}</p>
                  </>
                ) : <p className="text-amber-200">{t('densidade.naoCompara')}</p>}
                {calibrado === false && <p className="text-amber-200">{t('densidade.semEscala')}</p>}
                <p className="text-slate-400">{t('densidade.toque')}</p>
              </>
            )}
          </section>
          {mudarTinta && dados && ehDente(dados) && !semPlaca && (
            <ProcurarTintaFora curationId={curationId} nome={nome} pessoal={pessoal} mudarTinta={mudarTinta} aoEscolher={setPedaco} aoMudar={() => setVersao((v) => v + 1)} />
          )}
          <section className="space-y-1.5">
            <h3 className="font-semibold text-white">{t('refinar')}</h3>
            <p className="text-slate-400">{t('refinarDica')}</p>
            <button type="button" onClick={() => setVersao((v) => v + 1)} className={BOTAO_SECUNDARIO}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {t('atualizar')}
            </button>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-semibold text-white">{t('salvar')}</h3>
            <button ref={botaoStl} type="button" onClick={() => { setBaixado(''); if (calibrado === false) setAvisando(true); else salvarStl() }} disabled={!dados || carregando || avisando} className={BOTAO_PRINCIPAL}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> {t('baixarStl')}
            </button>
            {avisando && dados && (
              <div ref={avisoRef} tabIndex={-1} role="alertdialog" aria-label={t('semEscala.titulo')} aria-describedby="aviso-stl" className={`space-y-1.5 rounded-lg border border-amber-300/50 bg-amber-400/10 px-2 py-1.5 text-amber-100 ${FOCO}`}>
                <p className="font-semibold">{t('semEscala.titulo')}</p>
                <div id="aviso-stl" className="space-y-1">
                  {tamanho && <p>{comEscala(tamanho, calibrado)}</p>}
                  <p>{t(dados.pixel_provisorio ? 'semEscala.semPixel' : 'semEscala.texto', { voxel: dados.espacamento_mm.map((v) => formato.number(v, { minimumFractionDigits: 2, maximumFractionDigits: 3 })).join(' × ') })}</p>
                  {!aoCalibrar && <p>{t('semEscala.comoCalibrar')}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {aoCalibrar && <button type="button" onClick={() => { onFechar(); aoCalibrar() }} className={BOTAO_PRINCIPAL}>{t('semEscala.calibrar')}</button>}
                  <button type="button" onClick={salvarStl} disabled={carregando} className={BOTAO_SECUNDARIO}>{t('semEscala.baixar')}</button>
                  <button type="button" onClick={() => setAvisando(false)} className={BOTAO_SECUNDARIO}>{t('semEscala.cancelar')}</button>
                </div>
              </div>
            )}
            <p role="status" className="break-all text-emerald-200 empty:hidden">{baixado && t('stlBaixado', { arquivo: baixado })}</p>
            <button type="button" onClick={salvarFoto} disabled={!dados || carregando || semPlaca} className={BOTAO_SECUNDARIO}>
              <Camera className="h-3.5 w-3.5" aria-hidden="true" /> {t('foto')}
            </button>
            <p className="text-slate-400">{t('stlDica')}</p>
          </section>
          <p className="mt-auto rounded-lg border border-amber-300/30 bg-amber-400/10 px-2 py-1.5 text-amber-100">{t('educacional')}</p>
        </aside>
      </div>
    </div>,
    lugar
  )
}
