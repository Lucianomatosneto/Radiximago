'use client'

// "?" AO LADO DE CADA MARCACAO (pedido do video, 22/11/2026 - B14; e
// 29/11/2026 - Relatorio de auditoria, pontos 09 e 34): o clique mostra,
// AUTOMATICAMENTE e so daquela marcacao:
// 1) a ANATOMIA do dente marcado (ex.: dente 11) - o dente vem do achado
//    da ficha ligado a marcacao (GET /anatomia/dentes/{fdi}); dente ainda
//    sem material aprovado mostra "em preparacao" (nada e inventado);
// 2) a DESCRICAO da alteracao marcada (ex.: carie) - definicao do termo no
//    Vocabulario, sempre com a FONTE (GET /vocabulario/definicao, pelo nome
//    ou por um sinonimo).
// 3) 29/11/2026 (pedido do Luciano): a FICHA DO ACHADO, quando aprovada -
//    definicao em portugues, "Principais achados radiograficos" e imagem
//    ilustrativa (GET /descritores/ficha; ex.: marcou carie -> ficha "Carie
//    Dental"). Com ficha, ela substitui a definicao do Vocabulario (que hoje
//    vem em ingles do MeSH); sem ficha, fica a definicao como antes.
// Cada texto e pedido uma vez enquanto o quadro da imagem estiver na tela.

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL

type Definicao = { tipo: 'ok'; termo: string; definicao: string; fonte: string | null } | { tipo: 'sem' } | { tipo: 'erro' }
type Anatomia =
  | { tipo: 'ok'; dente: number; descricao: string | null; fonte: string | null; temImagem: boolean }
  | { tipo: 'erro'; dente: number }
type Ficha = {
  codigo: string
  nome: string
  definicao: string
  achadosRadiograficos: string[]
  fonte: string | null
  imagem: string | null
}
type Resultado = { definicao: Definicao; anatomias: Anatomia[]; ficha: Ficha | null }

async function buscarFicha(texto: string): Promise<Ficha | null> {
  const r = await fetchOuNulo(`${API}/descritores/ficha?texto=${encodeURIComponent(texto)}`, { credentials: 'include' })
  if (!r?.ok) return null
  const d = await r.json()
  return {
    codigo: d.codigo,
    nome: d.nome,
    definicao: d.definicao,
    achadosRadiograficos: Array.isArray(d.achados_radiograficos) ? d.achados_radiograficos : [],
    fonte: d.fonte ?? null,
    imagem: d.imagem ?? null,
  }
}

async function buscarDefinicao(texto: string): Promise<Definicao> {
  const r = await fetchOuNulo(`${API}/vocabulario/definicao?texto=${encodeURIComponent(texto)}`, { credentials: 'include' })
  if (r?.ok) {
    const d = await r.json()
    return { tipo: 'ok', termo: d.termo, definicao: d.definicao, fonte: d.fonte ?? null }
  }
  return r?.status === 404 ? { tipo: 'sem' } : { tipo: 'erro' }
}

async function buscarAnatomia(dente: number): Promise<Anatomia> {
  const r = await fetchOuNulo(`${API}/anatomia/dentes/${dente}`, { credentials: 'include' })
  if (!r?.ok) return { tipo: 'erro', dente }
  const d = await r.json()
  return { tipo: 'ok', dente, descricao: d.descricao ?? null, fonte: d.fonte ?? null, temImagem: !!d.tem_imagem }
}

