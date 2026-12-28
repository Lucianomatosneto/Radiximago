'use client'

/**
 * GRAVAR UMA REGIAO DO VOLUME NA PINTURA (RDX-042): muitos cortes de uma vez, com os quadros
 * parados, nova tentativa quando a rede cai e um "Desfazer" so para tudo. Usado pela semente
 * em 3D e pelo dente rapido (RDX-178).
 */
import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { codificar, decodificarOuNulo } from '../../lib/mascaraPng'
import { useComum, type Comum, type EstruturaEscolhida } from '../../lib/pinturaNoQuadro'
import { avisarLoteGravado, avisarLoteNaoEnviado, segurarSaida, temPinturaACaminho } from '../../lib/pinturaPendente'
import { tirarNovosDeFora, tuboNoCorte } from '../../lib/linhaEscudo'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { desfazerVariosCortes, listarSegmentacoesPessoais, pintarVariosCortes, PRAZO_DO_LOTE_MS, tamanhoDaMascara, type CorteDoLote, type Escudo, type Segmentacao } from '../../lib/segmentacoes'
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

export interface ParaGravar {
  regiao: Regiao3d
  exame: Tamanho3d
  estrutura: EstruturaEscolhida
  /** ja tentou gravar: o que havia em cada corte antes, para "Desfazer" */
  antes?: Map<number, Segmentacao>
}

