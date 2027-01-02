'use client'

/**
 * TINTA QUE PARECE FORA DO DENTE (RDX-364), na janela 3D da estrutura. O Radix aponta pedacos (lib/tintaFora.ts) e
 * a pessoa decide um por um: tirar ou manter. Nada sai sozinho. O pedaco escolhido aparece em destaque no 3D e nos
 * tres cortes, aqui mesmo.
 *
 * TINTA QUE FALTA NA BORDA (RDX-366): o caminho contrario. O Radix propoe a tinta que falta (lib/completarTinta.ts), em
 * previa, e a pessoa acrescenta ou deixa como esta. Ficam juntas porque "Desfazer" e um so: volta tudo o que mudou por
 * esta janela, na ordem que for.
 */
import { useEffect, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { buscarEstrutura3d, desempacotarVoxels, empacotarVoxels, type Estrutura3d } from '../../lib/segmentacao3d'
import { desempacotarTons } from '../../lib/densidade3d'
import { devolverPedacos, porPedaco, tirarPedaco, type CorteSemPedaco } from '../../lib/segmentacoes'
import { escalaDaConta, type EscalaDaConta } from '../../lib/escalaDoDente'
import { completarEmSegundoPlano, type Conta } from '../../lib/sementesEmSegundoPlano'
import { meioDe, partes, sugerirTintaFora, type Pedaco } from '../../lib/tintaFora'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, FOCO } from '../estacao/estilo'
import { COR_DO_PEDACO } from './CortesDoPedaco'
import type { PedacoNo3d } from './cena3dEstrutura'

/** grava com a pintura parada e relê os quadros depois; recusa, com o motivo, se a pessoa esta no meio de outra coisa */
export type MudarTinta = <T>(pedir: () => Promise<T>) => Promise<T>
/** o que a janela mostra do pedaco escolhido */
export interface PedacoEscolhido { no3d: PedacoNo3d; tinta: Uint8Array; tons: Int16Array; centro: [number, number, number] }

interface Achados { dados: Estrutura3d; tinta: Uint8Array; tons: Int16Array; pedacos: Pedaco[]; aMais: number }
/** a tinta proposta, ainda fora da pintura */
interface Proposta { dados: Estrutura3d; novos: Uint8Array; quantos: number }
type Decisao = 'tirado' | 'mantido'

/** mais que isto da pintura apontada: a conta nao serve para este exame */
const PARTE_MAXIMA = 0.4

/** sem resposta, ou falha do servidor: o pedido pode ter valido assim mesmo */
const semCerteza = (e: unknown) => { const { status } = e as { status?: number }; return status === undefined || status >= 500 }

/** entre o primeiro e o ultimo corte axial pintados, ha algum sem tinta? */
function faltaCorte(tinta: Uint8Array, [nx, ny, nz]: [number, number, number]): boolean {
  const plano = nx * ny
  const cheios = Array.from({ length: nz }, (_, z) => tinta.subarray(z * plano, (z + 1) * plano).includes(1))
  return cheios.slice(cheios.indexOf(true), cheios.lastIndexOf(true)).includes(false)
}