export function useDefinicaoAchado() {
  const [abertas, setAbertas] = useState<Record<string, Resultado | 'carregando'>>({})
  const definicoes = useRef(new Map<string, Definicao>()).current
  const anatomias = useRef(new Map<number, Anatomia>()).current

  /** `consulta`: nome especifico do achado ("Cárie em dentina"), procurado
   *  antes do rotulo mostrado ("Cárie"); sem definicao para ele, usa o rotulo. */
  async function alternar(chave: string, texto: string, dentes: number[] = [], consulta?: string) {
    if (abertas[chave]) {
      setAbertas(({ [chave]: _fechada, ...resto }) => resto)
      return
    }
    setAbertas((a) => ({ ...a, [chave]: 'carregando' }))
    const buscar = async (t: string) => {
      const guardada = definicoes.get(t)
      if (guardada) return guardada
      const nova = await buscarDefinicao(t)
      if (nova.tipo !== 'erro') definicoes.set(t, nova)
      return nova
    }
    const fichaDe = async () => (consulta && consulta !== texto ? (await buscarFicha(consulta)) ?? buscarFicha(texto) : buscarFicha(texto))
    const [ficha, definicao, ...listaAnatomias] = await Promise.all([
      fichaDe(),
      (async () => {
        if (consulta && consulta !== texto) {
          const especifica = await buscar(consulta)
          if (especifica.tipo === 'ok') return especifica
        }
        return buscar(texto)
      })(),
      ...dentes.map((d) => anatomias.get(d) ?? buscarAnatomia(d)),
    ])
    listaAnatomias.forEach((a) => a.tipo === 'ok' && anatomias.set(a.dente, a))
    const resultado: Resultado = { definicao: definicao as Definicao, anatomias: listaAnatomias as Anatomia[], ficha: ficha as Ficha | null }
    setAbertas((a) => (a[chave] ? { ...a, [chave]: resultado } : a))
  }

  return { abertas, alternar }
}

export function BotaoDefinicao({ achado, aberta, onClick }: { achado: string; aberta: boolean; onClick: () => void }) {
  const t = useTranslations('Visualizador.definicao')
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-expanded={aberta}
      aria-label={t('oQueE', { achado })}
      title={t('oQueE', { achado })}
      // 29/11/2026 (ponto 09): o "?" fica COLADO ao termo, nao no fim da linha
      className={`ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold leading-none transition ${
        aberta ? 'border-teal-300 bg-teal-300 text-black' : 'border-teal-300/60 text-teal-200 hover:bg-teal-300/20'
      }`}
    >
      ?
    </button>
  )
}

/** "Incisivo central superior direito" a partir do numero FDI (11). */
export function useNomeDente() {
  const t = useTranslations('Visualizador.definicao')
  return (fdi: number): string => {
    const quadrante = Math.floor(fdi / 10)
    const posicao = fdi % 10
    const deciduo = quadrante >= 5
    const lado = deciduo ? quadrante - 4 : quadrante
    if (lado < 1 || lado > 4 || posicao < 1 || posicao > (deciduo ? 5 : 8)) return String(fdi)
    return t('nomeDente', {
      posicao: t(`${deciduo ? 'posicoesDeciduos' : 'posicoes'}.${posicao}`),
      lado: t(`lados.${lado}`),
      deciduo: deciduo ? 'sim' : 'nao',
    })
  }
}

function SecaoAnatomia({ anatomia }: { anatomia: Anatomia }) {
  const t = useTranslations('Visualizador.definicao')
  const nomeDente = useNomeDente()
  return (
    <section className="mb-1.5">
      <p className="font-semibold text-teal-200">
        {t('anatomia', { numero: anatomia.dente })} <span className="font-normal text-slate-300">· {nomeDente(anatomia.dente)}</span>
      </p>
      {anatomia.tipo === 'erro' ? (
        <p>{t('erro')}</p>
      ) : (
        <>
          {anatomia.temImagem && (
            // imagem didatica servida pelo proprio Radix (GET /anatomia/dentes/{fdi}/imagem)
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`${API}/anatomia/dentes/${anatomia.dente}/imagem`}
              alt={t('imagemAnatomia', { numero: anatomia.dente })}
              className="mt-1 max-h-48 w-full rounded border border-white/10 bg-black object-contain"
              loading="lazy"
            />
          )}
          {/* 29/11/2026: ilustracao nunca pode parecer exame real (regra do atlas) */}
          {anatomia.temImagem && <p className="mb-1 text-[10px] italic text-slate-400">{t('rotuloIlustracao')}</p>}
          {anatomia.descricao ? (
            <>
              <p className="whitespace-pre-line">{anatomia.descricao}</p>
              {anatomia.fonte && <p className="mt-0.5 text-[10px] text-slate-400">{t('fonte', { fonte: anatomia.fonte })}</p>}
            </>
          ) : (
            <p className="italic text-slate-300">{t('anatomiaPendente')}</p>
          )}
        </>
      )}
    </section>
  )
}

