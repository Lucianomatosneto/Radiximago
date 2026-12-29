'use client'

/** LINHA ESCUDO (RDX-157): o limite sobre a imagem e os controles no painel. */
import { useId, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { bordaDaMascara, faixasNoCorte, linhaDoPlano, tuboNoCorte, type PlanoDoCorte, type PontoDaLinha } from '../../lib/linhaEscudo'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import type { Escudo } from '../../lib/segmentacoes'
import { PLANOS, temDesenho, type LinhaEscudoDaTela } from './useLinhaEscudo'

/** branco sobre preto: aparece no osso claro e no fundo escuro */
const TRACOS = [{ cor: '#0b1220', grosso: 3.5, falha: null }, { cor: '#ffffff', grosso: 1.5, falha: [7, 4] }]

export function ContornoDoEscudo({ escudo, desenho, naoSalva, plano, corte, largura, altura, porPonto }: {
  escudo: Escudo | undefined
  /** a linha sendo desenhada agora, em pontos da mascara */
  desenho: { x: number; y: number }[] | null
  /** o desenho que nao foi salvo: aparece junto com a linha que vale, noutra cor (RDX-167) */
  naoSalva: PontoDaLinha[] | undefined
  plano: PlanoDoCorte
  corte: number
  largura: number
  altura: number
  /** pontos da tela por ponto da mascara: o traco tem a mesma grossura em qualquer zoom */
  porPonto: number
}) {
  const valeAqui = !desenho && escudo?.ligada
  /** so com a do axial, o limite e a propria linha, ou uma faixa reta */
  const soAxial = !escudo?.sagital && !escudo?.coronal
  // com mais de um plano, o que vale num corte e o encontro de todas: a volta dele, ponto a ponto
  const encontro = useMemo(
    () => (escudo?.ligada && !soAxial ? bordaDaMascara(tuboNoCorte(escudo, plano, corte, largura, altura), largura, altura) : []),
    [escudo, soAxial, plano, corte, largura, altura],
  )
  const daqui = escudo && !soAxial ? linhaDoPlano(escudo, plano) : null
  return (
    <svg viewBox={`0 0 ${largura} ${altura}`} preserveAspectRatio="none" aria-hidden="true" data-linha-escudo={plano} className="pointer-events-none absolute inset-0 h-full w-full" fill="none">
      {valeAqui && daqui && ( // o desenho deste plano, fino: as outras linhas podem apertar mais
        <polygon data-linha-do-plano points={daqui.map(([x, y]) => `${x * largura},${y * altura}`).join(' ')} stroke="#ffffff" strokeOpacity={0.45} strokeWidth={1 / porPonto} />
      )}
      {TRACOS.map(({ cor, grosso, falha }) => (
        <g key={cor} stroke={cor} strokeWidth={grosso / porPonto} strokeDasharray={falha?.map((v) => v / porPonto).join(' ')}>
          {desenho && <polyline points={desenho.map((p) => `${p.x},${p.y}`).join(' ')} />}
          {valeAqui && !soAxial && <path d={encontro.map((volta) => `M${volta.map((p) => p.join(' ')).join('L')}Z`).join('')} />}
          {valeAqui && soAxial && plano === 'axial' && corte >= escudo.corte_inicial && corte <= escudo.corte_final && (
            <polygon points={escudo.pontos.map(([x, y]) => `${x * largura},${y * altura}`).join(' ')} />
          )}
          {valeAqui && soAxial && plano !== 'axial' && faixasNoCorte(escudo, plano, corte, largura, altura).map(([x, y, l, a]) => (
            <rect key={x} x={x} y={y} width={l} height={a} />
          ))}
        </g>
      ))}
      {!desenho && naoSalva && (
        <polygon data-linha-nao-salva points={naoSalva.map(([x, y]) => `${x * largura},${y * altura}`).join(' ')} stroke="#f59e0b" strokeWidth={2 / porPonto} strokeDasharray={`${2 / porPonto} ${3 / porPonto}`} />
      )}
    </svg>
  )
}

const BOTAO = 'rounded-lg border border-base-border px-2 py-1 font-semibold text-ink hover:border-brand-hover disabled:opacity-40'
const CAMPO = 'mt-0.5 w-full rounded-md border border-base-border bg-base-surface px-1.5 py-1 text-ink'

/** o numero na tela comeca em 1, como em todo o resto */
function CampoDeCorte({ rotulo, valor, ultimo, aoMudar, parado }: { rotulo: string; valor: number; ultimo: number; aoMudar: (corte: number) => Promise<boolean>; parado: boolean }) {
  const [texto, setTexto] = useState(String(valor + 1))
  const usar = async () => {
    const pedido = Number(texto)
    const n = Number.isInteger(pedido) && pedido >= 1 ? Math.min(pedido, ultimo + 1) : valor + 1
    setTexto(String(n))
    if (n !== valor + 1 && !(await aoMudar(n - 1))) setTexto(String(valor + 1)) // nao gravou: volta ao que vale
  }
  return (
    <label className="flex-1 text-[11px] text-slate-500">
      {rotulo}
      <input type="number" min={1} max={ultimo + 1} value={texto} disabled={parado} onChange={(e) => setTexto(e.target.value)} onBlur={() => void usar()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} className={CAMPO} />
    </label>
  )
}

export default function PainelDaLinhaEscudo({ linha, nome, nomeDoPlano, corteAxial, parado, semPintura, aoDesenhar, aoContornar }: {
  linha: LinhaEscudoDaTela
  nome: string
  /** como a tela chama cada plano: em serie gravada em coronal ou sagital, o nome muda (RDX-211) */
  nomeDoPlano: (plano: PlanoDoCorte) => string
  /** o corte axial aberto; null = o plano em uso e outro */
  corteAxial: number | null
  parado: boolean
  /** linhas de estruturas que ainda nao tem pintura */
  semPintura: Escudo[]
  aoDesenhar: () => void
  aoContornar: () => void
}) {
  const t = useTranslations('Segmentacao')
  const titulo = useId()
  const [confirmar, setConfirmar] = useState(false)
  /** a outra linha (de estrutura sem pintura) que espera a confirmacao */
  const [outra, setOutra] = useState<string | null>(null)
  const { escudo, desenhando, recado, naoSalva } = linha
  // so o que mudou (RDX-211); passou do outro, os dois trocam de lugar
  const mudarCortes = (de: number, ate: number) => linha.gravar(de > ate ? { corte_inicial: ate, corte_final: de }
    : { ...(de !== escudo?.corte_inicial ? { corte_inicial: de } : {}), ...(ate !== escudo?.corte_final ? { corte_final: ate } : {}) })
  const desenhadas = escudo ? PLANOS.filter((p) => linhaDoPlano(escudo, p)).length : 0
  const ultimo = (escudo?.cortes ?? 1) - 1
  return (
    <section aria-labelledby={titulo} data-painel-escudo className="space-y-1.5 rounded-lg border border-base-border p-2">
      <h3 id={titulo} className="font-semibold text-ink">{t('escudo.titulo')}</h3>
      <p className="text-[11px] leading-snug text-slate-500">{t('escudo.dica', { nome })}</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={desenhando} onClick={aoDesenhar} disabled={parado} className={`${BOTAO} flex-1 ${desenhando ? '!border-brand bg-brand/15' : ''}`}>
          {t(desenhando ? 'escudo.cancelar' : escudo ? 'escudo.desenharOutra' : 'escudo.desenhar')}
        </button>
        {!desenhando && (
          <button type="button" onClick={aoContornar} disabled={parado} title={t('escudo.contornarDica')} className={`${BOTAO} flex-1`}>{t('escudo.contornar')}</button>
        )}
      </div>
      {desenhando && <p role="status" className="rounded-lg bg-sky-700 px-2 py-1 font-semibold text-white">{t('escudo.comoDesenhar')}</p>}
      {escudo && !desenhando && (
        <>
          <ul className="space-y-0.5" aria-label={t('escudo.planos')}>
            {PLANOS.map((plano) => {
              const tem = !!linhaDoPlano(escudo, plano)
              const qual = nomeDoPlano(plano)
              return (
                <li key={plano} data-escudo-plano={plano} data-desenhada={tem} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={tem ? 'text-brand' : 'text-slate-500'}>{tem ? '●' : '○'}</span>
                  <span className={`flex-1 ${tem ? 'text-ink' : 'text-slate-500'}`}>{t(tem ? 'escudo.planoComLinha' : 'escudo.planoSemLinha', { plano: qual })}</span>
                  {tem && desenhadas > 1 && (
                    <button type="button" disabled={parado} onClick={() => linha.apagarDoPlano(plano)} title={t('escudo.apagarDoPlano', { plano: qual })} aria-label={t('escudo.apagarDoPlano', { plano: qual })} className="text-red-600 hover:text-red-500 disabled:opacity-50 dark:text-red-300">🗑</button>
                  )}
                </li>
              )
            })}
          </ul>
          <label className="flex items-center gap-1.5 text-ink">
            <input type="checkbox" checked={escudo.ligada} disabled={parado} onChange={(e) => void linha.gravar({ ligada: e.target.checked })} className="accent-brand" />
            {t('escudo.ligada')}
          </label>
          <div className="flex gap-1.5" key={`${escudo.corte_inicial}:${escudo.corte_final}`}>
            <CampoDeCorte rotulo={t('escudo.de', { plano: nomeDoPlano('axial') })} valor={escudo.corte_inicial} ultimo={ultimo} parado={parado} aoMudar={(c) => mudarCortes(c, escudo.corte_final)} />
            <CampoDeCorte rotulo={t('escudo.ate', { total: escudo.cortes })} valor={escudo.corte_final} ultimo={ultimo} parado={parado} aoMudar={(c) => mudarCortes(escudo.corte_inicial, c)} />
          </div>
          {corteAxial !== null && (
            <div className="flex gap-1.5">
              <button type="button" disabled={parado || corteAxial > escudo.corte_final || corteAxial === escudo.corte_inicial} onClick={() => void mudarCortes(corteAxial, escudo.corte_final)} className={`${BOTAO} flex-1`}>{t('escudo.comecaAqui')}</button>
              <button type="button" disabled={parado || corteAxial < escudo.corte_inicial || corteAxial === escudo.corte_final} onClick={() => void mudarCortes(escudo.corte_inicial, corteAxial)} className={`${BOTAO} flex-1`}>{t('escudo.terminaAqui')}</button>
            </div>
          )}
          <p className="text-[11px] leading-snug text-slate-500">{t('escudo.foraDosCortes')}</p>
          <div className="flex gap-1.5">
            <button type="button" disabled={parado} onClick={() => void linha.verFora()} className={`${BOTAO} flex-1`}>{t('escudo.verFora')}</button>
            {confirmar ? (
              <button type="button" disabled={parado} onClick={() => { setConfirmar(false); void linha.apagar(nome) }} className="rounded-lg bg-red-600 px-2 py-1 font-semibold text-white disabled:opacity-50">{t('escudo.confirmarApagar')}</button>
            ) : (
              <button type="button" disabled={parado} onClick={() => setConfirmar(true)} className={`${BOTAO} !text-red-700 dark:!text-red-300`}>{t('escudo.apagar')}</button>
            )}
          </div>
        </>
      )}
      <div aria-live="polite" className="space-y-1.5">
        {recado?.texto && <p className="text-[11px] text-ink">{recado.texto}</p>}
        {naoSalva && (
          <div role="group" aria-label={t('escudo.naoSalvaTitulo')} className="space-y-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-red-700 dark:text-red-200">
            <p>{t(temDesenho(naoSalva) ? 'escudo.desenhoNaoSalvo' : 'escudo.mudancaNaoSalva')}</p>
            <div className="flex gap-1.5">
              <button type="button" disabled={parado} onClick={() => void linha.gravar(naoSalva)} className={`${BOTAO} flex-1`}>{t('pendente.tentar')}</button>
              <button type="button" disabled={parado} onClick={() => linha.esquecerNaoSalva(chaveDaEstrutura(nome))} className={BOTAO}>{t('escudo.desistir')}</button>
            </div>
          </div>
        )}
        {recado?.fora && (
          <div role="group" aria-label={t('escudo.perguntaTitulo')} className="space-y-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-ink">
            <p>{t('escudo.pergunta', { total: recado.fora.cortes, pixels: recado.fora.pixels })}</p>
            <div className="flex gap-2">
              <button type="button" disabled={parado} onClick={() => void linha.apagarFora()} className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white disabled:opacity-50">{t('escudo.apagarFora')}</button>
              <button type="button" disabled={parado} onClick={linha.esquecerRecado} className="rounded px-2 py-0.5 hover:underline">{t('escudo.deixar')}</button>
            </div>
          </div>
        )}
      </div>
      {semPintura.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] text-slate-500">{t('escudo.semPinturaLista')}</p>
          <ul className="space-y-1">
            {semPintura.map((e) => (
              <li key={chaveDaEstrutura(e.nome)} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-ink" title={e.nome}>{e.nome}</span>
                {outra === e.nome ? (
                  <button type="button" disabled={parado} onClick={() => { setOutra(null); void linha.apagar(e.nome) }} className="rounded bg-red-600 px-1.5 text-[11px] font-semibold text-white disabled:opacity-50">{t('escudo.confirmarApagar')}</button>
                ) : (
                  <button type="button" disabled={parado} onClick={() => setOutra(e.nome)} title={t('escudo.apagarDe', { nome: e.nome })} aria-label={t('escudo.apagarDe', { nome: e.nome })} className="text-red-600 hover:text-red-500 disabled:opacity-50 dark:text-red-300">🗑</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
