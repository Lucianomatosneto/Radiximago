'use client'

// PINTURA QUE NAO FOI SALVA (RDX-059, 22/12/2026): aparece em QUALQUER tela,
// porque o envio pode falhar depois de a pessoa ja ter saido da pintura.
// So mostra as da pessoa que esta com a sessao aberta: no mesmo navegador
// outra pessoa pode ter entrado depois.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { desistirDaPintura, limparVencidas, ouvirPintura, pinturasComFalha, tentarDeNovo } from '../lib/pinturaPendente'
import { obterSessaoAtual } from '../lib/sessao'

const NENHUMA: ReturnType<typeof pinturasComFalha> = []

export default function AvisoPinturaPendente() {
  const t = useTranslations('Segmentacao.pendente')
  const caminho = usePathname()
  const todas = useSyncExternalStore(ouvirPintura, pinturasComFalha, () => NENHUMA)
  const [usuario, setUsuario] = useState(0)
  const [confirmar, setConfirmar] = useState(false)
  useEffect(limparVencidas, [])
  useEffect(() => {
    if (todas.length === 0) return
    let vivo = true
    void obterSessaoAtual().then((s) => { if (vivo) setUsuario(s.estado === 'valida' ? s.sessao.id : 0) })
    return () => { vivo = false }
  }, [todas, caminho])
  const minhas = todas.filter((p) => p.usuario === usuario)
  if (minhas.length === 0) return null
  const motivos = [...new Set(minhas.flatMap((p) => p.motivo ?? []))]
  return (
    <div role="alert" aria-label={t('titulo')} className="fixed bottom-4 left-1/2 z-[380] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border border-amber-500 bg-amber-100 px-4 py-2 text-sm text-amber-950 shadow-2xl">
      <span>{t(confirmar ? 'confirmarDescarte' : 'falhou', { n: minhas.length })}{!confirmar && motivos.length > 0 && ` ${motivos.join(' ')}`}</span>
      {confirmar ? (
        <button type="button" onClick={() => { setConfirmar(false); minhas.forEach(desistirDaPintura) }} className="rounded-md bg-red-700 px-3 py-1 font-semibold text-white hover:bg-red-600">{t('descartar')}</button>
      ) : (
        <button type="button" onClick={() => void tentarDeNovo(true)} className="rounded-md bg-amber-900 px-3 py-1 font-semibold text-white hover:bg-amber-800">{t('tentar')}</button>
      )}
      <button type="button" onClick={() => setConfirmar((v) => !v)} className="underline">{t(confirmar ? 'manter' : 'descartar')}</button>
    </div>
  )
}
