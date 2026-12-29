/**
 * LINHA ESCUDO nas telas (RDX-157): a linha fechada que a pessoa desenha em volta da estrutura,
 * no axial, no sagital ou no coronal (RDX-205), e que nenhuma ferramenta de pintura ultrapassa. A conta esta em
 * lib/linhaEscudo.ts; o servidor confere tudo de novo. Aqui: a linha da estrutura
 * escolhida, o que ela deixa pintar em cada corte e os pedidos ao servidor.
 */
import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { INTEIRA, linhaDoDesenho, linhaDoPlano, linhaEmVolta, tirarNovosDeFora, tuboNoCorte, type PlanoDoCorte, type PontoDaLinha } from '../../lib/linhaEscudo'
import { useComum, type Comum } from '../../lib/pinturaNoQuadro'
import { contar, type Caixa, type Mascara } from '../../lib/pinturaAlgoritmos'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { apagarEscudo, apagarForaDoEscudo, contarForaDoEscudo, gravarEscudo, type Escudo } from '../../lib/segmentacoes'

/** muda a cada linha gravada, apagada ou renomeada nesta pagina: uma lista pedida antes disso esta velha */
let mudancas = 0
export const contadorDeLinhas = () => mudancas
export const linhasMudaram = () => { mudancas += 1 }

/** a linha cortou o que ainda nao tinha sido salvo, e a tela ainda nao disse: quem cortou pode ser
 *  um pintor que fechou antes do fim da carga (passou o corte) */
const porDizer = new Set<string>()
const ondeCortou = (curationId: number, pessoal: boolean) => `${curationId}|${pessoal}`
export const linhaCortou = (curationId: number, pessoal: boolean) => { porDizer.add(ondeCortou(curationId, pessoal)) }
/** true uma vez so */
export const linhaTinhaCortado = (curationId: number, pessoal: boolean) => porDizer.delete(ondeCortou(curationId, pessoal))

const NENHUMA: Record<string, PedidoDaLinha> = {}
/** `pontos`: a do axial. Nula = tirar a linha daquele plano */
export interface PedidoDaLinha { pontos?: PontoDaLinha[]; sagital?: PontoDaLinha[] | null; coronal?: PontoDaLinha[] | null; corte_inicial?: number; corte_final?: number; ligada?: boolean }

export const PLANOS: PlanoDoCorte[] = ['axial', 'sagital', 'coronal']
const campo = (plano: PlanoDoCorte) => (plano === 'axial' ? 'pontos' : plano)
/** o que a pessoa desenhou neste pedido, naquele plano */
export const desenhoDe = (p: PedidoDaLinha | null | undefined, plano: PlanoDoCorte) => { const d = p?.[campo(plano)]; return d && d !== INTEIRA ? d : undefined }
export const temDesenho = (p: PedidoDaLinha | null | undefined) => PLANOS.some((plano) => desenhoDe(p, plano))

