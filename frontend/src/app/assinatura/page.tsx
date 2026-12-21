'use client'

// ASSINATURA (20/12/2026, Fluxo de Acesso v6, Secoes 3.1/8). Tela que mostra os
// planos: Gratuito (com cota mensal de download), Individual, Estudante
// institucional e Institucional (informativo "entre em contato"). Os precos sao
// so para exibicao e vem do backend (GET /planos/info), configuraveis por .env.
// A cobranca de verdade sera pelo Mercado Pago (PR 2); por enquanto o botao
// "Assinar" fica em estado "pagamento em configuracao".
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { CreditCard, Check, Sparkles, Building2, GraduationCap, Microscope } from 'lucide-react'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import CabecalhoTela from '../../components/layout/CabecalhoTela'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { type SessaoUsuario } from '../../lib/sessao'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL

type InfoPlanos = {
  promocional: boolean
  moeda: string
  meu_plano: string
  individual: { preco_mensal: number }
  workstation: { preco_mensal: number; preco_parceira: number; sou_parceiro: boolean; meu_preco: number }
  estudante_institucional: { preco_mensal: number; preco_anual: number; ciclo: string }
  institucional: { contato: string }
  cota_free: { img_2d_mes: number; tcrm_mes1: number; tcrm_demais: number }
}