export default function ProcurarTintaFora({ curationId, nome, pessoal, mudarTinta, aoEscolher, aoMudar }: {
  curationId: number
  nome: string
  pessoal: boolean
  mudarTinta: MudarTinta
  aoEscolher: (p: PedacoEscolhido | null) => void
  /** a pintura mudou: montar o 3D de novo */
  aoMudar: () => void
}) {
  const t = useTranslations('Segmentacao.tres.fora')
  const formato = useFormatter()
  const comEscala = useMarcaDeEscala()
  const [fase, setFase] = useState<'livre' | 'procurando' | 'completando' | 'gravando'>('livre')
  const [achados, setAchados] = useState<Achados | null>(null)
  const [proposta, setProposta] = useState<Proposta | null>(null)
  /** a conta usou pontos da imagem, e nao milimetros: por que */
  const [emPontos, setEmPontos] = useState<EscalaDaConta['emPontos']>(null)
  const conta = useRef<Conta<Uint8Array> | null>(null)
  const [decisoes, setDecisoes] = useState<Record<number, Decisao>>({})
  const [escolhido, setEscolhido] = useState<number | null>(null)
  const [recado, setRecado] = useState<{ texto: string; falha?: boolean } | null>(null)
  /** por corte: como estava antes da primeira mudanca por esta janela, e a versao de agora */
  const mudados = useRef(new Map<number, CorteSemPedaco>())
  const [daParaDesfazer, setDaParaDesfazer] = useState(false)
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; conta.current?.cancelar() } }, [])
  const ocupado = fase !== 'livre'
  const respostas = useRef<HTMLDivElement>(null)
  const botaoCompletar = useRef<HTMLButtonElement>(null)
  /** a proposta saiu da tela com o botao que tinha o foco: o foco volta ao que a abriu */
  const tinhaProposta = useRef(false)
  useEffect(() => {
    if (proposta) { tinhaProposta.current = true; return }
    if (!tinhaProposta.current || ocupado) return
    tinhaProposta.current = false
    if (!document.activeElement || document.activeElement === document.body) botaoCompletar.current?.focus()
  }, [proposta, ocupado])
  // a lista nasce abaixo do que se ve do painel, e a pessoa nao saberia que ha o que responder
  useEffect(() => { if (achados || proposta) respostas.current?.scrollIntoView?.({ block: 'nearest' }) }, [achados, proposta])

  function escolher(i: number | null, de = achados) {
    setEscolhido(i)
    const p = i === null ? null : de?.pedacos[i]
    if (!p || !de) { aoEscolher(null); return }
    const voxels = new Uint8Array(de.tinta.length)
    p.voxels.forEach((v) => { voxels[v] = 1 })
    aoEscolher({ no3d: { voxels, dimensoes: de.dados.dimensoes, espacamento: de.dados.espacamento_mm, origem: de.dados.origem_mm }, tinta: de.tinta, tons: de.tons, centro: p.centro })
  }

  function recomecar(nova: 'procurando' | 'completando') {
    setFase(nova)
    setRecado(null)
    setAchados(null)
    setProposta(null)
    setEmPontos(null)
    setDecisoes({})
    escolher(null)
  }

  async function completar() {
    recomecar('completando')
    try {
      const dados = await buscarEstrutura3d(curationId, nome, false, pessoal, false, true, true)
      if (!vivo.current) return
      const total = dados.dimensoes.reduce((a, b) => a * b, 1)
      const tinta = desempacotarVoxels(dados.dados, total)
      const tons = desempacotarTons(dados.tons_da_caixa ?? '')
      if (faltaCorte(tinta, dados.dimensoes)) { setRecado({ texto: t('faltaCorte') }); return }
      const escala = escalaDaConta(dados, tinta)
      conta.current = completarEmSegundoPlano({ tinta, tons, ocupados: desempacotarVoxels(dados.ocupados ?? '', total), dimensoes: dados.dimensoes, espacamento: escala.espacamento })
      const novos = await conta.current.pronto
      if (!vivo.current) return
      setEmPontos(escala.emPontos)
      const pedacos = novos && partes(novos, dados.dimensoes)
      if (!novos || !pedacos) { setRecado({ texto: t('naoServe') }); return }
      if (pedacos.length === 0) { setRecado({ texto: t('nadaFalta') }); return }
      const maior = pedacos.reduce((a, b) => (b.length > a.length ? b : a))
      setProposta({ dados, novos, quantos: pedacos.reduce((s, p) => s + p.length, 0) })
      aoEscolher({ no3d: { voxels: novos, dimensoes: dados.dimensoes, espacamento: dados.espacamento_mm, origem: dados.origem_mm }, tinta, tons, centro: meioDe(maior, dados.dimensoes) })
    } catch (e) {
      if (vivo.current) setRecado({ texto: (e as Error).message, falha: true })
    } finally {
      conta.current = null
      if (vivo.current) setFase('livre')
    }
  }

  async function procurar() {
    recomecar('procurando')
    try {
      // sem os cortes preenchidos: so o que a pessoa pintou pode sair
      const dados = await buscarEstrutura3d(curationId, nome, false, pessoal, false, true)
      await new Promise((ok) => setTimeout(ok, 30)) // "Procurando…" aparece antes da conta
      if (!vivo.current) return
      const tinta = desempacotarVoxels(dados.dados, dados.dimensoes.reduce((a, b) => a * b, 1))
      const tons = desempacotarTons(dados.tons_da_caixa ?? '')
      if (faltaCorte(tinta, dados.dimensoes)) { setRecado({ texto: t('faltaCorte') }); return }
      const escala = escalaDaConta(dados, tinta)
      const r = sugerirTintaFora(tinta, tons, dados.dimensoes, escala.espacamento)
      setEmPontos(escala.emPontos)
      const apontados = r?.pedacos.reduce((s, p) => s + p.voxels.length, 0) ?? 0
      if (!r || apontados > PARTE_MAXIMA * dados.voxels_pintados) { setRecado({ texto: t('naoServe') }); return }
      if (r.pedacos.length === 0) { setRecado({ texto: t('nada') }); return }
      const novos = { dados, tinta, tons, ...r }
      setAchados(novos)
      escolher(0, novos)
    } catch (e) {
      if (vivo.current) setRecado({ texto: (e as Error).message, falha: true })
    } finally {
      if (vivo.current) setFase('livre')
    }
  }

  /** o primeiro ainda sem resposta, depois deste */
  function seguir(depois: Record<number, Decisao>, i: number) {
    setDecisoes(depois)
    const faltam = achados!.pedacos.map((_, k) => k).filter((k) => !depois[k])
    escolher(faltam.find((k) => k > i) ?? faltam[0] ?? null)
  }

  async function gravar(pedir: typeof tirarPedaco, dados: Estrutura3d, voxels: Uint8Array, depois: (mudou: boolean) => void) {
    setFase('gravando')
    setRecado(null)
    try {
      const inicio = dados.origem_mm.map((o, e) => Math.round(o / dados.espacamento_mm[e])) as [number, number, number]
      const itens = await mudarTinta(() => pedir(curationId, nome, pessoal, { dimensoes: dados.dimensoes, inicio, dados: empacotarVoxels(voxels) }))
      // alguem pintou num destes cortes desde a mudanca anterior: juntar as duas apagaria esse traco ao desfazer
      const noMeio = itens.some((c) => { const antes = mudados.current.get(c.id); return !!antes && c.versao_antes !== antes.versao })
      if (noMeio) mudados.current.clear()
      for (const { versao_antes: _, ...c } of itens) mudados.current.set(c.id, { ...c, anterior: mudados.current.get(c.id)?.anterior ?? c.anterior })
      if (!vivo.current) return
      setDaParaDesfazer(mudados.current.size > 0)
      depois(itens.length > 0)
      if (noMeio) setRecado({ texto: t('pintouNoMeio') })
      aoMudar()
    } catch (e) {
      if (!vivo.current) return
      setRecado({ texto: (e as Error).message, falha: true })
      if (semCerteza(e)) aoMudar() // pode ter saido: o 3D mostra como ficou
    } finally {
      if (vivo.current) setFase('livre')
    }
  }

  function tirar(i: number) {
    const { dados, tinta, pedacos } = achados!
    const voxels = new Uint8Array(tinta.length)
    pedacos[i].voxels.forEach((v) => { voxels[v] = 1 })
    return gravar(tirarPedaco, dados, voxels, (mudou) => {
      if (!mudou) setRecado({ texto: t('jaTinhaSaido') }) // a resposta anterior se perdeu, ou saiu em outra janela
      seguir({ ...decisoes, [i]: 'tirado' }, i)
    })
  }

  function largarProposta() {
    setProposta(null)
    setEmPontos(null)
    aoEscolher(null)
  }
  const acrescentar = ({ dados, novos }: Proposta) => gravar(porPedaco, dados, novos, (mudou) => {
    setRecado({ texto: t(mudou ? 'acrescentada' : 'jaTinhaEntrado') })
    largarProposta()
  })

  async function desfazer() {
    setFase('gravando')
    setRecado(null)
    try {
      await mudarTinta(() => devolverPedacos(curationId, nome, pessoal, [...mudados.current.values()]))
      mudados.current.clear()
      if (!vivo.current) return
      setDaParaDesfazer(false)
      setDecisoes((d) => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== 'tirado')))
      setRecado({ texto: t('devolvido') })
      aoMudar()
    } catch (e) {
      if (!vivo.current) return
      if ((e as { status?: number }).status === 409) { // alguem pintou depois: insistir nao adianta
        mudados.current.clear()
        setDaParaDesfazer(false)
        setRecado({ texto: t('pintouDepois'), falha: true })
      } else setRecado({ texto: (e as Error).message, falha: true })
      if (semCerteza(e)) aoMudar()
    } finally {
      if (vivo.current) setFase('livre')
    }
  }

  const tamanho = (voxels: number, dados: Estrutura3d) => comEscala(t('tamanho', { mm3: formato.number(voxels * dados.espacamento_mm.reduce((a, b) => a * b, 1), { maximumFractionDigits: 1 }) }), dados.calibrado)
  const avisoDaConta = emPontos && <p className="text-amber-200">{t(emPontos)}</p>
  const acabou = !!achados && achados.pedacos.every((_, i) => decisoes[i])

  return (
    <section className="space-y-1.5" data-tinta-fora aria-busy={ocupado}>
      <h3 className="font-semibold text-white">{t('tituloFalta')}</h3>
      <p className="text-slate-300">{t('explicaFalta')}</p>
      <button ref={botaoCompletar} type="button" onClick={() => void completar()} disabled={ocupado} className={BOTAO_SECUNDARIO}>{t('completar')}</button>
      {proposta && (
        <div ref={respostas} className="space-y-1.5 rounded-lg border border-white/40 bg-white/[0.08] px-2 py-1.5">
          <p role="status" className="text-slate-200">{t('proposta', { tamanho: tamanho(proposta.quantos, proposta.dados) })}</p>
          {avisoDaConta}
          <div className="flex gap-1">
            <button type="button" onClick={() => void acrescentar(proposta)} disabled={ocupado} className={`flex-1 rounded-lg border border-white/20 px-2 py-1 font-semibold text-white hover:bg-white/10 disabled:opacity-50 ${FOCO}`}>{t('acrescentar')}</button>
            <button type="button" onClick={largarProposta} disabled={ocupado} className={`flex-1 rounded-lg px-2 py-1 ${ALTERNAR_DESLIGADO} disabled:opacity-50 ${FOCO}`}>{t('deixar')}</button>
          </div>
        </div>
      )}
      <h3 className="pt-2 font-semibold text-white">{t('titulo')}</h3>
      <p className="text-slate-300">{t('explica')}</p>
      <button type="button" onClick={() => void procurar()} disabled={ocupado} className={achados ? BOTAO_SECUNDARIO : BOTAO_PRINCIPAL}>{t(achados ? 'deNovo' : 'procurar')}</button>
      <p role="status" className="text-slate-200 empty:hidden">{fase === 'procurando' ? t('procurando') : fase === 'completando' ? t('completando') : fase === 'gravando' ? t('gravando') : ''}</p>
      {recado && <p role={recado.falha ? 'alert' : 'status'} className={recado.falha ? 'text-amber-200' : 'text-slate-200'}>{recado.texto}</p>}
      {!proposta && !achados && avisoDaConta}
      {achados && (
        <div ref={respostas} className="space-y-1.5">
          <p role="status" className="text-slate-200">{t(acabou ? 'acabou' : 'achou', { total: achados.pedacos.length })}</p>
          {avisoDaConta}
          <ul className="space-y-1">
            {achados.pedacos.map((p, i) => {
              const quem = t('pedaco', { n: i + 1 })
              return (
                <li key={i} className={`rounded-lg border px-2 py-1.5 ${escolhido === i ? 'border-white/40 bg-white/[0.08]' : 'border-white/10'}`}>
                  <button type="button" aria-pressed={escolhido === i} onClick={() => escolher(escolhido === i ? null : i)} disabled={decisoes[i] === 'tirado'} className={`flex w-full items-center gap-2 rounded text-left ${FOCO}`}>
                    <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/60" style={{ background: escolhido === i ? COR_DO_PEDACO : 'transparent' }} />
                    <span className="min-w-0 flex-1">{quem} · {tamanho(p.voxels.length, achados.dados)}</span>
                    {decisoes[i] && <span className="font-semibold text-white">{t(decisoes[i])}</span>}
                  </button>
                  {decisoes[i] !== 'tirado' && (
                    <div className="mt-1 flex gap-1">
                      <button type="button" aria-label={t('tirarQual', { pedaco: quem })} onClick={() => void tirar(i)} disabled={ocupado} className={`flex-1 rounded-lg border border-white/20 px-2 py-1 font-semibold text-white hover:bg-white/10 disabled:opacity-50 ${FOCO}`}>{t('tirar')}</button>
                      <button type="button" aria-label={t('manterQual', { pedaco: quem })} aria-pressed={decisoes[i] === 'mantido'} onClick={() => seguir({ ...decisoes, [i]: 'mantido' }, i)} disabled={ocupado} className={`flex-1 rounded-lg px-2 py-1 ${decisoes[i] === 'mantido' ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} disabled:opacity-50 ${FOCO}`}>{t('manter')}</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {achados.aMais > 0 && <p className="text-slate-300">{t('aMais', { total: achados.aMais })}</p>}
        </div>
      )}
      {daParaDesfazer && <button type="button" onClick={() => void desfazer()} disabled={ocupado} className={BOTAO_SECUNDARIO}>{t('desfazer')}</button>}
    </section>
  )
}
