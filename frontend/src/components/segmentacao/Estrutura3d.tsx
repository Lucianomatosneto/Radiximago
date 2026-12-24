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
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ondePendurar } from '../useConfirmacao'
import { useFormatter, useTranslations } from 'next-intl'
import { Box, Camera, Download, RefreshCw, X } from 'lucide-react'
import { buscarEstrutura3d, nomeArquivo3d, type Estrutura3d as Dados3d } from '../../lib/segmentacao3d'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import type { Cena3dEstrutura, Vista3d } from './cena3dEstrutura'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, FOCO, FUNDO, VIDRO } from '../estacao/estilo'

const VISTAS: Vista3d[] = ['frente', 'tras', 'direita', 'esquerda', 'cima', 'baixo']

function baixar(url: string, nome: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export default function Estrutura3d({ curationId, nome, onFechar, pessoal = false }: { curationId: number; nome: string; onFechar: () => void; pessoal?: boolean }) {
  const t = useTranslations('Segmentacao.tres')
  const formato = useFormatter()
  const comEscala = useMarcaDeEscala()
  const areaRef = useRef<HTMLDivElement>(null)
  const cenaRef = useRef<Cena3dEstrutura | null>(null)
  const [pronta, setPronta] = useState(false)
  const [dados, setDados] = useState<Dados3d | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [interpolar, setInterpolar] = useState(true)
  const [suavizar, setSuavizar] = useState(true)
  const [opacidade, setOpacidade] = useState(1)
  const [triangulos, setTriangulos] = useState(0)
  const [versao, setVersao] = useState(0)

  // cena: carregada so no navegador (vtk.js usa WebGL)
  useEffect(() => {
    let vivo = true
    void import('./cena3dEstrutura')
      .then(({ criarCena3dEstrutura }) => {
        if (!vivo || !areaRef.current) return
        cenaRef.current = criarCena3dEstrutura(areaRef.current)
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
    buscarEstrutura3d(curationId, nome, interpolar, pessoal)
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message))
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
  }, [curationId, nome, interpolar, versao, pessoal])

  useEffect(() => {
    if (!pronta || !dados || !cenaRef.current) return
    const { triangulos: n } = cenaRef.current.mostrar(dados, { suavizar })
    setTriangulos(n)
  }, [pronta, dados, suavizar])

  useEffect(() => {
    cenaRef.current?.opacidade(opacidade)
  }, [opacidade, pronta])

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') onFechar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [onFechar])

  const calibrado = dados?.calibrado
  const salvarStl = useCallback(() => {
    const blob = cenaRef.current?.stl()
    if (!blob) return
    const url = URL.createObjectURL(blob)
    baixar(url, nomeArquivo3d(nome, curationId, 'stl', calibrado))
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, [nome, curationId, calibrado])

  const salvarFoto = useCallback(async () => {
    const png = await cenaRef.current?.foto()
    if (png) baixar(png, nomeArquivo3d(nome, curationId, 'png'))
  }, [nome, curationId])

  const planos = dados ? Object.entries(dados.cortes_pintados) : []

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('titulo', { nome })} className="fixed inset-0 z-[70] flex flex-col text-slate-100" style={{ background: FUNDO }}>
      <header className={`m-2 flex items-center gap-3 rounded-xl px-4 py-2 ${VIDRO}`}>
        <Box className="h-5 w-5 text-brand-300" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t('titulo', { nome })}</h2>
        <button type="button" onClick={onFechar} className={`rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white ${FOCO}`} aria-label={t('fechar')} title={t('fechar')}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl border border-white/[0.08]">
          <div ref={areaRef} className="absolute inset-0" data-testid="area-3d" />
          {(carregando || erro) && (
            <p role={erro ? 'alert' : 'status'} className="absolute inset-x-0 top-4 mx-auto w-fit max-w-[80%] rounded-full bg-black/70 px-4 py-1.5 text-center text-xs">
              {erro || t('carregando')}
            </p>
          )}
          <p className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-[11px] text-slate-300">{t('mouse')}</p>
        </div>
        <aside className={`flex w-72 shrink-0 flex-col gap-3 overflow-y-auto rounded-xl p-3 text-xs ${VIDRO}`} aria-label={t('painel')}>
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
              <p className="text-slate-400">{t('triangulos', { total: triangulos })}</p>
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
            <div className="flex gap-1">
              <button type="button" aria-pressed={suavizar} onClick={() => setSuavizar(true)} className={`flex-1 rounded-lg px-2 py-1 ${suavizar ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                {t('suave')}
              </button>
              <button type="button" aria-pressed={!suavizar} onClick={() => setSuavizar(false)} className={`flex-1 rounded-lg px-2 py-1 ${!suavizar ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                {t('voxel')}
              </button>
            </div>
            <label className="block text-slate-300">
              {t('opacidade', { pct: Math.round(opacidade * 100) })}
              <input type="range" min={10} max={100} value={Math.round(opacidade * 100)} onChange={(e) => setOpacidade(Number(e.target.value) / 100)} className="w-full accent-brand" />
            </label>
            <label className="flex items-start gap-2 text-slate-300">
              <input type="checkbox" checked={interpolar} onChange={(e) => setInterpolar(e.target.checked)} className="mt-0.5 accent-brand" />
              <span>{t('interpolar')}</span>
            </label>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-semibold text-white">{t('refinar')}</h3>
            <p className="text-slate-400">{t('refinarDica')}</p>
            <button type="button" onClick={() => setVersao((v) => v + 1)} className={BOTAO_SECUNDARIO}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {t('atualizar')}
            </button>
          </section>
          <section className="space-y-1.5">
            <h3 className="font-semibold text-white">{t('salvar')}</h3>
            <button type="button" onClick={salvarStl} disabled={!dados || carregando} className={BOTAO_PRINCIPAL}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> {t('baixarStl')}
            </button>
            <button type="button" onClick={salvarFoto} disabled={!dados || carregando} className={BOTAO_SECUNDARIO}>
              <Camera className="h-3.5 w-3.5" aria-hidden="true" /> {t('foto')}
            </button>
            <p className="text-slate-400">{t('stlDica')}</p>
          </section>
          <p className="mt-auto rounded-lg border border-amber-300/30 bg-amber-400/10 px-2 py-1.5 text-amber-100">{t('educacional')}</p>
        </aside>
      </div>
    </div>,
    ondePendurar() // em tela cheia, o que fica fora dela nao aparece (RDX-127)
  )
}
