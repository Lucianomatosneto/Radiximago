'use client'

/**
 * ESTRUTURAS PINTADAS DENTRO DO 3D DA ESTACAO (05/12/2026, Documento Mestre
 * 5.3 - "acompanhar a estrutura segmentada" e "preservar a correspondencia
 * espacial com o volume original").
 *
 * Lista as estruturas que o curador pintou nos cortes desta tomografia (pelo
 * nome) e liga/desliga cada uma DENTRO do quadro 3D da Estacao, por cima do
 * volume, no lugar certo (posicao do paciente do DICOM). "Abrir em 3D" abre a
 * tela propria da estrutura (girar, STL, foto).
 * So aparece quando ha estrutura pintada; quem ve: as mesmas regras da
 * pintura (o servidor decide).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Box, Eraser, Scissors } from 'lucide-react'
import { listarSegmentacoes } from '../../lib/segmentacoes'
import { agruparPorEstrutura, buscarEstrutura3d, buscarVolumeEstrutura, extrairEstrutura, subtrairEstrutura, type GrupoEstrutura, type VolumeEstrutura } from '../../lib/segmentacao3d'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import Estrutura3d from '../segmentacao/Estrutura3d'
import { Secao } from './partes'
import { FOCO } from './estilo'
import { BannerRecadoPlano, BOTAO_APAGADO, useRecadoPlano } from '../RecadoPlano'

export interface PalcoEstruturas {
  mostrarAtor3d: (uid: string, ator: unknown) => boolean
  tirarAtor3d: (uid: string) => void
}

const uidDe = (chave: string) => `estrutura-pintada-${chave}`

export default function EstruturasNo3d({
  curationId,
  palco,
  volumePronto,
  podeVolumetria = true,
  aoCalibrar,
}: {
  curationId: number
  /** a cena da Estacao (null enquanto monta) */
  palco: () => PalcoEstruturas | null
  /** muda quando o volume e (re)carregado: as ligadas voltam ao 3D */
  volumePronto: unknown
  /** PLANO (21/12/2026): a volumetria/3D é recurso do plano Workstation.
   *  false esconde todo o painel (o servidor também barra com 403). */
  podeVolumetria?: boolean
  /** RDX-173: leva a calibracao das medidas, para quem pode calibrar */
  aoCalibrar?: () => void
}) {
  const t = useTranslations('Estacao.estruturas')
  const { recado: recadoPlano, avisar: avisarPlano, limpar: limparRecadoPlano } = useRecadoPlano()
  const comEscala = useMarcaDeEscala()
  const [grupos, setGrupos] = useState<GrupoEstrutura[]>([])
  const [ligadas, setLigadas] = useState<string[]>([])
  const [ocupada, setOcupada] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const [abrir, setAbrir] = useState<string | null>(null)
  // 20/12/2026 (C-3): volume (cm3) da estrutura, sob demanda, sem abrir o 3D.
  // So ensino e pesquisa; gateado no servidor (null => indisponivel).
  const [volumes, setVolumes] = useState<Record<string, VolumeEstrutura | 'lendo' | 'erro'>>({})

  async function medirVolume(nome: string) {
    setVolumes((v) => ({ ...v, [nome]: 'lendo' }))
    const r = await buscarVolumeEstrutura(curationId, nome)
    setVolumes((v) => ({ ...v, [nome]: r ?? 'erro' }))
  }

  // 20/12/2026 (C-3): "remover do volume" — gera na pasta pessoal uma cópia da
  // tomografia sem a estrutura pintada (voxels -> ar). So ensino e pesquisa.
  const [derivando, setDerivando] = useState<string | null>(null)
  // menu "Volumetria" aberto por estrutura (une Volume, Remover do volume e Só a estrutura)
  const [menu, setMenu] = useState<string | null>(null)
  async function derivar(nome: string, modo: 'subtrair' | 'extrair') {
    setAviso('')
    setDerivando(`${modo}:${nome}`)
    try {
      const r = await (modo === 'extrair' ? extrairEstrutura : subtrairEstrutura)(curationId, nome)
      if (!r) setAviso(t('subtrairIndisponivel'))
      else setAviso(t(modo === 'extrair' ? 'extraidoOk' : 'subtraidoOk', { cortes: r.cortes_alterados }))
    } catch (e) {
      setAviso((e as Error).message)
    } finally {
      setDerivando(null)
    }
  }
  const atores = useRef(new Map<string, unknown>())

  useEffect(() => {
    let vivo = true
    listarSegmentacoes(curationId)
      .then((segs) => vivo && setGrupos(agruparPorEstrutura(segs).filter((g) => g.cortes > 0))) // vazia nao tem 3D (RDX-123)
      .catch(() => vivo && setGrupos([]))
    return () => {
      vivo = false
    }
  }, [curationId])

  // volume novo (outra serie, recarregou): as estruturas ligadas voltam
  useEffect(() => {
    const p = palco()
    if (!p || !volumePronto) return
    for (const chave of ligadas) {
      const ator = atores.current.get(chave)
      if (ator) p.mostrarAtor3d(uidDe(chave), ator)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volumePronto])

  async function alternar(g: GrupoEstrutura) {
    const p = palco()
    if (!p) return
    setAviso('')
    if (ligadas.includes(g.chave)) {
      p.tirarAtor3d(uidDe(g.chave))
      setLigadas((l) => l.filter((c) => c !== g.chave))
      return
    }
    setOcupada(g.chave)
    try {
      let ator = atores.current.get(g.chave)
      if (!ator) {
        const dados = await buscarEstrutura3d(curationId, g.nome)
        const { atorDaEstrutura } = await import('../segmentacao/cena3dEstrutura')
        ator = atorDaEstrutura(dados, { opacidade: 0.85 }) ?? undefined
        if (!ator) {
          setAviso(t('inclinada'))
          return
        }
        atores.current.set(g.chave, ator)
      }
      if (p.mostrarAtor3d(uidDe(g.chave), ator)) setLigadas((l) => [...l, g.chave])
    } catch (e) {
      setAviso((e as Error).message)
    } finally {
      setOcupada(null)
    }
  }

  // 21/12/2026: volumetria/3D é do plano Workstation. O painel continua visível,
  // mas com os botões APAGADOS e, ao clicar, a mensagem de "assine o plano".
  const bloqueado = !podeVolumetria
  if (!grupos.length) return null
  return (
    <Secao titulo={t('titulo')}>
      <p className="text-[11px] leading-relaxed text-slate-400">{t('dica')}</p>
      <ul className="space-y-1">
        {grupos.map((g) => (
          <li key={g.chave} className="text-xs text-slate-200">
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={ligadas.includes(g.chave)}
                  disabled={!bloqueado && (ocupada === g.chave || !volumePronto)}
                  onChange={() => (bloqueado ? avisarPlano('Workstation') : void alternar(g))}
                  className={`accent-brand ${bloqueado ? BOTAO_APAGADO : ''}`}
                  aria-label={t('mostrar', { nome: g.nome })}
                />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: g.cor }} aria-hidden="true" />
                <span className="truncate" title={g.nome}>{g.nome}</span>
                <span className="shrink-0 text-slate-500">{ocupada === g.chave ? t('montando') : t('cortes', { total: g.cortes })}</span>
              </label>
              <button
                type="button"
                onClick={() => (bloqueado ? avisarPlano('Workstation') : setMenu((m) => (m === g.chave ? null : g.chave)))}
                aria-expanded={menu === g.chave}
                aria-haspopup="menu"
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white ${FOCO} ${bloqueado ? BOTAO_APAGADO : ''}`}
                title={t('volumetriaUso')}
              >
                {t('volumetria')}
              </button>
              <button
                type="button"
                onClick={() => (bloqueado ? avisarPlano('Workstation') : setAbrir(g.nome))}
                className={`rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white ${FOCO} ${bloqueado ? BOTAO_APAGADO : ''}`}
                title={t('abrir', { nome: g.nome })}
                aria-label={t('abrir', { nome: g.nome })}
              >
                <Box className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {menu === g.chave && (
              <div role="menu" aria-label={t('volumetriaMenu', { nome: g.nome })} className="ml-5 mt-1 flex flex-col items-start gap-1 rounded-md border border-white/10 bg-white/5 p-2">
                {(() => {
                  const vol = volumes[g.nome]
                  if (vol && vol !== 'lendo' && vol !== 'erro') {
                    return <span className="tabular-nums text-brand">{t('volumeBotao')}: {comEscala(t('volumeResultado', { cm3: vol.volume_cm3 }), vol.calibrado)}</span>
                  }
                  return (
                    <button type="button" role="menuitem" onClick={() => void medirVolume(g.nome)} disabled={vol === 'lendo'}
                      className={`rounded px-1 py-0.5 hover:bg-white/10 hover:text-white disabled:opacity-50 ${FOCO}`}>
                      {vol === 'lendo' ? t('volumeLendo') : vol === 'erro' ? t('volumeIndisponivel') : t('volumeBotao')}
                    </button>
                  )
                })()}
                <button type="button" role="menuitem" onClick={() => void derivar(g.nome, 'subtrair')}
                  disabled={derivando === `subtrair:${g.nome}`} aria-label={t('subtrair', { nome: g.nome })}
                  className={`flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-white/10 hover:text-white disabled:opacity-50 ${FOCO}`}>
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" /> {t('subtrairMenu')}
                </button>
                <button type="button" role="menuitem" onClick={() => void derivar(g.nome, 'extrair')}
                  disabled={derivando === `extrair:${g.nome}`} aria-label={t('extrair', { nome: g.nome })}
                  className={`flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-white/10 hover:text-white disabled:opacity-50 ${FOCO}`}>
                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" /> {t('extrairMenu')}
                </button>
                <p className="text-[10px] leading-snug text-slate-500">{t('usoEnsinoPesquisa')}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {aviso && <p role="status" className="text-[11px] text-amber-200">{aviso}</p>}
      {abrir && <Estrutura3d curationId={curationId} nome={abrir} onFechar={() => setAbrir(null)} aoCalibrar={aoCalibrar} />}
      <BannerRecadoPlano recado={recadoPlano} aoFechar={limparRecadoPlano} />
    </Secao>
  )
}
