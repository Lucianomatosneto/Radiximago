'use client'

// CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, relatorio de teste BUG-02;
// decisao do Luciano). Mostra a todos de onde vem a escala das medidas
// (arquivo ou curador) e deixa o curador/administrador corrigir:
//  - "pela distancia": mede algo de tamanho conhecido com a ferramenta
//    Distancia, digita o tamanho real e o Radix calcula o pixel;
//  - "digitar o pixel": quando ele sabe o tamanho do voxel do aparelho.
// CALIBRACAO GUIADA (RDX-037, 23/12/2026): calibrar e o passo 1. O passo 2 e
// medir um SEGUNDO objeto conhecido; so entao a marca "nao calibrado" sai.
// A calibracao vale para todos que abrem a serie e vai para a auditoria;
// quem usa o painel monta a imagem de novo na escala nova (`aoMudar`).
import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Ruler } from 'lucide-react'
import {
  conferirCalibracao,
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
  aoMudar,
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
  /** monta a imagem de novo na escala nova, sem sair da tela (RDX-105). Recebe a serie que
   *  mudou: enquanto o servidor respondia, a pessoa pode ter aberto outra (RDX-142) */
  aoMudar: (serie: string) => void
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
  const [refazer, setRefazer] = useState(false)

  const distancia = useMemo(() => [...medidas].reverse().find((m) => m.tipo === 'distancia' && m.valorMm), [medidas])
  const proposto = useMemo(() => {
    if (modo === 'valor') {
      const v = Number(valor.replace(',', '.'))
      return v > 0 ? v : null
    }
    return mmEmUso && distancia?.valorMm ? mmPorPixelPelaLinha(mmEmUso, distancia.valorMm, Number(real.replace(',', '.'))) : null
  }, [modo, valor, real, mmEmUso, distancia])

  // passo 2: a escala ja foi trocada e falta conferir em outro objeto
  const conferindo = !!calibracao && !calibracao.conferencia && !refazer
  const mesmaMedida = !!distancia && distancia.uid === calibracao?.referencia_uid
  const realNumero = Number(real.replace(',', '.'))
  const diferenca = conferindo && distancia?.valorMm && realNumero > 0 ? (distancia.valorMm - realNumero) / realNumero * 100 : null

  function limpar() {
    setReal('')
    setEstrutura('')
    setValor('')
  }
  function fechar() {
    setAberta(false)
    setRefazer(false)
    setErro('')
  }

  async function conferir() {
    if (!serie || !calibracao || !distancia?.valorMm) return
    setErro('')
    setSalvando(true)
    try {
      await conferirCalibracao(serie, {
        mm_por_pixel: calibracao.mm_por_pixel, medido_mm: distancia.valorMm, real_mm: realNumero, estrutura: estrutura.trim(), medida_uid: distancia.uid,
      })
      fechar()
      limpar()
      aoMudar(serie)
    } catch (e) {
      setErro(e instanceof Error && e.message !== 'falha' ? e.message : t('erro'))
    } finally {
      setSalvando(false)
    }
  }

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
        referencia_uid: modo === 'linha' ? distancia?.uid ?? null : null,
      })
      // sem recarregar a pagina (radiografia), o formulario segue para o passo 2
      setRefazer(false)
      limpar()
      aoMudar(serie)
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
      aoMudar(serie)
    } catch {
      setErro(t('erro'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="space-y-1.5" data-testid="calibracao">
      {calibracao ? (
        <div role="note" className={`space-y-1 rounded-lg border px-2 py-1.5 text-[11px] leading-snug ${calibracao.conferencia ? 'border-brand-300/30 bg-brand-300/[0.07] text-brand-50' : 'border-amber-400/30 bg-amber-400/[0.07] text-amber-100'}`}>
          <p>
          {t('calibrada', { mm: numero(calibracao.mm_por_pixel, 3), quem: calibracao.calibrado_por ?? '—' })}
          {calibracao.metodo === 'linha' && calibracao.referencia_mm
            ? ` ${t('calibradaLinha', { ref: numero(calibracao.referencia_mm, 1), estrutura: calibracao.estrutura || t('estruturaNaoInformada') })}`
            : ''}
          </p>
          <p>
            {calibracao.conferencia
              ? t('conferida', {
                quem: calibracao.conferencia.conferido_por ?? '—', quando: new Date(calibracao.conferencia.conferido_em), estrutura: calibracao.conferencia.estrutura,
                medido: numero(calibracao.conferencia.medido_mm), real: numero(calibracao.conferencia.real_mm),
              })
              : t('faltaConferir')}
          </p>
        </div>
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
          <Ruler aria-hidden="true" className="h-3.5 w-3.5" />{t(conferindo ? 'abrirConferencia' : 'abrir')}
        </button>
      )}

      {podeCalibrar && aberta && conferindo && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-2 text-xs text-slate-200">
          <p className="font-semibold">{t('passo2')}</p>
          <p className="text-[11px] leading-snug text-slate-400">{t('explicacaoConferencia')}</p>
          {!distancia || mesmaMedida ? (
            <p className="text-[11px] text-amber-100">{t(mesmaMedida ? 'mecaOutro' : 'semDistancia')}</p>
          ) : (
            <>
              <p className="text-[11px] text-slate-400">{t('ultimaDistancia', { valor: numero(distancia.valorMm ?? 0, 2), unidade: comEscala('mm', confirmada) })}</p>
              <label className="block">
                {t('tamanhoReal')}
                <input inputMode="decimal" value={real} onChange={(e) => setReal(e.target.value)} className={CAMPO} />
              </label>
              <label className="block">
                {t('estrutura')}
                <input value={estrutura} maxLength={120} onChange={(e) => setEstrutura(e.target.value)} className={CAMPO} placeholder={t('estruturaExemplo2')} />
              </label>
              {diferenca !== null && <p role="status" className="text-[11px] text-slate-300">{t('diferenca', { pct: numero(Math.abs(diferenca), 1) })}</p>}
            </>
          )}
          {erro && <p role="alert" className="text-[11px] text-rose-200">{erro}</p>}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={fechar} className={BOTAO_SECUNDARIO}>{t('cancelar')}</button>
            <button type="button" onClick={conferir} disabled={diferenca === null || mesmaMedida || !estrutura.trim() || salvando} className={BOTAO_PRINCIPAL}>{t('confirmar')}</button>
          </div>
          <button type="button" onClick={() => { setRefazer(true); setErro('') }} className={BOTAO_SECUNDARIO}>{t('refazer')}</button>
          <p className="text-[11px] leading-snug text-slate-500">{t('aviso')}</p>
        </div>
      )}

      {podeCalibrar && aberta && !conferindo && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-2 text-xs text-slate-200">
          <p className="font-semibold">{t('passo1')}</p>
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
            <button type="button" onClick={fechar} className={BOTAO_SECUNDARIO}>{t('cancelar')}</button>
            <button type="button" onClick={salvar} disabled={!proposto || (modo === 'linha' && !estrutura.trim()) || salvando} className={BOTAO_PRINCIPAL}>{t('salvar')}</button>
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
