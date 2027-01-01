'use client'

/**
 * GRAVAR UMA REGIAO DO VOLUME NA PINTURA (RDX-042): muitos cortes de uma vez, com os quadros
 * parados, nova tentativa quando a rede cai e um "Desfazer" so para tudo. Usado pela semente
 * em 3D e pelo dente rapido (RDX-178).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { codificar, decodificarOuNulo } from '../../lib/mascaraPng'
import { useComum, type Comum, type EstruturaEscolhida } from '../../lib/pinturaNoQuadro'
import { avisarGravadaPorFora, avisarLoteGravado, avisarLoteNaoEnviado, esquecerLoteParado, segurarSaida, temPinturaACaminho, type FerramentaDeLote } from '../../lib/pinturaPendente'
import { tirarNovosDeFora, tuboNoCorte } from '../../lib/linhaEscudo'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { desfazerVariosCortes, listarDentesRapidos, listarSegmentacoesPessoais, pintarVariosCortes, PRAZO_DO_LOTE_MS, tamanhoDaMascara, type CorteDoLote, type Escudo, type PontosDoDente, type Segmentacao } from '../../lib/segmentacoes'
import { noPlano, type Regiao3d, type Tamanho3d } from '../../lib/sementes3d'

const ESPERA_DO_TRACO_MS = 20_000
/** a rede caiu ou o servidor falhou: tenta de novo sozinho, com os quadros parados */
const ESPERAS_MS = [1000, 4000]
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** sem resposta, ou falha do servidor: o pedido pode ter sido gravado assim mesmo */
const semCerteza = (e: unknown) => { const { status } = e as { status?: number }; return status === undefined || status >= 500 }
async function insistir<T>(pedir: (tentativa: number) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await pedir(i)
    } catch (e) {
      if (!semCerteza(e) || i >= ESPERAS_MS.length) throw e
      await pausa(ESPERAS_MS[i])
    }
  }
}

/** `total` e exatamente o que ha em `a` ou em `b`? */
async function ehSoma(total: string, a: string | undefined, b: string, largura: number, altura: number): Promise<boolean> {
  const [t, x, y] = await Promise.all([total, a, b].map((m) => (m ? decodificarOuNulo(m, largura, altura) : null)))
  return !!t && !!y && (!a || !!x) && t.every((v, i) => v === (x?.[i] || y[i] ? 1 : 0))
}

/** refazer apagaria o trabalho da pessoa: nada foi gravado, e tudo ficou como estava */
class PintouDepois extends Error {
  /** a tela pergunta o que fazer com a pintura que ja esta la */
  constructor(texto: string, readonly pergunta?: Pergunta) { super(texto) }
}
/** `podeSomar`: a pintura e de antes, e nao um dente rapido que ficaria por baixo do novo */
export interface Pergunta { podeSomar: boolean }
/** `refazer`: no lugar da gravacao anterior desta ferramenta; `trocar`: no lugar de tudo o que ha na estrutura */
export type Modo = 'somar' | 'refazer' | 'trocar'

/** o que e preciso para saber, depois, o que uma gravacao mudou */
interface Enviada {
  exame: Tamanho3d
  estrutura: EstruturaEscolhida
  /** ja tentou gravar: o que havia em cada corte antes, para "Desfazer" */
  antes?: Map<number, Segmentacao>
  /** o que foi mandado nessa tentativa */
  enviados?: CorteDaRegiao[]
  /** entrou, com certeza: corte que falta agora foi a pessoa que apagou */
  entrou?: boolean
}
export interface ParaGravar extends Enviada {
  regiao: Regiao3d
  /** dente rapido: os pontos vao junto, para reabrir o exame com eles */
  pontosDoDente?: PontosDoDente
  /** o que a pessoa escolheu para esta: "Tentar de novo" repete a escolha */
  modo?: Modo
  /** `trocar`: o que havia na estrutura quando a pessoa mandou tirar */
  aTirar?: Segmentacao[]
}
interface CorteDaRegiao { plano: 'axial'; corte: number; mascara: string }

