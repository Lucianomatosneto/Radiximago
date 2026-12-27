'use client'

/**
 * SEMENTE EM 3D (R-04 / RDX-042), no modo Segmentar da nova tela. A pessoa marca
 * pontos dentro e fora em qualquer plano; a estrutura cresce no volume e aparece como
 * PREVIA nos tres quadros. Nada e gravado ate "Aceitar". Os pontos e a previa ficam
 * aqui, e nao no pintor, que e remontado a cada corte.
 *
 * A conta entra por uma funcao so (`crescer3dEmSegundoPlano`): outro metodo que
 * devolva uma regiao do exame pode ocupar o lugar dela.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Cena, Plano2d } from '../../lib/estacao/cena'
import { codificar, decodificarOuNulo } from '../../lib/mascaraPng'
import { ehBorda } from '../../lib/pinturaAlgoritmos'
import { useComum, type Comum, type EstruturaEscolhida, type Sementes3d } from '../../lib/pinturaNoQuadro'
import { avisarLoteGravado, avisarLoteNaoEnviado, segurarSaida, temPinturaACaminho } from '../../lib/pinturaPendente'
import { tirarNovosDeFora, tuboNoCorte } from '../../lib/linhaEscudo'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { desfazerVariosCortes, listarSegmentacoesPessoais, pintarVariosCortes, PRAZO_DO_LOTE_MS, tamanhoDaMascara, type CorteDoLote, type Segmentacao } from '../../lib/segmentacoes'
import { caixaDosPontos, denteDeUmaRaiz, lugarNoPlano, noPlano, voxelDoPlano, type Ponto3d, type Regiao3d, type Tamanho3d } from '../../lib/sementes3d'
import { crescer3dEmSegundoPlano } from '../../lib/sementesEmSegundoPlano'

/** um ponto marcado a ate tantos cortes daqui aparece apagado, para dar nocao de onde esta */
const CORTES_PERTO = 3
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

interface Previa {
  regiao: Regiao3d
  exame: Tamanho3d
  estrutura: EstruturaEscolhida
  cortes: number
  /** a linha escudo tirou parte da conta */
  segurou: boolean
  /** ja tentou gravar: o que havia em cada corte antes, para "Desfazer" */
  antes?: Map<number, Segmentacao>
}

/** a previa num corte: cor da estrutura com a borda branca, para nao parecer pintura gravada */
function PreviaNoCorte({ previa, plano, corte, largura, altura }: { previa: Previa; plano: Plano2d; corte: number; largura: number; altura: number }) {
  const tela = useRef<HTMLCanvasElement>(null)
  const { regiao, exame, estrutura: { cor } } = previa
  useEffect(() => {
    const ctx = tela.current?.getContext('2d')
    if (!ctx) return
    const img = ctx.createImageData(largura, altura) // vazia: apaga o que estava
    const m = noPlano(regiao, exame, plano, corte, largura, altura)
    const n = Number.parseInt(cor.slice(1), 16)
    for (let i = 0; m && i < m.length; i++) {
      if (m[i]) img.data.set(ehBorda(m, largura, altura, i) ? [255, 255, 255, 255] : [(n >> 16) & 255, (n >> 8) & 255, n & 255, 110], i * 4)
    }
    ctx.putImageData(img, 0, 0)
  }, [regiao, exame, cor, plano, corte, largura, altura])
  return <canvas ref={tela} width={largura} height={altura} data-previa-3d={plano} className="pointer-events-none absolute inset-0 h-full w-full" />
}