export function TextoDefinicao({ achado, resultado }: { achado: string; resultado: Resultado | 'carregando' }) {
  const t = useTranslations('Visualizador.definicao')
  if (resultado === 'carregando') {
    return (
      <div role="note" aria-label={achado} className="mb-1 ml-5 rounded-md border border-teal-300/30 bg-teal-400/10 px-2 py-1.5 text-[11px] leading-snug text-ink">
        {t('carregando')}
      </div>
    )
  }
  const { definicao, anatomias, ficha } = resultado
  return (
    <div role="note" aria-label={achado} className="mb-1 ml-5 rounded-md border border-teal-300/30 bg-teal-400/10 px-2 py-1.5 text-[11px] leading-snug text-ink">
      {anatomias.map((a) => (
        <SecaoAnatomia key={a.dente} anatomia={a} />
      ))}
      <section>
        {anatomias.length > 0 && !ficha && (
          <p className="font-semibold text-teal-200">
            {t('achado')} <span className="font-normal text-slate-300">· {definicao.tipo === 'ok' ? definicao.termo : achado}</span>
          </p>
        )}
        {ficha ? (
          <SecaoFicha ficha={ficha} />
        ) : definicao.tipo === 'ok' ? (
          <>
            <p className="whitespace-pre-line">{definicao.definicao}</p>
            {definicao.fonte && <p className="mt-1 text-[10px] text-slate-400">{t('fonte', { fonte: definicao.fonte })}</p>}
          </>
        ) : definicao.tipo === 'sem' ? (
          t('semDefinicao')
        ) : (
          t('erro')
        )}
      </section>
    </div>
  )
}

/** Ficha do achado (29/11/2026): imagem ilustrativa ao lado do nome e da
 *  definicao, e a caixa "Principais achados radiograficos" - no modelo enviado
 *  pelo Luciano. A imagem leva o aviso de ilustracao (nunca parece exame). */
function SecaoFicha({ ficha }: { ficha: Ficha }) {
  const t = useTranslations('Visualizador.definicao')
  return (
    <div className="mt-1 space-y-1.5" data-teste="ficha-achado">
      <div className="flex flex-wrap items-start gap-2">
        {ficha.imagem && (
          <figure className="w-28 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${API}/descritores/imagem/${ficha.imagem}`}
              alt={t('imagemAchado', { achado: ficha.nome })}
              className="w-full rounded border border-teal-300/40 bg-black object-contain"
              loading="lazy"
            />
            <figcaption className="mt-0.5 text-[9px] italic leading-tight text-slate-400">{t('rotuloIlustracao')}</figcaption>
          </figure>
        )}
        <div className="min-w-[10rem] flex-1">
          <p className="text-[13px] font-semibold text-teal-200">{ficha.nome}</p>
          <p className="whitespace-pre-line">{ficha.definicao}</p>
        </div>
      </div>
      {ficha.achadosRadiograficos.length > 0 && (
        <div className="rounded-md border border-teal-300/30 bg-black/20 px-2 py-1.5">
          <p className="font-semibold text-teal-200">{t('principaisAchados')}</p>
          <ul className="ml-4 list-disc">
            {ficha.achadosRadiograficos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
      {ficha.fonte && <p className="text-[10px] text-slate-400">{t('fonte', { fonte: ficha.fonte })}</p>}
    </div>
  )
}
