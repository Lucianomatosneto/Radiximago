'use client'

// CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, relatorio de teste BUG-02;
// decisao do Luciano). Mostra a todos de onde vem a escala das medidas
// (arquivo ou curador) e deixa o curador/administrador corrigir:
//  - "pela distancia": mede algo de tamanho conhecido com a ferramenta
//    Distancia, digita o tamanho real e o Radix calcula o pixel;
//  - "digitar o pixel": quando ele sabe o tamanho do voxel do aparelho.
// A calibracao vale para todos que abrem a serie e vai para a auditoria;
// a tela recarrega para o motor montar o volume na escala nova.
import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Ruler } from 'lucide-react'
import {
  desfazerCalibracao,
  gravarCalibracao,
  mmPorPixelPelaLinha,
  type Calibracao,
} from '../../lib/estacao/calibracao'
import type { Medida } from '../../lib/estacao/cena'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CAMPO, FOCO } from './estilo'

const numero = (v: number, casas = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })

export default function CalibrarMedidas({
  serie,
  podeCalibrar,
  calibracao,
  confirmada,
  pixelArquivoMm,
  mmEmUso,
  semEscalaFisica,
  medidas,
  unidade = 'mm',
  abertaInicial = false,
  aoMudar = () => window.location.reload(),
}: {
  serie: string | null
  podeCalibrar: boolean
  calibracao: Calibracao | null | undefined
  /** N1-04: o curador confirmou a escala? null = nao se sabe */
  confirmada: boolean | null | undefined
  pixelArquivoMm: number | null | undefined
  /** tamanho do pixel (mm) que as medidas usam agora */
  mmEmUso: number | null
  semEscalaFisica?: boolean
  medidas: Medida[]
  /** unidade da distancia medida ("px" na radiografia ainda nao calibrada) */
  unidade?: string
  abertaInicial?: boolean
  aoMudar?: () => void
}) {
  const t = useTranslations('Estacao.calibracao')
  const comEscala = useMarcaDeEscala()
  const [aberta, setAberta] = useState(abertaInicial)
  const [modo, setModo] = useState<'linha' | 'valor'>('linha')
  const [real, setReal] = useState('')
  const [estrutura, setEstrutura] = useState('')
  const [valor, setValor] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const distancia = useMemo(() => [...medidas].reverse().find((m) => m.tipo === 'distancia' && m.valorMm), [medidas])
  const proposto = useMemo(() => {
    if (modo === 'valor') {
      const v = Number(valor.replace(',', '.'))
      return v > 0 ? v : null
    }
    return mmEmUso && distancia?.valorMm ? mmPorPixelPelaLinha(mmEmUso, distancia.valorMm, Number(real.replace(',', '.'))) : null
  }, [modo, valor, real, mmEmUso, distancia])

  async function salvar() {
    if (!serie || !proposto) return
    setErro('')
    setSalvando(true)
    try {
      await gravarCalibracao(serie, {
        mm_por_pixel: Number(proposto.toFixed(5)),
        pixel_arquivo_mm: pixelArquivoMm ?? null,
        metodo: modo,
        referencia_mm: modo === 'linha' ? Number(real.replace(',', '.')) : null,
        estrutura: modo === 'linha' ? estrutura.trim() : '',
      })
      aoMudar()
    } catch (e) {
      setErro(e instanceof Error && e.message !== 'falha' ? e.message : t('erro'))
    } finally {
      setSalvando(false)
    }
  }

  async function desfazer() {
    if (!serie) return
    setSalvando(true)
    try {
      await desfazerCalibracao(serie)
      aoMudar()
    } catch {
      setErro(t('erro'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="space-y-1.5" data-testid="calibracao">
      {calibracao ? (
        <p className="rounded-lg border border-brand-300/30 bg-brand-300/[0.07] px-2 py-1.5 text-[11px] leading-snug text-brand-50">
          {t('calibrada', { mm: numero(calibracao.mm_por_pixel, 3), quem: calibracao.calibrado_por ?? '—' })}
          {calibracao.metodo === 'linha' && calibracao.referencia_mm
            ? ` ${t('calibradaLinha', { ref: numero(calibracao.referencia_mm, 1), estrutura: calibracao.estrutura || t('estruturaNaoInformada') })}`
            : ''}
        </p>
      ) : semEscalaFisica ? (
        <p role="alert" className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[11px] leading-snug text-amber-100">{t('semEscala')}</p>
      ) : (
        // P1-04 (22/12/2026): a escala vem do arquivo e NÃO foi conferida. Em
        // TCFC o pixel declarado costuma ser pouco confiável (medidas saíam ~3x
        // erradas sem aviso). Mostramos como RESSALVA visível + calibração, sem
        // inventar escala.
        <p role="note" className="rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-2 py-1.5 text-[11px] leading-snug text-amber-100">
          {t('doArquivo', { mm: pixelArquivoMm ? numero(pixelArquivoMm, 3) : '—' })}
        </p>
      )}

      {podeCalibrar && serie && !aberta && (
        <button type="button" onClick={() => setAberta(true)} className={BOTAO_SECUNDARIO}>
          <Ruler aria-hidden="true" className="h-3.5 w-3.5" />{t('abrir')}
        </button>
      )}

      {podeCalibrar && aberta && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-2 text-xs text-slate-200">
          <p className="text-[11px] leading-snug text-slate-400">{t('explicacao')}</p>
          <div role="radiogroup" aria-label={t('modo')} className="grid grid-cols-2 gap-1">
            {(['linha', 'valor'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={modo === m} onClick={() => setModo(m)}
                className={`rounded-md border px-2 py-1 ${modo === m ? 'border-white/30 bg-white/[0.12] text-white' : 'border-white/10 text-slate-400'} ${FOCO}`}>
                {t(`modo_${m}`)}
              </button>
            ))}
          </div>
          {modo === 'linha' ? (
            distancia ? (
              <>
                <p className="text-[11px] text-slate-400">{t('ultimaDistancia', { valor: numero(distancia.valorMm ?? 0, 2), unidade: unidade === 'mm' ? comEscala(unidade, confirmada) : unidade })}</p>
                <label className="block">
                  {t('tamanhoReal')}
                  <input inputMode="decimal" value={real} onChange={(e) => setReal(e.target.value)} className={CAMPO} placeholder="8,5" aria-describedby="calib-exemplo" />
                </label>
                <label className="block">
                  {t('estrutura')}
                  <input value={estrutura} maxLength={120} onChange={(e) => setEstrutura(e.target.value)} className={CAMPO} placeholder={t('estruturaExemplo')} />
                </label>
                <p id="calib-exemplo" className="text-[11px] text-slate-500">{t('exemplo')}</p>
              </>
            ) : (
              <p className="text-[11px] text-amber-100">{t('semDistancia')}</p>
            )
          ) : (
            <label className="block">
              {t('tamanhoPixel')}
              <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className={CAMPO} placeholder="0,30" />
            </label>
          )}
          {proposto && (
            <p className="text-[11px] text-slate-300" role="status">{t('resultado', { mm: numero(proposto, 3) })}</p>
          )}
          {erro && <p role="alert" className="text-[11px] text-rose-200">{erro}</p>}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => { setAberta(false); setErro('') }} className={BOTAO_SECUNDARIO}>{t('cancelar')}</button>
            <button type="button" onClick={salvar} disabled={!proposto || salvando} className={BOTAO_PRINCIPAL}>{t('salvar')}</button>
          </div>
          {calibracao && (
            <button type="button" onClick={desfazer} disabled={salvando} className={BOTAO_SECUNDARIO}>{t('desfazer')}</button>
          )}
          <p className="text-[11px] leading-snug text-slate-500">{t('aviso')}</p>
        </div>
      )}
    </div>
  )
}