export function useLinhaEscudo({ curationId, pessoal, comum, corteTc, nome, largura, altura, comTelaParada }: {
  curationId: number
  pessoal: boolean
  comum: Comum | undefined
  corteTc: { plano: PlanoDoCorte; corte: number } | undefined
  /** a estrutura que esta sendo pintada */
  nome: string | null
  largura: number
  altura: number
  /** espera os tracos a caminho e para a pintura; `reler`: a pintura mudou no servidor. Falhou = false */
  comTelaParada: (pedir: () => Promise<void>, reler: boolean) => Promise<boolean>
}) {
  const t = useTranslations('Segmentacao')
  const [escudos, setEscudos] = useComum(comum, 'escudos', [])
  const [desenhando, setDesenhando] = useComum(comum, 'desenhandoEscudo', false)
  const [recado, setRecado] = useComum(comum, 'recadoEscudo', null)
  const [naoSalvas, setNaoSalvas] = useComum(comum, 'linhasNaoSalvas', NENHUMA)
  const chave = nome === null ? null : chaveDaEstrutura(nome)
  const escudoDe = (n: string, lista = escudos) => lista.find((e) => chaveDaEstrutura(e.nome) === chaveDaEstrutura(n))
  const escudo = nome === null ? undefined : escudoDe(nome)

  const prontos = useRef<{ escudos: Escudo[]; tubos: Map<string, Mascara> }>({ escudos, tubos: new Map() })
  /** 1 = da para pintar; null = sem limite */
  function tuboDe(n: string, corte = corteTc?.corte): Mascara | null {
    const e = escudoDe(n)
    if (!e?.ligada || !corteTc || corte === undefined || !largura) return null
    if (prontos.current.escudos !== escudos) prontos.current = { escudos, tubos: new Map() }
    const qual = `${chaveDaEstrutura(n)}|${corteTc.plano}|${corte}|${largura}|${altura}`
    const pronto = prontos.current.tubos.get(qual) ?? tuboNoCorte(e, corteTc.plano, corte, largura, altura)
    prontos.current.tubos.set(qual, pronto)
    return pronto
  }

  /** a pintura de cada numero como foi mandada por ultimo: o que ja estava fora continua podendo ficar */
  const mandadas = useRef(new Map<number, Mascara>())
  /** tira da mascara o que e novo e esta fora da linha; devolve se tirou algo */
  function segurar(s: { id: number; nome: string }, m: Mascara, caixa?: Caixa): boolean {
    const tubo = tuboDe(s.nome)
    return !!tubo && tirarNovosDeFora(m, tubo, mandadas.current.get(s.id), caixa, largura)
  }

  /** o mesmo, para uma pintura de qualquer corte que ainda nao foi salva: `antes` = a do servidor.
   *  Com a lista de linhas que acabou de chegar */
  function segurarGuardada(s: { nome: string; plano?: PlanoDoCorte | null; corte?: number | null }, m: Mascara, antes: Mascara, l: number, a: number, lista: Escudo[]): boolean {
    const e = escudoDe(s.nome, lista)
    if (!e?.ligada || !s.plano || typeof s.corte !== 'number') return false
    return tirarNovosDeFora(m, tuboNoCorte(e, s.plano, s.corte, l, a), antes)
  }

  /** null = da para pintar aqui; senao, por que nao da */
  function porQueNao(n: string, x: number, y: number): string | null {
    const tubo = tuboDe(n)
    if (!tubo || x < 0 || y < 0 || x >= largura || y >= altura || tubo[Math.floor(y) * largura + Math.floor(x)]) return null
    return t(tubo.includes(1) ? 'escudo.pontoFora' : 'escudo.corteFora')
  }

  function trocar(n: string, novo: Escudo | null) {
    linhasMudaram()
    setEscudos((lista) => [...lista.filter((e) => chaveDaEstrutura(e.nome) !== chaveDaEstrutura(n)), ...(novo ? [novo] : [])])
  }
  const esquecerNaoSalva = (qual: string) => setNaoSalvas(({ [qual]: _saiu, ...outras }) => outras)
  const naoSalva = (chave !== null && naoSalvas[chave]) || null
  // a resposta se perdeu, mas valeu: a lista relida ja traz a linha como foi pedida
  const jaValeu = !!naoSalva && !!escudo && (Object.keys(naoSalva) as (keyof PedidoDaLinha)[]).every((k) => JSON.stringify(naoSalva[k]) === JSON.stringify(escudo[k]))
  useEffect(() => { if (jaValeu && chave !== null) esquecerNaoSalva(chave) }, [jaValeu, chave])
  const falar = (n: string, texto: string, fora?: { cortes: number; pixels: number }) => setRecado({ chave: chaveDaEstrutura(n), texto, fora })

  async function verFora(n: string, avisarSeNada: boolean) {
    const fora = await contarForaDoEscudo(curationId, n, pessoal).catch(() => null)
    if (fora === null) { if (avisarSeNada) falar(n, t('escudo.naoContou')) }
    else if (fora.cortes > 0) falar(n, '', fora)
    else if (avisarSeNada) falar(n, t('escudo.nadaFora'))
  }

  /** devolve se gravou */
  async function gravar(mudanca: PedidoDaLinha): Promise<boolean> {
    if (nome === null) return false
    // quem comeca por outro plano nao tem limite no axial
    const pontos = mudanca.pontos ?? escudo?.pontos ?? (temDesenho(mudanca) ? INTEIRA : undefined)
    if (!pontos) return false
    setRecado(null)
    let ligada = false
    const certo = await comTelaParada(async () => {
      const novo = await gravarEscudo(curationId, {
        nome, pessoal, pontos,
        sagital: mudanca.sagital !== undefined ? mudanca.sagital : escudo?.sagital ?? null,
        coronal: mudanca.coronal !== undefined ? mudanca.coronal : escudo?.coronal ?? null,
        corte_inicial: mudanca.corte_inicial ?? escudo?.corte_inicial ?? 0,
        corte_final: mudanca.corte_final ?? escudo?.corte_final ?? null, // null = ate o ultimo corte
        ligada: temDesenho(mudanca) ? true : mudanca.ligada ?? escudo?.ligada ?? true,
      })
      ligada = novo.ligada
      trocar(nome, novo)
    }, false)
    const qual = chaveDaEstrutura(nome)
    if (!certo) { // espera aqui ate dar certo ou a pessoa desistir; o desenho a mao nao sai por outra mudanca
      setNaoSalvas((todas) => ({ ...todas, [qual]: { ...(temDesenho(todas[qual]) ? todas[qual] : {}), ...mudanca } }))
      return false
    }
    setNaoSalvas((todas) => {
      const { [qual]: esperava, ...outras } = todas
      const falta = Object.fromEntries(Object.entries(esperava ?? {}).filter(([k]) => !(k in mudanca)))
      if (!temDesenho(falta)) return outras
      // o desenho continua esperando, sem os cortes de antes: eles desfariam o que acabou de valer
      return { ...outras, [qual]: falta }
    })
    falar(nome, t(ligada ? 'escudo.gravada' : 'escudo.desligou'))
    if (ligada) await verFora(nome, false)
    return true
  }

  return {
    escudos, setEscudos, escudo, desenhando, setDesenhando, tuboDe, segurar, segurarGuardada, porQueNao, mandadas,
    recado: recado && recado.chave === chave ? recado : null,
    esquecerRecado: () => setRecado(null),
    naoSalva: jaValeu ? null : naoSalva,
    esquecerNaoSalva,
    /** a estrutura mudou de nome: a linha dela, salva ou nao, vai junto */
    renomear(antiga: string, novo: string) {
      setEscudos((lista) => lista.map((e) => (chaveDaEstrutura(e.nome) === antiga ? { ...e, nome: novo } : e)))
      setNaoSalvas(({ [antiga]: pedido, ...outras }) => (pedido ? { ...outras, [chaveDaEstrutura(novo)]: pedido } : outras))
    },
    gravar,
    verFora: () => (nome === null ? undefined : verFora(nome, true)),
    /** o desenho feito a mao, em pontos da mascara; false = nao fecha area */
    terminarDesenho(desenho: { x: number; y: number }[]): boolean {
      const pontos = linhaDoDesenho(desenho.map((p) => [p.x / largura, p.y / altura]))
      if (!pontos || !corteTc) return false
      setDesenhando(false)
      void gravar({ [campo(corteTc.plano)]: pontos })
      return true
    },
    emVoltaDaPintura(m: Mascara | undefined) {
      const pontos = m && contar(m) > 0 ? linhaEmVolta(m, largura, altura, Math.max(3, Math.round(largura * 0.02))) : null
      if (pontos && corteTc) void gravar({ [campo(corteTc.plano)]: pontos })
      else if (nome !== null) falar(nome, t('escudo.semPintura'))
    },
    /** a linha de um plano so; a ultima leva o limite inteiro */
    apagarDoPlano(plano: PlanoDoCorte) {
      if (!escudo || nome === null) return
      if (PLANOS.some((p) => p !== plano && linhaDoPlano(escudo, p))) void gravar(plano === 'axial' ? { pontos: INTEIRA } : { [plano]: null })
      else void this.apagar(nome)
    },
    async apagar(n: string) {
      if (!await comTelaParada(async () => { await apagarEscudo(curationId, n, pessoal); trocar(n, null) }, false)) return
      esquecerNaoSalva(chaveDaEstrutura(n))
      falar(n, t('escudo.apagada'))
    },
    async apagarFora() {
      if (nome === null) return
      let feito = { cortes: 0, pixels: 0 }
      if (await comTelaParada(async () => { feito = await apagarForaDoEscudo(curationId, nome, pessoal) }, true)) falar(nome, t('escudo.limpou', { total: feito.cortes }))
    },
  }
}
export type LinhaEscudoDaTela = ReturnType<typeof useLinhaEscudo>