export default function AssinaturaPage() {
  const t = useTranslations('Assinatura')
  const locale = useLocale()
  const [sessao, setSessao] = useState<SessaoUsuario | null>(null)
  const [info, setInfo] = useState<InfoPlanos | null>(null)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((s) => {
    setSessao(s)
    void carregar()
  })

  async function carregar() {
    const r = await fetchOuNulo(`${API}/planos/info`, { credentials: 'include' })
    if (r && r.ok) setInfo((await r.json()) as InfoPlanos)
  }

  function moeda(valor: number): string {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' }).format(valor)
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!sessao) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-sm text-ink-2">{t('carregando')}</p>
      </main>
    )
  }

  const promo = info?.promocional ?? true
  const selo = promo ? (
    <span className="inline-block rounded-full bg-brand/15 px-2.5 py-0.5 text-xs font-semibold text-brand">{t('promocional')}</span>
  ) : null

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar recolhivel />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
          <CabecalhoTela icone={CreditCard} titulo={t('titulo')} destaque={t('destaque')} subtitulo={t('subtitulo')} />

          {info?.meu_plano === 'pago' && (
            <p className="aviso-ok max-w-5xl" role="status">{t('jaTemAcesso')}</p>
          )}

          <div className="grid max-w-5xl gap-4 md:grid-cols-2">
            {/* Gratuito */}
            <section className="cartao-secao space-y-3">
              <h2 className="cartao-secao-titulo flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-5 w-5 text-brand" /> {t('freeTitulo')}
              </h2>
              <p className="text-2xl font-bold text-ink">{t('freePreco')}</p>
              <p className="text-sm text-ink-2">{t('freeDescricao')}</p>
              {info && (
                <ul className="space-y-1 text-sm text-ink-2">
                  <li className="flex gap-2"><Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" /> {t('freeAcervo')}</li>
                  <li className="flex gap-2"><Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" /> {t('freeDownloads', { d2d: info.cota_free.img_2d_mes, tcrm1: info.cota_free.tcrm_mes1, tcrm2: info.cota_free.tcrm_demais })}</li>
                </ul>
              )}
            </section>

            {/* Individual */}
            <section className="cartao-secao space-y-3 ring-1 ring-brand/40">
              <h2 className="cartao-secao-titulo flex items-center gap-2">
                <CreditCard aria-hidden="true" className="h-5 w-5 text-brand" /> {t('indTitulo')}
              </h2>
              {selo}
              <p className="text-2xl font-bold text-ink">
                {info ? moeda(info.individual.preco_mensal) : '—'} <span className="text-sm font-normal text-ink-2">{t('porMes')}</span>
              </p>
              <p className="text-sm text-ink-2">{t('indDescricao')}</p>
              <BeneficiosPagos t={t} />
              <BotaoAssinar t={t} />
            </section>

            {/* Workstation (21/12/2026): Estacao profissional + volumetria */}
            <section className="cartao-secao space-y-3 ring-1 ring-brand/40">
              <h2 className="cartao-secao-titulo flex items-center gap-2">
                <Microscope aria-hidden="true" className="h-5 w-5 text-brand" /> {t('wsTitulo')}
              </h2>
              {selo}
              <p className="text-2xl font-bold text-ink">
                {info ? moeda(info.workstation.preco_mensal) : '—'} <span className="text-sm font-normal text-ink-2">{t('porMes')}</span>
              </p>
              {info && (
                <p className="text-xs text-ink-2">{t('wsParceira', { valor: moeda(info.workstation.preco_parceira) })}</p>
              )}
              {info?.workstation.sou_parceiro && (
                <p className="aviso-ok text-xs" role="status">{t('wsVoceParceira')}</p>
              )}
              <p className="text-sm text-ink-2">{t('wsDescricao')}</p>
              <ul className="space-y-1 text-sm text-ink-2">
                {['benWsTudoPago', 'benEstacaoPro', 'benVolumetria'].map((k) => (
                  <li key={k} className="flex gap-2"><Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" /> {t(k)}</li>
                ))}
              </ul>
              <BotaoAssinar t={t} />
            </section>

            {/* Estudante institucional */}
            <section className="cartao-secao space-y-3">
              <h2 className="cartao-secao-titulo flex items-center gap-2">
                <GraduationCap aria-hidden="true" className="h-5 w-5 text-brand" /> {t('estTitulo')}
              </h2>
              {selo}
              <p className="text-2xl font-bold text-ink">
                {info ? moeda(info.estudante_institucional.preco_mensal) : '—'} <span className="text-sm font-normal text-ink-2">{t('porMes')}</span>
              </p>
              {info && (
                <p className="text-xs text-ink-2">{t('cobradoAnual', { valorAnual: moeda(info.estudante_institucional.preco_anual) })}</p>
              )}
              <p className="text-sm text-ink-2">{t('estDescricao')}</p>
              <p className="text-xs text-ink-2">{t('estComoQualificar')}</p>
              <BotaoAssinar t={t} />
            </section>

            {/* Institucional */}
            <section className="cartao-secao space-y-3">
              <h2 className="cartao-secao-titulo flex items-center gap-2">
                <Building2 aria-hidden="true" className="h-5 w-5 text-brand" /> {t('instTitulo')}
              </h2>
              <p className="text-sm text-ink-2">{t('instDescricao')}</p>
              <p className="text-sm text-ink-2">{t('instContato')}</p>
              {info?.institucional.contato && (
                <a href={`mailto:${info.institucional.contato}`} className="inline-block rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white">
                  {info.institucional.contato}
                </a>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}

function BeneficiosPagos({ t }: { t: ReturnType<typeof useTranslations> }) {
  // 21/12/2026: a Estação profissional saiu do Individual (virou o plano Workstation).
  const itens = ['benDownload', 'benCompartilhar', 'benPaint', 'benCuradoria', 'benFuturos']
  return (
    <ul className="space-y-1 text-sm text-ink-2">
      {itens.map((k) => (
        <li key={k} className="flex gap-2"><Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" /> {t(k)}</li>
      ))}
    </ul>
  )
}

function BotaoAssinar({ t }: { t: ReturnType<typeof useTranslations> }) {
  // Estado "em configuracao" ate o PR 2 (Mercado Pago) ligar o checkout.
  return (
    <div className="space-y-1">
      <button type="button" disabled className="w-full rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white opacity-60" aria-disabled="true">
        {t('assinar')}
      </button>
      <p className="text-center text-xs text-ink-2">{t('emConfiguracao')}</p>
    </div>
  )
}
