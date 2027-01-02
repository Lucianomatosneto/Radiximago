'use client'

/**
 * DENTE RAPIDO nas telas (RDX-178, pedido do Luciano de 27/12/2026). A tela pede um ponto de
 * cada vez; no ultimo, calcula o dente inteiro, grava como pintura e abre o 3D. Depois,
 * arrastar um ponto ou marcar um ponto a mais refaz: a gravacao anterior sai e a nova entra.
 *
 * A conta esta em lib/denteRapido.ts. Como na semente em 3D, os pontos ficam aqui, e nao no
 * pintor, que e remontado a cada corte.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { Cena, Plano2d } from '../../lib/estacao/cena'
import { caixaDoDente, type RegiaoDoDente } from '../../lib/denteRapido'
import { linhaDoPlano, tuboNaCaixa } from '../../lib/linhaEscudo'
import { useComum, type Comum, type DenteRapido } from '../../lib/pinturaNoQuadro'
import { corteDosLados, ehIncisivo, ehSuperior, marcasDe, melhorPlano, pedidosDo, raizesDe, type Pedido, type PontoDoDente } from '../../lib/roteiroDoDente'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { lugarNoPlano, voxelDoPlano, type Tamanho3d } from '../../lib/sementes3d'
import { calcularDenteEmSegundoPlano } from '../../lib/sementesEmSegundoPlano'
import Estrutura3d from '../segmentacao/Estrutura3d'
import { listarDentesRapidos, type PontosDoDente } from '../../lib/segmentacoes'
import { avisarLoteGravado, temPinturaACaminho } from '../../lib/pinturaPendente'
import { useGravarNoVolume, type Modo, type ParaGravar } from './useGravarNoVolume'

/** um ponto marcado a ate tantos cortes daqui aparece apagado, e da para arrastar */
const CORTES_PERTO = 3
/** distancia, em pontos da tela, para pegar um ponto ja marcado */
const PERTO_PX = 10
const MAX_RAIZES = 3
const ESPERA_DO_TRACO_MS = 20_000
/** o segundo clique de um duplo nao e um clique recusado */
const CLIQUE_DUPLO_MS = 500
/** por quanto tempo o aviso do clique recusado fica no quadro */
const RECUSA_MS = 8000

const iguais = (a: PontosDoDente, b: PontosDoDente | null | undefined) => !!b && JSON.stringify([a.pontos, a.raizes]) === JSON.stringify([b.pontos, b.raizes])

