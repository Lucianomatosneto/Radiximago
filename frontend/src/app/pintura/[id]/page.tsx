'use client'

// MODO PAINT DA ESTAÇÃO (21/12/2026, PR-b) — pintura PESSOAL de tomografia para
// o profissional, liberada pelo plano WORKSTATION. Reaproveita o pintor de
// tomografia (MarcadorTomografia) na camada pessoal. O reslice (a estrutura
// aparecendo nos outros planos) entra no PR-c.
// Endereço: /pintura/{curationId}?ref={orthancReferenceId}
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { useTranslations } from 'next-intl'
import dynamic from 'next/dynamic'
import { ArrowLeft } from 'lucide-react'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { planoPeloMenos } from '../../../lib/sessao'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'

// o pintor usa canvas; só no navegador
const MarcadorTomografia = dynamic(() => import('../../../components/curadoria/MarcadorTomografia'), { ssr: false })

function Pagina() {
  const t = useTranslations('Pintura')
  const router = useRouter()
  const params = useParams()
  const busca = useSearchParams()
  const curationId = Number(params?.id)
  const ref = Number(busca.get('ref'))
  const [pronto, setPronto] = useState(false)
  const [podeWorkstation, setPodeWorkstation] = useState(false)
  const [podePublicar, setPodePublicar] = useState(false)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    setPodeWorkstation(planoPeloMenos(sessao, 'workstation'))
    setPodePublicar(['curador', 'administrador'].includes(sessao.perfil))
    setPronto(true)
  })

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) return <main className="flex min-h-screen items-center justify-center bg-base text-sm text-ink-2">{t('carregando')}</main>

  const voltar = () => (window.history.length > 1 ? router.back() : router.push('/banco-imagens'))

  if (!Number.isFinite(curationId) || !Number.isFinite(ref) || ref <= 0) {
    return <main role="alert" className="flex min-h-screen items-center justify-center bg-base p-6 text-sm text-red-500">{t('erroImagem')}</main>
  }

  if (!podeWorkstation) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-base p-6 text-center">
        <p className="max-w-md text-sm text-ink-2">{t('semWorkstation')}</p>
        <button type="button" onClick={voltar} className="rounded-lg border border-base-border px-4 py-2 text-sm text-ink-2 hover:border-brand-hover">
          {t('voltar')}
        </button>
      </main>
    )
  }

  return (
    <div className="flex h-screen bg-base">
      <Sidebar recolhivel />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <header className="flex items-center gap-2">
            <button type="button" onClick={voltar} aria-label={t('voltar')} className="rounded-md p-1.5 text-ink-2 hover:bg-white/5 hover:text-ink">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <h1 className="text-sm font-semibold text-ink">{t('titulo')}</h1>
          </header>
          <div className="min-h-0 flex-1">
            <MarcadorTomografia
              orthancReferenceId={ref}
              curationId={curationId}
              pessoal
              podePublicar={podePublicar}
              podeVolumetria
            />
          </div>
        </main>
      </div>
    </div>
  )
}

export default function PinturaPage() {
  return (
    <Suspense fallback={null}>
      <Pagina />
    </Suspense>
  )
}