export function useSementes3d({ cena, curationId, comum }: { cena: () => Cena | null; curationId: number; comum: Comum }): Sementes3d {
  const t = useTranslations('Segmentacao')
  const [pontos, setPontos] = useState<(Ponto3d & { exame: Tamanho3d })[]>([])
  const [previa, setPrevia] = useState<Previa | null>(null)
  /** ha pontos novos: a previa na tela e a da conta anterior */
  const [corrigindo, setCorrigindo] = useState(false)
  const [fase, setFase] = useState<'livre' | 'calculando' | 'gravando'>('livre')
  const [recado, setRecado] = useState<{ texto: string; falha?: boolean; dica?: boolean } | null>(null)
  const [feito, setFeito] = useState<{ nome: string; itens: CorteDoLote[] } | null>(null)
  const [semDentro, setSemDentro] = useComum(comum, 'semDentro', true)
  const [escolhida] = useComum(comum, 'estrutura', null)
  const [escudos] = useComum(comum, 'escudos', [])
  const [gravandoEscudo] = useComum(comum, 'gravandoEscudo', false)
  const [conflitos] = useComum(comum, 'conflitos', [])
  const [mudandoInteira] = useComum(comum, 'mudandoInteira', false)
  const [renomeando] = useComum(comum, 'renomeando', null)
  const [ferramenta] = useComum(comum, 'ferramenta', 'pincel')
  const [, setApagada] = useComum(comum, 'apagada', null)
  /** "Desfazer" ficou sem resposta: pode ja ter valido */
  const desfezSemResposta = useRef(false)
  const conta = useRef<(() => void) | null>(null)

  function largarConta() {
    const cancelar = conta.current
    conta.current = null
    cancelar?.()
    if (cancelar) setFase('livre')
  }
  useEffect(() => () => { conta.current?.(); conta.current = null }, [])
  // trocou de estrutura: a previa era da outra. Os pontos ficam
  const chave = escolhida && chaveDaEstrutura(escolhida.nome)
  // RDX-157: a linha escudo dela. Mudou a linha, a previa era da anterior
  const escudo = escudos.find((e) => e.ligada && chaveDaEstrutura(e.nome) === chave)
  const qualEscudo = escudo && JSON.stringify([escudo.pontos, escudo.corte_inicial, escudo.corte_final])
  useEffect(() => { largarConta(); setPrevia(null); setCorrigindo(false) }, [chave, qualEscudo])

  function mudarPontos(novos: typeof pontos) {
    setPontos(novos)
    setRecado(null)
    if (previa) setCorrigindo(true)
  }

  async function crescer() {
    if (!escolhida) return
    if (!pontos.some((p) => p.dentro)) { setRecado({ texto: t('sementes.faltaDentro'), dica: true }); return }
    if (!pontos.some((p) => !p.dentro)) { setRecado({ texto: t('sementes3d.faltaFora'), dica: true }); return }
    const lido = cena()?.tamanhoDoExame()
    const caixa = lido && caixaDosPontos(pontos, lido.exame, lido.espacamento, denteDeUmaRaiz(escolhida.nome))
    if (lido && !caixa) { setRecado({ texto: t('sementes3d.espalhados'), dica: true }); return }
    const valores = caixa && cena()?.lerCaixa(caixa)
    if (!lido || !caixa || !valores) { setRecado({ texto: t('sementes3d.semExame'), falha: true }); return }
    setRecado(null)
    setFase('calculando')
    const estrutura = escolhida
    const esta = crescer3dEmSegundoPlano({ valores, caixa, exame: lido.exame, espacamento: lido.espacamento, pontos: pontos.map(({ coluna, linha, corte, dentro }) => ({ coluna, linha, corte, dentro })), umaRaiz: denteDeUmaRaiz(escolhida.nome) })
    conta.current = esta.cancelar
    const regiao = await esta.pronto
    if (conta.current !== esta.cancelar) return
    conta.current = null
    setFase('livre')
    if (!regiao) return
    const segurou = segurarNaLinha(regiao, lido.exame)
    if (segurou > 0 && regiao.voxels === 0) { setRecado({ texto: t('escudo.tudoFora'), dica: true }); return }
    const porCorte = regiao.caixa.colunas * regiao.caixa.linhas
    let cortes = 0
    for (let k = 0; k < regiao.caixa.cortes; k++) if (regiao.mascara.subarray(k * porCorte, (k + 1) * porCorte).includes(1)) cortes++
    setPrevia({ regiao, exame: lido.exame, estrutura, cortes, segurou: segurou > 0 })
    setCorrigindo(false)
    setFeito(null)
  }

  /** tira da conta o que passou da linha escudo; devolve quantos voxels */
  function segurarNaLinha(r: Regiao3d, exame: Tamanho3d): number {
    if (!escudo) return 0
    const { caixa: c, mascara } = r
    const contorno = tuboNoCorte(escudo, 'axial', escudo.corte_inicial, exame.colunas, exame.linhas)
    let tirados = 0
    for (let i = 0; i < mascara.length; i++) {
      if (!mascara[i]) continue
      const corte = c.corte + Math.floor(i / (c.colunas * c.linhas))
      const linha = c.linha + (Math.floor(i / c.colunas) % c.linhas)
      if (corte >= escudo.corte_inicial && corte <= escudo.corte_final && contorno[linha * exame.colunas + c.coluna + (i % c.colunas)]) continue
      mascara[i] = 0
      tirados++
    }
    r.voxels -= tirados
    // o que passou dos lados ficou de fora: os avisos de vazamento ja nao valem
    if (tirados > 0 && r.aviso !== 'cortada') r.aviso = null
    return tirados
  }

  /** o traco que ainda esta a caminho do servidor chega antes; depois, `gravar` */
  async function comATelaParada(nome: string, gravar: (enviando: () => void) => Promise<void>, desfazendo = false) {
    if (conflitos.length > 0) { setRecado({ texto: t('pendente.escolha') }); return }
    // gravar agora criaria de novo a estrutura que esta sendo apagada, ou mudando de nome (RDX-086)
    if (mudandoInteira) { setRecado({ texto: t(renomeando?.salvando ? 'nome.aguarde' : gravandoEscudo ? 'escudo.aguarde' : 'inteira.aguarde') }); return }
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
  }

  const aceitar = () => previa && comATelaParada(previa.estrutura.nome, async (enviando) => {
    const { regiao, exame, estrutura: { nome, dente, cor } } = previa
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
    setPrevia(null)
    setCorrigindo(false)
    setPontos([])
    desfezSemResposta.current = false
    setFeito(itens.length > 0 ? { nome, itens } : null)
    setRecado({ texto: itens.length > 0 ? t('sementes3d.gravada', { nome, n: itens.length }) : t('sementes3d.jaEstava', { nome }) })
  })
  const desfazer = () => feito && comATelaParada(feito.nome, async (enviando) => {
    enviando()
    try {
      await insistir(async (tentativa) => {
        try {
          await desfazerVariosCortes(curationId, feito.itens)
        } catch (e) {
          if ((tentativa === 0 && !desfezSemResposta.current) || (e as { status?: number }).status !== 409) throw e
          // recusou a repeticao: a primeira pode ter valido, e so a resposta se perdeu
          const agora = new Map((await listarSegmentacoesPessoais(curationId, PRAZO_DO_LOTE_MS)).map((s) => [s.id, s.mascara]))
          if (!feito.itens.every((i) => (agora.get(i.id) ?? null) === i.anterior)) throw e
        }
      })
    } catch (e) {
      if ((e as { status?: number }).status === 409) setFeito(null) // mudou depois: insistir nao adianta
      if (semCerteza(e)) desfezSemResposta.current = true
      throw e
    }
    desfezSemResposta.current = false
    setFeito(null)
    setRecado({ texto: t('sementes3d.desfeita', { nome: feito.nome }) })
  }, true)

  const parado = fase !== 'livre'
  const botao = 'rounded-lg border border-base-border px-2 py-1.5 font-semibold text-ink hover:border-brand-hover disabled:opacity-40'
  const principal = 'flex-1 rounded-lg bg-brand px-2 py-1.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-40'
  const total = (dentro: boolean) => pontos.filter((p) => p.dentro === dentro).length
  const controles = (
    <div className="space-y-1.5" data-sementes-3d>
      <div className="flex gap-1.5">
        {[true, false].map((dentro) => (
          <button key={String(dentro)} type="button" aria-pressed={semDentro === dentro} onClick={() => setSemDentro(dentro)}
            className={`flex-1 rounded-lg border px-2 py-1 font-semibold ${semDentro !== dentro ? 'border-base-border text-ink-2' : dentro ? 'border-green-500 bg-green-500/15 text-green-700 dark:text-green-200' : 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-200'}`}>
            ● {t(dentro ? 'sementes.dentro' : 'sementes.fora')} ({total(dentro)})
          </button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-slate-500">{t('sementes3d.dica')}</p>
      <div className="flex gap-1.5">
        <button type="button" onClick={() => void crescer()} disabled={parado || !escolhida || pontos.length === 0 || (!!previa && !corrigindo)} className={principal}>
          {t(previa ? 'sementes3d.crescerDeNovo' : 'sementes3d.crescer')}
        </button>
        <button type="button" onClick={() => mudarPontos([])} disabled={parado || pontos.length === 0} className={botao}>{t('sementes.limpar')}</button>
      </div>
      {fase === 'calculando' && (
        <p role="status" className="flex items-center justify-between gap-2 rounded-lg bg-sky-700 px-2 py-1 font-semibold text-white">
          {t('sementes3d.calculando')}
          <button type="button" onClick={largarConta} className="underline">{t('sementes.cancelar')}</button>
        </p>
      )}
      {previa && fase !== 'calculando' && (
        <div role="group" aria-label={t('sementes3d.previa')} className="space-y-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2 text-ink">
          <p aria-live="polite">{corrigindo ? t('sementes3d.corrigindo') : t('sementes3d.resumo', { nome: previa.estrutura.nome, n: previa.cortes })}</p>
          {previa.segurou && <p role="note">{t('escudo.segurouNo3d')}</p>}
          {previa.regiao.aviso && <p role="note" className="text-amber-800 dark:text-amber-200">{t(`sementes3d.${previa.regiao.aviso}`)}</p>}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void aceitar()} disabled={parado || corrigindo} className={`${principal} basis-full`}>{t(fase === 'gravando' ? 'salvamento.salvando' : 'sementes3d.aceitar')}</button>
            <button type="button" onClick={() => setCorrigindo(true)} disabled={parado || corrigindo} className={`${botao} flex-1`}>{t('sementes3d.corrigir')}</button>
            <button type="button" onClick={() => { setPrevia(null); setCorrigindo(false); setRecado(null) }} disabled={parado} className={`${botao} flex-1`}>{t('sementes.cancelar')}</button>
          </div>
        </div>
      )}
    </div>
  )
  const resultado = (recado || feito) && (
    <div className="space-y-1.5">
      {recado && !(recado.dica && ferramenta !== 'sementes') && <p role={recado.falha ? 'alert' : 'status'} className={`rounded-lg border px-2 py-1 ${recado.falha ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200' : 'border-base-border text-ink'}`}>{recado.texto}</p>}
      {feito && <button type="button" onClick={() => void desfazer()} disabled={parado} className={`${botao} w-full`}>{t('sementes3d.desfazer', { nome: feito.nome, n: feito.itens.length })}</button>}
    </div>
  )

  return {
    gravando: fase === 'gravando',
    temPrevia: previa !== null,
    controles,
    resultado,
    marcar(plano, corte, x, y, dentro) {
      const exame = cena()?.tamanhoDoExame()?.exame
      if (parado || !exame) return
      const [colunas, linhas] = [plano === 'sagital' ? exame.linhas : exame.colunas, plano === 'axial' ? exame.linhas : exame.cortes]
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return // fora da imagem
      mudarPontos([...pontos, { ...voxelDoPlano(plano, corte, Math.floor(x * colunas), Math.floor(y * linhas), exame), dentro, exame }])
    },
    tirarUltimo() {
      if (parado || pontos.length === 0) return false
      mudarPontos(pontos.slice(0, -1))
      return true
    },
    camada({ plano, corte, largura, altura, porPonto, comPontos }) {
      return (
        <>
          {previa && <PreviaNoCorte previa={previa} plano={plano} corte={corte} largura={largura} altura={altura} />}
          {comPontos && (
            <svg viewBox={`0 0 ${largura} ${altura}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
              {pontos.map((p, i) => {
                const lugar = lugarNoPlano(plano, p, p.exame)
                const longe = Math.abs(lugar.corte - corte)
                if (longe > CORTES_PERTO) return null
                const [colunas, linhas] = [plano === 'sagital' ? p.exame.linhas : p.exame.colunas, plano === 'axial' ? p.exame.linhas : p.exame.cortes]
                return (
                  <circle key={i} data-ponto-3d={p.dentro ? 'dentro' : 'fora'} cx={((lugar.u + 0.5) * largura) / colunas} cy={((lugar.v + 0.5) * altura) / linhas} r={6 / porPonto}
                    fill={p.dentro ? '#22c55e' : '#ef4444'} fillOpacity={longe ? 0.35 : 1} stroke="#ffffff" strokeWidth={1.5 / porPonto} />
                )
              })}
            </svg>
          )}
        </>
      )
    },
  }
}