export function useDenteRapido({ cena, curationId, comum, mostra, aoCalibrar, aoPegarPincel }: { cena: () => Cena | null; curationId: number; comum: Comum; mostra?: Record<Plano2d, Plano2d>; aoCalibrar?: () => void
  /** larga a ferramenta da Estacao: com as Linhas na mao, o traco da linha escudo as movia (RDX-301) */
  aoPegarPincel?: () => void }): DenteRapido {
  const t = useTranslations('Segmentacao')
  const { fase, setFase, recado, setRecado, feito, pergunta, esquecerPergunta, gravar, desistir, desfazer, emDuvida, resultado } = useGravarNoVolume({ curationId, comum, quem: 'dente' })
  const [pontos, setPontos] = useState<PontoDoDente[]>([])
  const [exame, setExame] = useState<Tamanho3d | null>(null)
  const [raizesEscolhidas, setRaizes] = useState<number | null>(null)
  const [andamento, setAndamento] = useState(0)
  /** o que a conta avisou: trechos estimados e pontos que ela nao atendeu */
  const [conferir, setConferir] = useState<Pick<RegiaoDoDente, 'estimados' | 'ignorados'> | null>(null)
  /** calculada e nao gravada (rede, por exemplo): "Tentar de novo" grava a mesma */
  const [porGravar, setPorGravar] = useState<ParaGravar | null>(null)
  /** os pontos vieram do servidor, e o dente deles ja esta pintado (RDX-207) */
  const [guardado, setGuardado] = useState(false)
  const [procurando, setProcurando] = useState(false)
  /** os pontos mudaram, e o dente na tela e o da conta anterior */
  const [mudou, setMudou] = useState(false)
  const [ver3d, setVer3d] = useState<string | null>(null)
  const [escolhida] = useComum(comum, 'estrutura', null)
  const [escudos] = useComum(comum, 'escudos', [])
  const [desenhandoEscudo, setDesenhandoEscudo] = useComum(comum, 'desenhandoEscudo', false)
  const [semDentro, setSemDentro] = useComum(comum, 'semDentro', true)
  const [nomeTrocado] = useComum(comum, 'nomeTrocado', null)
  const [recuperada] = useComum(comum, 'recuperada', null)
  const [ferramenta] = useComum(comum, 'ferramenta', 'pincel')
  const [mudandoInteira, setMudandoInteira] = useComum(comum, 'mudandoInteira', false)
  const [conflitos] = useComum(comum, 'conflitos', [])
  const [, setApagada] = useComum(comum, 'apagada', null)
  /** RDX-242: com que pontos foi feito o dente que esta pintado, e os de antes de cada ajuste. Ctrl+Z volta um ajuste por vez,
   *  e so depois tira o dente. So mudam quando a gravacao da certo */
  const pintadoCom = useRef<PontosDoDente | null>(null)
  const anteriores = useRef<PontosDoDente[]>([])
  /** pontos que nao podem mais ser calculados, com a linha escudo de agora: o Ctrl+Z nao fica preso neles */
  const semVolta = useRef<PontosDoDente | null>(null)
  const conta = useRef<(() => void) | null>(null)
  const arrastando = useRef<{ i: number; antes: PontoDoDente[]; andou: boolean; plano: Plano2d } | null>(null)
  // RDX-233: o clique que nao vale diz por que, no quadro em que foi. Fora do recado da gravacao, que nao pode sumir por isso
  const [recusa, setRecusa] = useState<DenteRapido['recusa']>(null)
  const marcadoEm = useRef(0)
  useEffect(() => {
    if (!recusa) return
    const hora = setTimeout(() => setRecusa(null), RECUSA_MS)
    return () => clearTimeout(hora)
  }, [recusa])
  const doDuplo = () => Date.now() - marcadoEm.current <= CLIQUE_DUPLO_MS
  // o arrastar chega mais depressa que a tela redesenha
  const pontosRef = useRef(pontos)
  const cenaAgora = useRef(cena)
  cenaAgora.current = cena

  const chave = escolhida && chaveDaEstrutura(escolhida.nome)
  const dente = escolhida?.dente ?? null
  const escudo = escudos.find((e) => e.ligada && chaveDaEstrutura(e.nome) === chave)
  const qualEscudo = escudo && JSON.stringify([escudo.pontos, escudo.sagital ?? null, escudo.coronal ?? null, escudo.corte_inicial, escudo.corte_final])
  // "espere a conta" nao fica depois que ela para, nem "desenhe a linha" durante o desenho dela, nem o aviso de um dente no outro
  useEffect(() => setRecusa(null), [fase, ferramenta, chave, qualEscudo, desenhandoEscudo])
  const raizes = raizesEscolhidas ?? (dente ? raizesDe(dente) : 1)
  const pedidos = pedidosDo(raizes)
  const marcados = pontos.filter((p) => p.papel !== 'extra').length
  const falta: Pedido | undefined = pedidos[marcados]

  /** `melhorPlano` e o da anatomia; em serie gravada em coronal ou sagital, quem o mostra e outro quadro (RDX-211) */
  const quadroQueMostra = (p: Plano2d) => (['axial', 'sagital', 'coronal'] as const).find((q) => (mostra?.[q] ?? q) === p) ?? p

  function trocarPontos(novos: PontoDoDente[]) {
    pontosRef.current = novos
    setPontos(novos)
  }
  /** o que nao entrou deixa de esperar "Tentar de novo" */
  function largarGravacao() {
    if (porGravar) desistir()
    setPorGravar(null)
  }
  function largarConta() {
    const cancelar = conta.current
    conta.current = null
    cancelar?.()
    if (cancelar) setFase('livre')
  }
  function esquecerAjustes() {
    pintadoCom.current = null
    anteriores.current = []
  }
  function comecarDoZero() {
    largarConta()
    arrastando.current = null
    esquecerAjustes()
    trocarPontos([])
    setRaizes(null)
    setConferir(null)
    largarGravacao()
    setMudou(false)
    setGuardado(false)
    esquecerPergunta()
  }
  useEffect(() => () => { conta.current?.(); conta.current = null }, [])
  // outra estrutura: os pontos eram do outro dente. So o nome mudou: sao os mesmos (RDX-187)
  const visto = useRef({ chave, nomeTrocado })
  useEffect(() => {
    const [era, trocouAgora] = [visto.current.chave, nomeTrocado !== visto.current.nomeTrocado]
    visto.current = { chave, nomeTrocado }
    if (era === chave) return
    if (trocouAgora && nomeTrocado && nomeTrocado.de === era && chaveDaEstrutura(nomeTrocado.para) === chave) {
      setPorGravar((p) => p && { ...p, estrutura: { ...p.estrutura, nome: nomeTrocado.para } })
      return
    }
    comecarDoZero()
  }, [chave, nomeTrocado])
  // RDX-207: os pontos de outra visita, ou de antes de passar por outro dente
  const usando = ferramenta === 'dente' && !!dente
  useEffect(() => {
    if (!usando || !chave || pontosRef.current.length > 0) return
    return lerGuardados(false)
  }, [usando, chave, curationId])
  // a estrutura voltou das apagadas: valem os pontos que voltaram com ela, se havia, e nao os da tela
  const vistaVoltar = useRef(recuperada)
  useEffect(() => {
    if (recuperada === vistaVoltar.current) return
    vistaVoltar.current = recuperada
    if (recuperada?.chave === chave) return lerGuardados(true)
  }, [recuperada, chave]) // outra estrutura: a resposta ja nao e para esta
  function lerGuardados(noLugar: boolean) {
    let vale = true
    setProcurando(true)
    listarDentesRapidos(curationId).then((todos) => {
      const achado = todos.find((d) => chaveDaEstrutura(d.nome) === chave)
      const lido = cenaAgora.current()?.tamanhoDoExame()?.exame
      if (!vale || !achado || !lido || (!noLugar && pontosRef.current.length > 0)) return
      if (noLugar) comecarDoZero()
      setExame(lido)
      setRaizes(achado.raizes)
      trocarPontos(achado.pontos)
      const temTinta = achado.itens === null || achado.itens.length > 0
      setGuardado(temTinta)
      pintadoCom.current = temTinta ? { pontos: achado.pontos, raizes: achado.raizes } : null
    }).catch(() => undefined) // sem eles, marca de novo: ao gravar, o servidor diz se ja ha um dente
      .finally(() => { if (vale) setProcurando(false) })
    return () => { vale = false; setProcurando(false) }
  }
  // mudou a linha escudo: o dente calculado era o da linha anterior
  useEffect(() => {
    largarConta()
    largarGravacao()
    semVolta.current = null
    if (pontosRef.current.length > 0) setMudou(true)
  }, [qualEscudo])

  // a estrutura esta sendo apagada, ou mudando de nome: o resultado nao pode cria-la de novo
  useEffect(() => { if (mudandoInteira) largarConta() }, [mudandoInteira])

  async function salvar(previa: ParaGravar, abrir: boolean, modo: Modo = previa.modo ?? 'refazer') {
    previa.modo = modo
    setPorGravar(previa)
    if (!(await gravar(previa, escudo))) return false
    anotarGravado(previa.pontosDoDente!, modo)
    setPorGravar(null)
    setGuardado(false) // daqui em diante, quem sabe e `feito`
    if (abrir) setVer3d(previa.estrutura.nome)
    return true
  }

  function anotarGravado(novo: PontosDoDente, modo: Modo) {
    const lista = anteriores.current
    if (modo !== 'refazer') anteriores.current = [] // "Trocar" tirou a pintura de antes: nao se volta a ela por aqui
    else if (iguais(novo, lista[lista.length - 1])) lista.pop() // voltou um ajuste
    else if (pintadoCom.current && !iguais(novo, pintadoCom.current)) lista.push(pintadoCom.current)
    pintadoCom.current = novo
  }
  /** true = gravou */
  async function calcular(abrir: boolean, com: PontosDoDente = { pontos: pontosRef.current, raizes }) {
    const pontas = marcasDe(com.pontos, com.raizes)
    if (!escolhida || !pontas) return false
    const marcas = { ...pontas, dente }
    semVolta.current = com
    if (!escudo) { setRecado({ texto: t('denteRapido.faltaEscudo'), dica: true }); return false }
    setMudou(true) // ate a conta terminar
    largarGravacao()
    const lido = cena()?.tamanhoDoExame()
    const caixa = lido && caixaDoDente(marcas, escudo, lido.exame, lido.espacamento)
    if (typeof caixa === 'string') { setRecado({ texto: t(`denteRapido.${caixa}`), falha: true }); return false }
    const valores = caixa && cena()?.lerCaixa(caixa)
    semVolta.current = null
    if (!lido || !caixa || !valores) { setRecado({ texto: t('sementes3d.semExame'), falha: true }); return false }
    setRecado(null)
    setAndamento(0)
    setFase('calculando')
    const estrutura = escolhida
    const { pontos: linha, sagital, coronal, corte_inicial, corte_final, cortes, linhas, colunas } = escudo
    const esta = calcularDenteEmSegundoPlano({ valores, caixa, exame: lido.exame, espacamento: lido.espacamento, marcas, tubo: { pontos: linha, sagital, coronal, corte_inicial, corte_final, cortes, linhas, colunas } }, setAndamento)
    conta.current = esta.cancelar
    const regiao = await esta.pronto
    if (conta.current !== esta.cancelar) return false
    conta.current = null
    setFase('livre')
    if (!regiao) return false
    if (regiao.voxels === 0) { semVolta.current = com; setRecado({ texto: t('escudo.tudoFora'), falha: true }); return false }
    setConferir({ estimados: regiao.estimados, ignorados: regiao.ignorados })
    setMudou(false)
    return salvar({ regiao, exame: lido.exame, estrutura, pontosDoDente: com }, abrir)
  }

  const parado = fase !== 'livre'
  const naLinha = (p: Pick<PontoDoDente, 'coluna' | 'linha' | 'corte'>, e: Tamanho3d | null = exame) => !escudo || !e || tuboNaCaixa(escudo, e, { coluna: p.coluna, linha: p.linha, corte: p.corte, colunas: 1, linhas: 1, cortes: 1 })[0] === 1
  /** enquanto faltam pontos, o painel lembra do que ficou fora da linha; depois do ultimo, a propria conta diz */
  const temFora = useMemo(() => pontos.some((p) => p.papel !== 'extra' && !naLinha(p)), [pontos, qualEscudo, exame])
  const pintado = guardado || (!!feito && chaveDaEstrutura(feito.nome) === chave)
  // o dente saiu (o botao "Desfazer", por exemplo): os ajustes eram dele. `pintado` nao serve: na troca de nome, falha por um instante
  useEffect(() => { if (fase === 'livre' && !feito && !guardado && !porGravar) esquecerAjustes() }, [fase, feito, guardado, porGravar])
  /** os pontos para onde o Ctrl+Z volta, se ha ajuste a desfazer */
  function ajusteADesfazer(): PontosDoDente | null {
    if (!pintadoCom.current) return null
    const sePuder = (p: PontosDoDente | null) => (p && iguais(p, semVolta.current) ? null : p)
    const [naTela, ultimo] = [{ pontos: pontosRef.current, raizes }, anteriores.current[anteriores.current.length - 1] ?? null]
    // o ajuste que nao entrou (cancelado, recusado): volta ao dente pintado. A volta que nao entrou: tenta de novo
    return iguais(naTela, pintadoCom.current) || iguais(naTela, ultimo) ? sePuder(ultimo) : pintadoCom.current
  }
  const dentroDaImagem = (x: number, y: number) => x >= 0 && y >= 0 && x < 1 && y < 1
  const lados = (plano: Plano2d, e: Tamanho3d) => [plano === 'sagital' ? e.linhas : e.colunas, plano === 'axial' ? e.linhas : e.cortes]
  const voxelEm = (plano: Plano2d, corte: number, x: number, y: number, e: Tamanho3d) => {
    const [colunas, linhas] = lados(plano, e)
    return voxelDoPlano(plano, corte, Math.floor(x * colunas), Math.floor(y * linhas), e)
  }

  const nomeDo = ({ papel, raiz }: Pedido): string => {
    if (papel === 'coroa') return t(dente && ehIncisivo(dente) ? 'denteRapido.ponto.borda' : 'denteRapido.ponto.cuspide')
    if (papel === 'apice') return raizes > 1 ? t('denteRapido.ponto.apiceDe', { n: raiz, total: raizes }) : t('denteRapido.ponto.apice')
    if (papel === 'lingual') return t(dente && ehSuperior(dente) ? 'denteRapido.ponto.palatino' : 'denteRapido.ponto.lingual')
    return t(`denteRapido.ponto.${papel}`)
  }
  const onde = ({ papel }: Pedido): string => {
    if (!dente) return ''
    if (papel === 'coroa' || papel === 'apice') return t(`denteRapido.onde.${papel}${ehSuperior(dente) ? 'Superior' : 'Inferior'}`)
    if (papel === 'lingual') return t(ehSuperior(dente) ? 'denteRapido.onde.palatino' : 'denteRapido.onde.lingual')
    return t(`denteRapido.onde.${papel}`)
  }

  const botao = 'rounded-lg border border-base-border px-2 py-1.5 font-semibold text-ink hover:border-brand-hover disabled:opacity-40'
  const principal = 'flex-1 rounded-lg bg-brand px-2 py-1.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-40'
  const estimado = conferir?.estimados.map(([de, ate]) => t('denteRapido.deAte', { de: de + 1, ate: ate + 1 })).join(', ')

  const desenharLinha = () => { aoPegarPincel?.(); setDesenhandoEscudo(true) }
  function passos(): ReactNode {
    if (!escolhida || !dente) return <p role="note">{t('denteRapido.faltaDente')}</p>
    if (!escudo) {
      return (
        <div className="space-y-1.5">
          <p role="note">{t('denteRapido.faltaEscudo')}</p>
          <button type="button" onClick={desenharLinha} className={`${principal} w-full`}>{t('escudo.desenhar')}</button>
        </div>
      )
    }
    /** o axial separa dos vizinhos; o plano do comprimento do dente acompanha a raiz inclinada */
    const outroPlano = (['axial', melhorPlano('coroa', dente)] as const).find((p) => !linhaDoPlano(escudo, quadroQueMostra(p)))
    const temApice = pontos.some((p) => p.papel === 'apice')
    return (
      <>
        <div role="group" aria-label={t('denteRapido.raizes')} className="flex items-center gap-1.5">
          <span className="flex-1 text-slate-500">{t('denteRapido.raizes')}</span>
          {Array.from({ length: MAX_RAIZES }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" aria-pressed={raizes === n} disabled={parado || temApice} onClick={() => setRaizes(n)}
              className={`rounded-lg border px-2.5 py-1 font-semibold disabled:opacity-60 ${raizes === n ? 'border-brand bg-brand/15 text-ink' : 'border-base-border text-ink-2'}`}>{n}</button>
          ))}
        </div>
        {pontos.length === 0 && outroPlano && (
          <div className="space-y-1 rounded-lg border border-base-border p-2" data-sugere-linha={outroPlano}>
            <p>{t(outroPlano === 'axial' ? 'denteRapido.linhaNoAxial' : 'denteRapido.linhaNoComprimento', { plano: t(`denteRapido.plano.${outroPlano}`) })}</p>
            <button type="button" onClick={desenharLinha} disabled={parado} className={`${botao} w-full`}>{t('escudo.desenharOutra')}</button>
          </div>
        )}
        {falta ? (
          <div aria-live="polite" className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2 text-ink" data-pedido={falta.papel}>
            <p className="font-semibold">{t('denteRapido.passo', { n: marcados + 1, total: pedidos.length, nome: nomeDo(falta) })}</p>
            <p>{onde(falta)}</p>
            <p>{t('denteRapido.melhorPlano', { plano: t(`denteRapido.plano.${melhorPlano(falta.papel, dente)}`) })}</p>
            {temFora && <p className="font-semibold">{t('denteRapido.foraDaLinha')}</p>}
          </div>
        ) : (
          <div className="space-y-1.5">
            <p>{t('denteRapido.corrigir')}</p>
            <div className="flex gap-1.5">
              {[true, false].map((dentro) => (
                <button key={String(dentro)} type="button" aria-pressed={semDentro === dentro} onClick={() => setSemDentro(dentro)}
                  className={`flex-1 rounded-lg border px-2 py-1 font-semibold ${semDentro !== dentro ? 'border-base-border text-ink-2' : dentro ? 'border-green-500 bg-green-500/15 text-green-700 dark:text-green-200' : 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-200'}`}>
                  ● {t(dentro ? 'sementes.dentro' : 'sementes.fora')}
                </button>
              ))}
            </div>
          </div>
        )}
        {fase === 'calculando' && (
          <div role="status" className="space-y-1 rounded-lg bg-sky-700 px-2 py-1 font-semibold text-white">
            <p className="flex items-center justify-between gap-2">
              {t('denteRapido.calculando')}
              <button type="button" onClick={largarConta} className="underline">{t('sementes.cancelar')}</button>
            </p>
            <progress value={andamento} max={1} aria-label={t('denteRapido.andamento')} className="h-1.5 w-full" />
          </div>
        )}
        {procurando && pontos.length === 0 && <p role="status" className="font-semibold text-ink">{t('denteRapido.procurando')}</p>}
        {pergunta && porGravar && fase === 'livre' && (
          <div role="group" aria-label={t('denteRapido.perguntaTitulo')} className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void salvar(porGravar, true, 'trocar')} className={principal}>{t('denteRapido.trocar')}</button>
            {pergunta.podeSomar && <button type="button" onClick={() => void salvar(porGravar, true, 'somar')} className={botao}>{t('denteRapido.somar')}</button>}
            <button type="button" onClick={() => { largarGravacao(); esquecerPergunta(); setMudou(true) }} className={botao}>{t('denteRapido.deixar')}</button>
          </div>
        )}
        {fase === 'gravando' && <p role="status" className="font-semibold text-ink">{t('salvamento.salvando')}</p>}
        {!falta && conferir && !mudou && !parado && (
          <div role="note" className="space-y-1 text-amber-800 dark:text-amber-200">
            {estimado && <p>{t('denteRapido.estimados', { cortes: estimado })}</p>}
            {conferir.ignorados.length > 0 && <p>{t('denteRapido.ignorados', { n: conferir.ignorados.length })}</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {!falta && porGravar && !pergunta && <button type="button" onClick={() => void salvar(porGravar, true)} disabled={parado} className={principal}>{t('pendente.tentar')}</button>}
          {!falta && !porGravar && (mudou || !pintado) && <button type="button" onClick={() => void calcular(true)} disabled={parado} className={principal}>{t('denteRapido.calcular')}</button>}
          {!falta && pintado && !mudou && !porGravar && <button type="button" onClick={() => setVer3d(escolhida.nome)} disabled={parado} className={principal}>{t('denteRapido.ver3d')}</button>}
          <button type="button" onClick={() => { esquecerAjustes(); trocarPontos([]); setConferir(null); largarGravacao(); setMudou(false); esquecerPergunta() }} disabled={parado || pontos.length === 0} className={botao}>{t('denteRapido.recomecar')}</button>
        </div>
      </>
    )
  }

  /** RDX-364: o 3D tira (ou devolve) um pedaco da pintura, com os quadros parados, e eles releem o exame */
  async function mudarPelo3d<T>(nome: string, pedir: () => Promise<T>): Promise<T> {
    if (conflitos.length > 0 || mudandoInteira || parado) throw new Error(t(conflitos.length > 0 ? 'pendente.escolha' : 'inteira.aguarde'))
    const onde = { ficha: curationId, camada: 'pessoal' } as const
    setMudandoInteira(true)
    try {
      for (const ate = Date.now() + ESPERA_DO_TRACO_MS; temPinturaACaminho(onde); await new Promise((ok) => setTimeout(ok, 200))) {
        if (Date.now() > ate) throw new Error(t('sementes3d.tracoACaminho'))
      }
      return await pedir()
    } finally {
      setApagada({ chave: chaveDaEstrutura(nome) })
      avisarLoteGravado(onde, null) // na falha tambem: a resposta pode ter se perdido depois de valer
      setMudandoInteira(false)
    }
  }

  return {
    gravando: fase === 'gravando',
    controles: <div className="space-y-1.5" data-dente-rapido>{passos()}</div>,
    resultado: resultado(!(recado?.dica && ferramenta !== 'dente')),
    janela: ver3d && <Estrutura3d curationId={curationId} nome={ver3d} pessoal onFechar={() => setVer3d(null)} aoCalibrar={aoCalibrar} mudarTinta={(pedir) => mudarPelo3d(ver3d, pedir)} />,
    pressionar(plano, corte, x, y, porPonto) {
      const lido = cena()?.tamanhoDoExame()?.exame
      // RDX-233: todo clique que nao vale diz por que
      const recusado = (motivo: string) => { setRecusa({ plano, texto: t(motivo) }); return false }
      const duplo = doDuplo() // o segundo clique nao tira o aviso do primeiro, nem ganha um so dele
      if (!duplo) setRecusa(null)
      if (parado) return !duplo && recusado('denteRapido.recusa.esperaConta')
      if (!dente) return recusado('denteRapido.faltaDente')
      if (!escudo) return recusado('denteRapido.recusa.semLinha')
      if (!lido) return recusado('sementes3d.semExame')
      setExame(lido)
      const [colunas, linhas] = lados(plano, lido)
      // o ponto mais perto do clique, entre os que aparecem neste corte
      const perto = pontosRef.current
        .map((p, i) => ({ i, lugar: lugarNoPlano(plano, p, lido) }))
        .filter(({ lugar }) => Math.abs(lugar.corte - corte) <= CORTES_PERTO)
        .map(({ i, lugar }) => ({ i, px: Math.hypot((x - (lugar.u + 0.5) / colunas) * porPonto.largura, (y - (lugar.v + 0.5) / linhas) * porPonto.altura) }))
        .sort((a, b) => a.px - b.px)[0]
      if (perto && perto.px <= PERTO_PX) {
        arrastando.current = { i: perto.i, antes: pontosRef.current, andou: false, plano }
        return true
      }
      if (!dentroDaImagem(x, y)) return recusado('denteRapido.recusa.foraDaImagem')
      const voxel = voxelEm(plano, corte, x, y, lido)
      const novos = [...pontosRef.current, falta ? { ...voxel, papel: falta.papel } : { ...voxel, papel: 'extra' as const, dentro: semDentro }]
      trocarPontos(novos)
      marcadoEm.current = Date.now()
      setRecado(null)
      setRecusa(falta && !naLinha(voxel, lido) ? { plano, texto: t('denteRapido.foraDaLinha') } : null) // fica, para arrastar
      if (!falta) { void calcular(false); return false }
      // os quatro lados sao marcados no axial: leva o quadro a altura em que o dente e mais largo
      const altura = pedidos[marcados + 1]?.papel === 'mesial' ? corteDosLados(novos) : null
      if (altura !== null) cena()?.irParaCorte('axial', altura + 1)
      if (marcados + 1 === pedidos.length) void calcular(true)
      return false
    },
    arrastar(plano, corte, x, y) {
      const a = arrastando.current
      if (!a || !exame || !dentroDaImagem(x, y)) return
      const era = a.antes[a.i]
      const novo = voxelEm(plano, lugarNoPlano(plano, era, exame).corte, x, y, exame)
      const atual = pontosRef.current[a.i]
      if (novo.coluna === atual.coluna && novo.linha === atual.linha && novo.corte === atual.corte) return
      a.andou = true
      trocarPontos(pontosRef.current.map((p, i) => (i === a.i ? { ...p, ...novo } : p)))
    },
    soltar(cancelou) {
      const a = arrastando.current
      arrastando.current = null
      if (a && !a.andou && !cancelou && !(doDuplo() && a.i === a.antes.length - 1)) {
        // clique em cima de um ponto ja marcado (ou de um corte vizinho): pega para arrastar, e nao marca outro
        const deste = a.antes[a.i]
        const raiz = a.antes.slice(0, a.i + 1).filter((p) => p.papel === 'apice').length
        const nome = deste.papel === 'extra' ? t('denteRapido.recusa.pontoAMais') : nomeDo({ papel: deste.papel, raiz })
        setRecusa({ plano: a.plano, texto: falta ? t('denteRapido.recusa.jaTemPontoEFalta', { nome, falta: nomeDo(falta) }) : t('denteRapido.recusa.jaTemPonto', { nome }) })
      }
      if (!a?.andou) return
      if (cancelou) { trocarPontos(a.antes); return }
      setRecusa(null) // o ponto que estava fora da linha pode ter entrado; se nao, o painel lembra
      setRecado(null)
      if (!falta) void calcular(false)
    },
    recusar(plano, motivo) { if (!doDuplo()) setRecusa({ plano, texto: t(`denteRapido.recusa.${motivo}`) }) },
    recusa: ferramenta === 'dente' ? recusa : null,
    voltar() {
      if (parado) return true
      const volta = ajusteADesfazer()
      if (volta && escolhida) {
        const { nome } = escolhida
        trocarPontos(volta.pontos)
        setRaizes(volta.raizes)
        void calcular(false, volta).then((certo) => { if (certo) setRecado({ texto: t('denteRapido.ajusteDesfeito', { nome }) }) })
        return true
      }
      if (feito && chaveDaEstrutura(feito.nome) === chave) { void desfazer(); return true } // a gravacao inteira, de uma vez
      // ficou sem resposta, e pode ter entrado: sai o dente, e nao o ultimo ponto
      if (escolhida && porGravar && emDuvida(escolhida.nome)) {
        void desfazer(escolhida.nome).then((certo) => { if (certo) { largarGravacao(); setMudou(true) } })
        return true
      }
      // o dente de outra visita: nada foi feito agora, e o ultimo ponto dele nao e para sair
      if (pontosRef.current.length === 0 || (guardado && (!mudou || iguais({ pontos: pontosRef.current, raizes }, pintadoCom.current)))) return false
      trocarPontos(pontosRef.current.slice(0, -1))
      largarGravacao()
      setConferir(null)
      setMudou(true)
      return true
    },
    camada({ plano, corte, largura, altura, porPonto }) {
      if (!exame) return null
      const [colunas, linhas] = lados(plano, exame)
      let raiz = 0
      return (
        <svg viewBox={`0 0 ${largura} ${altura}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
          {pontos.map((p, i) => {
            if (p.papel === 'apice') raiz += 1
            const lugar = lugarNoPlano(plano, p, exame)
            const longe = Math.abs(lugar.corte - corte)
            if (longe > CORTES_PERTO) return null
            const [cx, cy] = [((lugar.u + 0.5) * largura) / colunas, ((lugar.v + 0.5) * altura) / linhas]
            const cor = p.papel !== 'extra' ? '#fbbf24' : p.dentro ? '#22c55e' : '#ef4444'
            return (
              <g key={i} data-ponto-dente={p.papel} opacity={longe ? 0.45 : 1}>
                <circle cx={cx} cy={cy} r={5 / porPonto} fill={cor} stroke="#0b1220" strokeWidth={1.5 / porPonto} />
                {p.papel !== 'extra' && (
                  <text x={cx + 8 / porPonto} y={cy + 4 / porPonto} fontSize={12 / porPonto} fontWeight={700} fill="#ffffff" stroke="#0b1220" strokeWidth={3 / porPonto} paintOrder="stroke">
                    {t(`denteRapido.letra.${p.papel === 'lingual' && dente && ehSuperior(dente) ? 'palatino' : p.papel}`)}{p.papel === 'apice' && raizes > 1 ? raiz : ''}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )
    },
  }
}