export function useGravarNoVolume({ curationId, comum }: { curationId: number; comum: Comum }) {
  const t = useTranslations('Segmentacao')
  const [fase, setFase] = useState<'livre' | 'calculando' | 'gravando'>('livre')
  const [recado, setRecado] = useState<{ texto: string; falha?: boolean; dica?: boolean } | null>(null)
  const [feito, setFeito] = useState<{ nome: string; itens: CorteDoLote[] } | null>(null)
  const [gravandoEscudo] = useComum(comum, 'gravandoEscudo', false)
  const [conflitos] = useComum(comum, 'conflitos', [])
  const [mudandoInteira] = useComum(comum, 'mudandoInteira', false)
  const [renomeando] = useComum(comum, 'renomeando', null)
  const [, setApagada] = useComum(comum, 'apagada', null)
  /** "Desfazer" ficou sem resposta: pode ja ter valido */
  const desfezSemResposta = useRef(false)

  /** o traco que ainda esta a caminho do servidor chega antes; depois, `gravar` */
  async function comATelaParada(nome: string, gravar: (enviando: () => void) => Promise<void>, desfazendo = false): Promise<boolean> {
    if (conflitos.length > 0) { setRecado({ texto: t('pendente.escolha') }); return false }
    // gravar agora criaria de novo a estrutura que esta sendo apagada, ou mudando de nome (RDX-086)
    if (mudandoInteira) { setRecado({ texto: t(renomeando?.salvando ? 'nome.aguarde' : gravandoEscudo ? 'escudo.aguarde' : 'inteira.aguarde') }); return false }
    setRecado(null)
    setFase('gravando')
    let soltar: (() => void) | undefined
    let enviou = false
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
      const duvida = enviou && semCerteza(e)
      if (desfazendo && !duvida) certo = null // a pintura gravada continua la: o selo nao muda
      setRecado({ texto: duvida ? `${(e as Error).message} ${t('sementes3d.duvida')}` : (e as Error).message, falha: true })
    } finally {
      // Tambem na falha: a resposta pode ter se perdido depois de gravar, e pintar sobre
      // o desenho velho apagaria o que entrou. Os quadros so voltam a aceitar traco
      // quando a lista nova chegar.
      if (enviou) {
        setApagada({ chave: chaveDaEstrutura(nome) }) // a secao dela nos outros planos tambem mudou
        avisarLoteGravado({ ficha: curationId, camada: 'pessoal' }, certo)
      } else if (!desfazendo) avisarLoteNaoEnviado({ ficha: curationId, camada: 'pessoal' }) // falhou antes: sem rede, por exemplo
      soltar?.()
      setFase('livre')
    }
    return certo === true
  }

  /** tira a gravacao de varios cortes; recusa se alguem pintou neles depois */
  async function voltarAtras(itens: CorteDoLote[]) {
    try {
      await insistir(async (tentativa) => {
        try {
          await desfazerVariosCortes(curationId, itens)
        } catch (e) {
          if ((tentativa === 0 && !desfezSemResposta.current) || (e as { status?: number }).status !== 409) throw e
          // recusou a repeticao: a primeira pode ter valido, e so a resposta se perdeu
          const agora = new Map((await listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS)).map((s) => [s.id, s.mascara]))
          if (!itens.every((i) => (agora.get(i.id) ?? null) === i.anterior)) throw e
        }
      })
    } catch (e) {
      if ((e as { status?: number }).status === 409) setFeito(null) // mudou depois: insistir nao adianta
      if (semCerteza(e)) desfezSemResposta.current = true
      throw e
    }
    desfezSemResposta.current = false
    setFeito(null)
  }

  /** Grava a regiao na estrutura, somando ao que ja havia. `trocar`: antes, desfaz a gravacao
   *  anterior desta estrutura, se foi a ultima. false = nao gravou; o recado diz por que. */
  const gravar = (previa: ParaGravar, escudo: Escudo | undefined, trocar = false) => comATelaParada(previa.estrutura.nome, async (enviando) => {
    const { regiao, exame, estrutura: { nome, dente, cor } } = previa
    if (trocar && feito && chaveDaEstrutura(feito.nome) === chaveDaEstrutura(nome)) {
      enviando()
      await voltarAtras(feito.itens)
    }
    const { largura, altura } = tamanhoDaMascara(exame.colunas, exame.linhas)
    const cortes: { plano: 'axial'; corte: number; mascara: string }[] = []
    for (let k = 0; k < regiao.caixa.cortes; k++) {
      const corte = regiao.caixa.corte + k
      const m = noPlano(regiao, exame, 'axial', corte, largura, altura)
      // de novo, no tamanho da mascara: em exame maior que ela, a borda e outra
      if (m && escudo) tirarNovosDeFora(m, tuboNoCorte(escudo, 'axial', corte, largura, altura), undefined)
      if (m?.includes(1)) cortes.push({ plano: 'axial', corte, mascara: codificar(m, largura, altura) })
      if (k % 8 === 7) await pausa(0) // a tela continua respondendo
    }
    /** a pintura desta estrutura em cada corte do lote; ha nomes repetidos: vale a primeira, como no servidor */
    const pinturas = async () => {
      const achadas = new Map<number, Segmentacao>()
      for (const s of await listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS)) {
        if (s.plano === 'axial' && typeof s.corte === 'number' && chaveDaEstrutura(s.nome) === chaveDaEstrutura(nome) && !achadas.has(s.corte)) achadas.set(s.corte, s)
      }
      return achadas
    }
    const deOutraVez = previa.antes // ja tentou gravar esta previa, e nao deu certo
    const antes = await insistir(pinturas)
    // A tentativa anterior pode ter entrado sem resposta: ai, "antes" e o de antes DELA. Se o
    // corte esta de outro jeito, a pessoa pintou nele: vale como esta, com o traco dela
    for (const { corte, mascara } of deOutraVez ? cortes : []) {
      const [era, esta] = [deOutraVez?.get(corte), antes.get(corte)]
      if (!esta || esta.mascara === era?.mascara || !(await ehSoma(esta.mascara, era?.mascara, mascara, largura, altura))) continue
      if (era) antes.set(corte, era)
      else antes.delete(corte)
    }
    previa.antes = antes
    let repetiu = false
    enviando()
    let itens = await insistir((tentativa) => { repetiu = tentativa > 0; return pintarVariosCortes(curationId, { nome, dente, cor, cortes }) })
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
    desfezSemResposta.current = false
    setFeito(itens.length > 0 ? { nome, itens } : null)
    setRecado({ texto: itens.length > 0 ? t('sementes3d.gravada', { nome, n: itens.length }) : t('sementes3d.jaEstava', { nome }) })
  })
  const desfazer = () => feito && comATelaParada(feito.nome, async (enviando) => {
    enviando()
    await voltarAtras(feito.itens)
    setRecado({ texto: t('sementes3d.desfeita', { nome: feito.nome }) })
  }, true)

  /** `comRecado`: a dica de uma ferramenta nao fica na tela com outra em uso */
  const resultado = (comRecado: boolean) => ((recado && comRecado) || feito) && (
    <div className="space-y-1.5">
      {recado && comRecado && <p role={recado.falha ? 'alert' : 'status'} className={`rounded-lg border px-2 py-1 ${recado.falha ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200' : 'border-base-border text-ink'}`}>{recado.texto}</p>}
      {feito && <button type="button" onClick={() => void desfazer()} disabled={fase !== 'livre'} className="w-full rounded-lg border border-base-border px-2 py-1.5 font-semibold text-ink hover:border-brand-hover disabled:opacity-40">{t('sementes3d.desfazer', { nome: feito.nome, n: feito.itens.length })}</button>}
    </div>
  )

  return { fase, setFase, recado, setRecado, feito, setFeito, gravar, desfazer, resultado }
}
