'use client'

// ESTACAO DE TRABALHO DA TOMOGRAFIA (30/11/2026, etapa 1a).
// Endereco: /estacao?estudo=<StudyInstanceUID>&serie=<SeriesInstanceUID opcional>
// Precisa de login; QUEM pode ver cada estudo e decidido pela portaria das
// imagens (a mesma do OHIF), a cada pedido de imagem.
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { planoPeloMenos } from '../../lib/sessao'
import AvisoSemConexao from '../../components/AvisoSemConexao'

// o motor de imagens so roda no navegador (WebGL)
const EstacaoTrabalho = dynamic(() => import('../../components/estacao/EstacaoTrabalho'), { ssr: false })

function Pagina() {
  const t = useTranslations('Estacao')
  const router = useRouter()
  const params = useSearchParams()
  const estudo = params.get('estudo') ?? ''
  const [pronto, setPronto] = useState(false)
  // etapa 1b: curador e administrador geram series pela angulacao (o servidor
  // confere de novo; aqui so mostra ou esconde o painel)
  const [podeGerarSerie, setPodeGerarSerie] = useState(false)
  // 21/12/2026: a volumetria/3D é do plano Workstation (equipe interna isenta).
  const [podeVolumetria, setPodeVolumetria] = useState(false)
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    setPodeGerarSerie(['curador', 'administrador'].includes(String(sessao.perfil)))
    setPodeVolumetria(planoPeloMenos(sessao, 'workstation'))
    setPronto(true)
  })
  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) return <main className="flex min-h-screen items-center justify-center bg-[#05070c] text-sm text-slate-400">{t('carregando')}</main>
  if (!/^[0-9.]{1,64}$/.test(estudo)) {
    return <main role="alert" className="flex min-h-screen items-center justify-center bg-[#05070c] text-sm text-red-300">{t('erroEstudo')}</main>
  }
  const serie = params.get('serie')
  return (
    <EstacaoTrabalho
      estudo={estudo}
      serieInicial={serie && /^[0-9.]{1,64}$/.test(serie) ? serie : null}
      podeGerarSerie={podeGerarSerie}
      podeVolumetria={podeVolumetria}
      onVoltar={() => (window.history.length > 1 ? router.back() : router.push('/banco-imagens'))}
    />
  )
}

export default function EstacaoPage() {
  return (
    <Suspense fallback={null}>
      <Pagina />
    </Suspense>
  )
}
