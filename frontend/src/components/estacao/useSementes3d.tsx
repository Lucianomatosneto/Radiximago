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
import { ehBorda } from '../../lib/pinturaAlgoritmos'
import { useComum, type Comum, type Sementes3d } from '../../lib/pinturaNoQuadro'
import { segurarRegiao } from '../../lib/linhaEscudo'
import { chaveDaEstrutura } from '../../lib/segmentacao3d'
import { caixaDosPontos, denteDeUmaRaiz, lugarNoPlano, noPlano, voxelDoPlano, type Ponto3d, type Tamanho3d } from '../../lib/sementes3d'
import { crescer3dEmSegundoPlano } from '../../lib/sementesEmSegundoPlano'
import { useGravarNoVolume, type ParaGravar } from './useGravarNoVolume'

/** um ponto marcado a ate tantos cortes daqui aparece apagado, para dar nocao de onde esta */
const CORTES_PERTO = 3
interface Previa extends ParaGravar {
  cortes: number
  /** a linha escudo tirou parte da conta */
  segurou: boolean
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
  const { fase, setFase, recado, setRecado, setFeito, gravar, desistir, resultado } = useGravarNoVolume({ curationId, comum, quem: 'semente' })
  const [semDentro, setSemDentro] = useComum(comum, 'semDentro', true)
  const [escolhida] = useComum(comum, 'estrutura', null)
  const [escudos] = useComum(comum, 'escudos', [])
  const [ferramenta] = useComum(comum, 'ferramenta', 'pincel')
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
  const qualEscudo = escudo && JSON.stringify([escudo.pontos, escudo.sagital ?? null, escudo.coronal ?? null, escudo.corte_inicial, escudo.corte_final])
  function largarPrevia() {
    if (previa) desistir()
    setPrevia(null)
    setCorrigindo(false)
  }
  useEffect(() => { largarConta(); largarPrevia() }, [chave, qualEscudo])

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
    const segurou = escudo ? segurarRegiao(regiao, escudo, lido.exame) : 0
    if (segurou > 0 && regiao.voxels === 0) { setRecado({ texto: t('escudo.tudoFora'), dica: true }); return }
    const porCorte = regiao.caixa.colunas * regiao.caixa.linhas
    let cortes = 0
    for (let k = 0; k < regiao.caixa.cortes; k++) if (regiao.mascara.subarray(k * porCorte, (k + 1) * porCorte).includes(1)) cortes++
    desistir() // a previa nova toma o lugar da que nao entrou
    setPrevia({ regiao, exame: lido.exame, estrutura, cortes, segurou: segurou > 0 })
    setCorrigindo(false)
    setFeito(null)
  }

  async function aceitar() {
    if (!previa || !(await gravar(previa, escudo))) return
    setPrevia(null)
    setCorrigindo(false)
    setPontos([])
  }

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
            <button type="button" onClick={() => { largarPrevia(); setRecado(null) }} disabled={parado} className={`${botao} flex-1`}>{t('sementes.cancelar')}</button>
          </div>
        </div>
      )}
    </div>
  )
  return {
    gravando: fase === 'gravando',
    temPrevia: previa !== null,
    controles,
    resultado: resultado(!(recado?.dica && ferramenta !== 'sementes')),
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