export function useGravarNoVolume({ curationId, comum, quem }: { curationId: number; comum: Comum; quem: FerramentaDeLote }) {
  const t = useTranslations('Segmentacao')
  const [fase, setFase] = useState<'livre' | 'calculando' | 'gravando'>('livre')
  const [recado, setRecado] = useState<{ texto: string; falha?: boolean; dica?: boolean } | null>(null)
  const [pergunta, setPergunta] = useState<Pergunta | null>(null)
  const [feito, setFeito] = useState<{ nome: string; itens: CorteDoLote[] } | null>(null)
  const [gravandoEscudo] = useComum(comum, 'gravandoEscudo', false)
  const [conflitos] = useComum(comum, 'conflitos', [])
  const [mudandoInteira] = useComum(comum, 'mudandoInteira', false)
  const [renomeando] = useComum(comum, 'renomeando', null)
  const [, setApagada] = useComum(comum, 'apagada', null)
  const [escolhida] = useComum(comum, 'estrutura', null)
  /** as estruturas em que "Desfazer" ficou sem resposta: pode ja ter valido */
  const desfezSemResposta = useRef(new Set<string>())
  /** por estrutura: a gravacao que ficou sem resposta. Pode ter entrado, e a proxima nao pode so somar a ela */
  const duvidas = useRef(new Map<string, Enviada>())
  /** por estrutura: a ultima gravacao, para refazer mesmo depois de passar por outro dente */
  const gravadas = useRef(new Map<string, { itens: CorteDoLote[]; enviada: Enviada }>())
  /** as estruturas em que a pessoa pintou depois da gravacao: refazer apagaria, ou somaria ao, trabalho dela */
  const pintouDepois = useRef(new Set<string>())
  /** as estruturas que tomaram o lugar de outra pintura: "Desfazer" nao a traz de volta (RDX-219) */
  const trocadas = useRef(new Set<string>())
  /** as estruturas em que a pessoa escolheu somar o dente ao que ja havia */
  const escolheuSomar = useRef(new Set<string>())
  // a gravacao pode comecar sozinha, segundos depois do clique (dente rapido): vale o de agora
  const agora = useRef({ conflitos, mudandoInteira, renomeando, gravandoEscudo })
  agora.current = { conflitos, mudandoInteira, renomeando, gravandoEscudo }

  /** quantas vezes a pessoa largou o lote: se foi durante a gravacao, a falha ja nao e da ferramenta */
  const largadas = useRef(0)
  /** a pessoa largou o que nao entrou: o selo nao pode continuar dizendo "Nao foi salvo" */
  const desistir = () => { largadas.current += 1; esquecerLoteParado({ ficha: curationId, camada: 'pessoal' }, quem) }
  const aoFechar = useRef(desistir)
  aoFechar.current = desistir
  useEffect(() => () => aoFechar.current(), [])

  /** o traco que ainda esta a caminho do servidor chega antes; depois, `gravar` */
  async function comATelaParada(nome: string, gravar: (enviando: () => void) => Promise<void>, desfazendo = false): Promise<boolean> {
    if (agora.current.conflitos.length > 0) { setRecado({ texto: t('pendente.escolha') }); return false }
    // gravar agora criaria de novo a estrutura que esta sendo apagada, ou mudando de nome (RDX-086)
    if (agora.current.mudandoInteira) { setRecado({ texto: t(agora.current.renomeando?.salvando ? 'nome.aguarde' : agora.current.gravandoEscudo ? 'escudo.aguarde' : 'inteira.aguarde') }); return false }
    setRecado(null)
    setPergunta(null)
    setFase('gravando')
    let soltar: (() => void) | undefined
    let enviou = false
    const largadasAntes = largadas.current
    /** null = o servidor recusou, e tudo ficou como estava */
    let certo: boolean | null = false
    try {
      for (const ate = Date.now() + ESPERA_DO_TRACO_MS; temPinturaACaminho({ ficha: curationId, camada: 'pessoal' }); await pausa(200)) {
        if (Date.now() > ate) throw new Error(t('sementes3d.tracoACaminho'))
      }
      soltar = segurarSaida()
      await gravar(() => { enviou = true })
      certo = true
    } catch (e) {
      const talvez = enviou && !(e instanceof PintouDepois) && semCerteza(e)
      if ((desfazendo && !talvez) || e instanceof PintouDepois) certo = null // a pintura gravada continua la: o selo nao muda
      if (e instanceof PintouDepois) setPergunta(e.pergunta ?? null)
      setRecado({ texto: talvez ? `${(e as Error).message} ${t('sementes3d.duvida')}` : (e as Error).message, falha: true })
    } finally {
      // Tambem na falha: a resposta pode ter se perdido depois de gravar, e pintar sobre
      // o desenho velho apagaria o que entrou. Os quadros so voltam a aceitar traco
      // quando a lista nova chegar.
      const dono = desfazendo || largadas.current !== largadasAntes ? undefined : quem
      if (enviou) {
        setApagada({ chave: chaveDaEstrutura(nome) }) // a secao dela nos outros planos tambem mudou
        avisarLoteGravado({ ficha: curationId, camada: 'pessoal' }, certo, dono)
      } else if (!desfazendo && certo !== null) avisarLoteNaoEnviado({ ficha: curationId, camada: 'pessoal' }, dono) // falhou antes: sem rede, por exemplo
      soltar?.()
      setFase('livre')
    }
    return certo === true
  }

  /** tira a gravacao de varios cortes; recusa se alguem pintou neles depois */
  async function voltarAtras(nome: string, itens: CorteDoLote[]) {
    try {
      await insistir(async (tentativa) => {
        try {
          await desfazerVariosCortes(curationId, itens)
        } catch (e) {
          if ((tentativa === 0 && !desfezSemResposta.current.has(chaveDaEstrutura(nome))) || (e as { status?: number }).status !== 409) throw e
          // recusou a repeticao: a primeira pode ter valido, e so a resposta se perdeu
          const agora = new Map((await listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS)).map((s) => [s.id, s.mascara]))
          if (!itens.every((i) => (agora.get(i.id) ?? null) === i.anterior)) throw e
        }
      })
    } catch (e) {
      if ((e as { status?: number }).status === 409) { // mudou depois: insistir nao adianta
        setFeito(null)
        gravadas.current.delete(chaveDaEstrutura(nome))
        pintouDepois.current.add(chaveDaEstrutura(nome))
      }
      if (semCerteza(e)) desfezSemResposta.current.add(chaveDaEstrutura(nome))
      throw e
    }
    desfezSemResposta.current.delete(chaveDaEstrutura(nome))
    gravadas.current.delete(chaveDaEstrutura(nome))
    setFeito(null)
  }

  /** a pintura desta estrutura em cada corte axial; ha nomes repetidos: vale a primeira, como no servidor */
  async function pinturasDe(nome: string) {
    const achadas = new Map<number, Segmentacao>()
    for (const s of await listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS)) {
      if (s.plano === 'axial' && typeof s.corte === 'number' && chaveDaEstrutura(s.nome) === chaveDaEstrutura(nome) && !achadas.has(s.corte)) achadas.set(s.corte, s)
    }
    return achadas
  }

  const temPintura = async (chave: string) =>
    (await insistir(() => listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS))).some((s) => chaveDaEstrutura(s.nome) === chave && s.pixels !== 0)

  /** os cortes que uma gravacao sem resposta chegou a mudar */
  async function oQueEntrou({ exame, estrutura: { nome }, antes, enviados = [], entrou }: Enviada): Promise<CorteDoLote[]> {
    const { largura, altura } = tamanhoDaMascara(exame.colunas, exame.linhas)
    const itens: CorteDoLote[] = []
    let faltou = false
    const depois = await insistir(() => pinturasDe(nome))
    for (const { corte, mascara } of enviados) {
      const [era, esta] = [antes?.get(corte), depois.get(corte)]
      if (!esta || esta.mascara === era?.mascara) {
        faltou ||= !!entrou && !(era && await ehSoma(era.mascara, era.mascara, mascara, largura, altura)) // ja estava tudo pintado antes
        continue
      }
      if (!(await ehSoma(esta.mascara, era?.mascara, mascara, largura, altura))) { // tem traco da pessoa
        pintouDepois.current.add(chaveDaEstrutura(nome))
        return []
      }
      itens.push({ id: esta.id, versao: esta.atualizado_em ?? '', anterior: era?.mascara ?? null })
    }
    if (faltou && itens.length > 0) { // apagou um corte inteiro, e deixou os outros
      pintouDepois.current.add(chaveDaEstrutura(nome))
      return []
    }
    return itens
  }

  /** Antes de refazer: tira a gravacao anterior desta estrutura. Devolve se tirou algo. Se a
   *  pessoa pintou nela depois, recusa, agora e nas proximas vezes, ate a estrutura ser apagada. */
  async function tirarAnterior(previa: ParaGravar, enviando: () => void): Promise<boolean> {
    const { nome } = previa.estrutura
    const chave = chaveDaEstrutura(nome)
    const duvida = duvidas.current.get(chave)
    let itens = duvida ? await oQueEntrou(duvida) : gravadas.current.get(chave)?.itens
    if (!itens && !pintouDepois.current.has(chave)) { // gravada noutra visita, por exemplo: o servidor sabe (RDX-207)
      const guardado = (await insistir(() => listarDentesRapidos(curationId))).find((d) => chaveDaEstrutura(d.nome) === chave)
      if (guardado?.itens === null) pintouDepois.current.add(chave)
      itens = guardado?.itens ?? []
    }
    itens ??= []
    // tambem depois de uma troca que nao entrou: o que ela ia tirar continua la
    if (itens.length === 0 && !pintouDepois.current.has(chave) && !escolheuSomar.current.has(chave) && await temPintura(chave)) {
      trocadas.current.delete(chave) // a troca que ficou em duvida nao entrou: a pintura de antes continua aqui
      throw new PintouDepois(t('denteRapido.jaPintada'), { podeSomar: true })
    }
    if (!pintouDepois.current.has(chave) && itens.length > 0) {
      enviando()
      try {
        await voltarAtras(nome, itens)
        avisarGravadaPorFora({ ficha: curationId, camada: 'pessoal' }) // vale mesmo que a gravacao nova falhe
      } catch (e) {
        if ((e as { status?: number }).status !== 409) throw e
      }
    }
    if (pintouDepois.current.has(chave)) {
      if (await temPintura(chave)) throw new PintouDepois(t('denteRapido.pintouDepois'), { podeSomar: false })
      pintouDepois.current.delete(chave) // ela apagou a estrutura: nao ha mais o que preservar
    }
    duvidas.current.delete(chave)
    previa.antes = undefined // daqui em diante, e uma gravacao nova
    return itens.length > 0
  }

  /** A escolha de trocar vale para a pintura que a pessoa viu. A tentativa anterior pode ter
   *  entrado, e ela ter retocado o dente novo: ai, pergunta de novo. */
  async function conferirATroca(previa: ParaGravar, largura: number, altura: number) {
    const chave = chaveDaEstrutura(previa.estrutura.nome)
    const atual = (await insistir(() => listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS))).filter((s) => chaveDaEstrutura(s.nome) === chave && s.pixels !== 0)
    const { aTirar, enviados = [] } = previa
    previa.aTirar = atual
    if (!aTirar || atual.length === 0) return // vazia agora: nao ha o que preservar
    const igual = atual.length === aTirar.length && atual.every((s) => aTirar.some((x) => x.id === s.id && x.mascara === s.mascara))
    if (igual) { previa.aTirar = aTirar; return }
    const entrou = atual.length === enviados.length && (await Promise.all(atual.map(async (s) => {
      const enviada = s.plano === 'axial' ? enviados.find((c) => c.corte === s.corte) : undefined
      return !!enviada && ehSoma(s.mascara, undefined, enviada.mascara, largura, altura)
    }))).every(Boolean)
    if (entrou) return
    previa.aTirar = undefined
    pintouDepois.current.add(chave)
    throw new PintouDepois(t('denteRapido.pintouDepois'), { podeSomar: false })
  }

  /** Grava a regiao na estrutura (ver `Modo`). false = nao gravou; o recado diz por que, e
   *  `pergunta` diz o que a pessoa pode escolher. */
  const gravar = (previa: ParaGravar, escudo: Escudo | undefined) => comATelaParada(previa.estrutura.nome, async (enviando) => {
    const { regiao, exame, modo = 'somar' } = previa
    const { largura, altura } = tamanhoDaMascara(exame.colunas, exame.linhas)
    const cortes: CorteDaRegiao[] = []
    for (let k = 0; k < regiao.caixa.cortes; k++) {
      const corte = regiao.caixa.corte + k
      const m = noPlano(regiao, exame, 'axial', corte, largura, altura)
      // de novo, no tamanho da mascara: em exame maior que ela, a borda e outra
      if (m && escudo) tirarNovosDeFora(m, tuboNoCorte(escudo, 'axial', corte, largura, altura), undefined)
      if (m?.includes(1)) cortes.push({ plano: 'axial', corte, mascara: codificar(m, largura, altura) })
      if (k % 8 === 7) await pausa(0) // a tela continua respondendo
    }
    const chave = chaveDaEstrutura(previa.estrutura.nome)
    if (modo === 'somar' && previa.pontosDoDente) escolheuSomar.current.add(chave)
    if (modo === 'trocar') await conferirATroca(previa, largura, altura)
    const saiAntiga = modo === 'trocar' && !!previa.aTirar?.length
    const saiu = modo === 'refazer' && await tirarAnterior(previa, enviando)
    try {
      await enviar(previa, cortes, largura, altura, enviando, modo === 'trocar')
    } catch (e) {
      if (saiAntiga && semCerteza(e)) trocadas.current.add(chave) // pode ter entrado
      if (saiu) (e as Error).message += ` ${t('denteRapido.anteriorSaiu')}`
      throw e
    }
    if (saiAntiga) trocadas.current.add(chave)
  })
  async function enviar(previa: ParaGravar, cortes: CorteDaRegiao[], largura: number, altura: number, enviando: () => void, trocar: boolean) {
    const { exame, pontosDoDente, estrutura: { nome, dente, cor } } = previa
    const pinturas = () => pinturasDe(nome)
    const deOutraVez = trocar ? undefined : previa.antes // ja tentou gravar esta previa, e nao deu certo
    // na troca, o que havia sai no mesmo pedido: nada fica por baixo
    const antes: Map<number, Segmentacao> = trocar ? new Map() : await insistir(pinturas)
    // A tentativa anterior pode ter entrado sem resposta: ai, "antes" e o de antes DELA. Se o
    // corte esta de outro jeito, a pessoa pintou nele: vale como esta, com o traco dela
    for (const { corte, mascara } of deOutraVez ? cortes : []) {
      const [era, esta] = [deOutraVez?.get(corte), antes.get(corte)]
      if (!esta || esta.mascara === era?.mascara || !(await ehSoma(esta.mascara, era?.mascara, mascara, largura, altura))) continue
      if (era) antes.set(corte, era)
      else antes.delete(corte)
    }
    previa.antes = antes
    previa.enviados = cortes
    let repetiu = false
    enviando()
    let itens: CorteDoLote[]
    // ate a ultima resposta, pode ter entrado sem a tela saber
    const chave = chaveDaEstrutura(nome)
    const jaHavia = duvidas.current.has(chave)
    duvidas.current.set(chave, previa)
    try {
      itens = await insistir((tentativa) => { repetiu = tentativa > 0; return pintarVariosCortes(curationId, { nome, dente, cor, cortes, ...(pontosDoDente ? { dente_rapido: pontosDoDente } : {}), ...(trocar ? { trocar } : {}) }) })
      // A resposta que se perdeu dizia o que havia antes. Sem ela, compara: senao, "Desfazer" sumiria
      if (repetiu || deOutraVez) {
        const depois = await insistir(pinturas)
        itens = []
        for (const { corte } of cortes) {
          const [era, ficou] = [antes.get(corte), depois.get(corte)]
          if (!ficou || ficou.mascara === era?.mascara) continue
          itens.push({ id: ficou.id, versao: ficou.atualizado_em ?? '', anterior: era?.mascara ?? null })
        }
      }
    } catch (e) {
      if (!semCerteza(e) && !repetiu && !jaHavia) duvidas.current.delete(chave) // recusou: nada entrou
      throw e
    }
    desfezSemResposta.current.delete(chave)
    duvidas.current.delete(chave)
    if (trocar) for (const quais of [pintouDepois, escolheuSomar]) quais.current.delete(chave)
    if (itens.length > 0) gravadas.current.set(chave, { itens, enviada: { exame, estrutura: previa.estrutura, antes, enviados: cortes, entrou: true } })
    setFeito(itens.length > 0 ? { nome, itens } : null)
    setRecado({ texto: itens.length > 0 ? t('sementes3d.gravada', { nome, n: itens.length }) : t('sementes3d.jaEstava', { nome }) })
  }
  /** depois de desfazer. Na troca, a pintura antiga foi para as apagadas, e a estrutura fica vazia */
  const comoFicou = (nome: string) => t(trocadas.current.delete(chaveDaEstrutura(nome)) ? 'denteRapido.trocaDesfeita' : 'sementes3d.desfeita', { nome })
  /** `nome`: a estrutura cuja gravacao sai; sem ele, a ultima desta ferramenta */
  const desfazer = async (nome = feito?.nome) => {
    if (nome === undefined) return false
    const chave = chaveDaEstrutura(nome)
    const duvida = duvidas.current.get(chave)
    const largarBotao = () => setFeito((f) => (f && chaveDaEstrutura(f.nome) === chave ? null : f)) // o de outra estrutura fica
    return comATelaParada(nome, async (enviando) => {
      const itens = duvida ? await oQueEntrou(duvida) : feito?.itens ?? []
      if (duvida && pintouDepois.current.has(chave)) { largarBotao(); throw new PintouDepois(t('sementes3d.mudouDepois')) }
      if (itens.length === 0) { // ficou em duvida, e nao esta no servidor
        const texto = comoFicou(nome)
        const jaDesfez = desfezSemResposta.current.delete(chave) // o Ctrl+Z de antes valeu, e so a resposta se perdeu
        duvidas.current.delete(chave)
        largarBotao()
        if (jaDesfez) avisarGravadaPorFora({ ficha: curationId, camada: 'pessoal' })
        setRecado({ texto: jaDesfez ? texto : t('sementes3d.nadaADesfazer', { nome }) })
        return
      }
      enviando()
      await voltarAtras(nome, itens)
      duvidas.current.delete(chave)
      setRecado({ texto: comoFicou(nome) })
    }, true)
  }
  /** a gravacao desta estrutura ficou sem resposta (ou mudou de nome): so o servidor sabe o que entrou */
  const emDuvida = (nome: string) => duvidas.current.has(chaveDaEstrutura(nome))

  // A estrutura mudou de nome: a lembranca vai junto. A troca muda a versao de cada corte no
  // servidor, e por isso o que foi gravado e conferido pela pintura, como numa resposta perdida
  const [nomeTrocado] = useComum(comum, 'nomeTrocado', null)
  useEffect(() => {
    if (!nomeTrocado) return
    const { de, para } = nomeTrocado
    const [chave, estava] = [chaveDaEstrutura(para), duvidas.current.get(de) ?? gravadas.current.get(de)?.enviada]
    gravadas.current.delete(de)
    duvidas.current.delete(de)
    if (estava) duvidas.current.set(chave, { ...estava, estrutura: { ...estava.estrutura, nome: para } })
    for (const quais of [pintouDepois, desfezSemResposta, escolheuSomar, trocadas]) if (quais.current.delete(de)) quais.current.add(chave)
    setFeito((f) => (f && chaveDaEstrutura(f.nome) === de ? { ...f, nome: para } : f))
  }, [nomeTrocado])

  // RDX-302: a estrutura foi apagada inteira: o "Desfazer" dela, e o aviso de que foi gravada, nao valem mais.
  // Para traze-la de volta ha o "Recuperar", na lista das apagadas
  const [inteiraApagada] = useComum(comum, 'inteiraApagada', null)
  useEffect(() => {
    if (!inteiraApagada || !feito || chaveDaEstrutura(feito.nome) !== inteiraApagada.chave) return
    setFeito(null)
    setRecado((r) => (r?.falha ? r : null)) // a falha e de outra estrutura, e a pessoa ainda precisa dela
    // eslint-disable-next-line react-hooks/exhaustive-deps -- so ao apagar: a gravacao seguinte, com o mesmo nome, tem o dela
  }, [inteiraApagada])

  // a pintura antiga voltou das apagadas: desfazer o que veio depois devolve a ela
  const [recuperada] = useComum(comum, 'recuperada', null)
  useEffect(() => { if (recuperada?.certo) trocadas.current.delete(recuperada.chave) }, [recuperada])

  // RDX-208: o "Desfazer" do dente anterior aparecia no novo. O dela volta ao voltar a ela
  const desta = feito && (quem !== 'dente' || !escolhida || chaveDaEstrutura(feito.nome) === chaveDaEstrutura(escolhida.nome)) ? feito : null
  /** `comRecado`: a dica de uma ferramenta nao fica na tela com outra em uso */
  const resultado = (comRecado: boolean) => ((recado && comRecado) || desta) && (
    <div className="space-y-1.5">
      {recado && comRecado && <p role={recado.falha ? 'alert' : 'status'} className={`rounded-lg border px-2 py-1 ${recado.falha ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200' : 'border-base-border text-ink'}`}>{recado.texto}</p>}
      {desta && <button type="button" onClick={() => void desfazer()} disabled={fase !== 'livre'} className="w-full rounded-lg border border-base-border px-2 py-1.5 font-semibold text-ink hover:border-brand-hover disabled:opacity-40">{t('sementes3d.desfazer', { nome: desta.nome, n: desta.itens.length })}</button>}
    </div>
  )

  return { fase, setFase, recado, setRecado, feito, setFeito, pergunta, esquecerPergunta: () => { setPergunta(null); setRecado(null) }, gravar, desistir, desfazer, emDuvida, resultado }
}
