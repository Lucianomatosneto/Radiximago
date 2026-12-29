'use client'

/**
 * A TINTA E A LINHA ESCUDO ENQUANTO OS CORTES PASSAM (RDX-216). O pintor so abre no corte em que a pessoa para:
 * sao rede, mascara e desfazer de cada corte. Ate la, a imagem trocava e a tinta sumia. Aqui, sem rede, aparece
 * o que a tela ja sabe do corte aberto: a pintura feita nele, a secao que veio com o corte vizinho e a linha.
 * Nada disto recebe o mouse, e nada e de outro corte: sem saber, avisa que esta carregando.
 */
import { useReducer, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import type { Encaixe, Plano2d } from '../../lib/estacao/cena'
import { caixaDoCorte, dependeDaSecao, lerOpacidade, listaEmDia, tintaConhecida, type Comum } from '../../lib/pinturaNoQuadro'
import { agruparPorEstrutura, chaveDaEstrutura } from '../../lib/segmentacao3d'
import { tamanhoDaMascara } from '../../lib/segmentacoes'
import AvisoDaTinta from './AvisoDaTinta'
import { ContornoDoEscudo } from './LinhaEscudo'
import PreviaDaTinta from './PreviaDaTinta'
import SecaoPintada from './SecaoPintada'
import { desenhoDe } from './useLinhaEscudo'

export default function TintaDePassagem({ curationId, plano, corte, encaixe, comum, comSecoes, semTintaDesde }: {
  curationId: number
  plano: Plano2d
  /** contado a partir de 0 */
  corte: number
  encaixe: Encaixe | null
  comum: Comum
  /** as secoes das outras vistas aparecem (plano Workstation) */
  comSecoes: boolean
  semTintaDesde: RefObject<number | null>
}) {
  const t = useTranslations('Segmentacao')
  const [, refazer] = useReducer((n: number) => n + 1, 0)
  const { todasTc = [], ocultas = [], estrutura, escudos = [], linhasNaoSalvas = {}, contorno, escondendo } = comum.valores
  const opacidade = comum.valores.opacidade ?? lerOpacidade()
  const soBorda = contorno || opacidade === 0
  const grupos = agruparPorEstrutura(todasTc).filter((g) => !ocultas.includes(g.chave))
  const secoes = comSecoes ? comum.secoes.noCorte(curationId, plano, corte) : {}
  const emDia = listaEmDia(comum, curationId, 'pessoal')
  const daqui = emDia ? tintaConhecida(comum, todasTc, plano, corte) : new Map()
  const tintas = grupos.map((g) => ({ chave: g.chave, url: secoes[g.chave], previa: soBorda ? undefined : daqui.get(g.chave) })).filter((g) => g.url || g.previa).sort((a, b) => a.chave.localeCompare(b.chave))

  const natural = comum.tamanhos.get(plano)
  const tam = natural && tamanhoDaMascara(natural.largura, natural.altura)
  const caixa = encaixe && tam ? caixaDoCorte(encaixe, tam.largura, tam.altura) : null
  /** sem as secoes, so existe o que esta na lista: este corte nao tem pintura, e nao ha o que esperar */
  const nadaAqui = !comSecoes && emDia && daqui.size === 0
  // sem encaixe, as linhas estao giradas: ali nao se pinta, e outro aviso ja diz isso
  const pintados = grupos.filter((g) => g.cortes > 0)
  const aVista = (g: (typeof tintas)[number]) => !!g.url || (!!g.previa && comum.mascaras.aberta(g.previa.mascara))
  // a secao de outra estrutura, que pode estar vazia, nao diz que a tinta desta chegou (RDX-231)
  const faltaAlguma = pintados.some((g) => !secoes[g.chave] && (daqui.has(g.chave) ? !tintas.some((x) => x.chave === g.chave && aVista(x)) : comSecoes && (!emDia || dependeDaSecao(g, todasTc, plano, corte))))
  const faltando = !!encaixe && pintados.length > 0 && !nadaAqui && (!tintas.some(aVista) || !caixa || faltaAlguma)
  const chave = estrutura ? chaveDaEstrutura(estrutura.nome) : null
  const escudo = escudos.find((e) => chaveDaEstrutura(e.nome) === chave)
  const naoSalva = chave === null ? undefined : desenhoDe(linhasNaoSalvas[chave], plano)
  return (
    <div data-tinta-de-passagem={corte + 1} className="pointer-events-none absolute inset-0 overflow-hidden">
      <AvisoDaTinta falta={faltando} desde={semTintaDesde} texto={t('carregandoTinta')} />
      {caixa && tam && (
        // outro corte, outros elementos: uma imagem reaproveitada mostraria a do corte anterior ate a nova abrir
        <div key={corte} className="absolute origin-top-left" style={caixa.estilo}>
          <div className="absolute inset-0" style={{ visibility: escondendo ? 'hidden' : undefined }}>
            {tintas.map((g) => (
              <div key={g.chave} data-tinta-de={g.chave} className="absolute inset-0" style={{ opacity: soBorda ? 1 : opacidade }}>
                {g.url ? <SecaoPintada chave={g.chave} url={g.url} contorno={soBorda} nitida={caixa.porPonto >= 3} /> : <PreviaDaTinta chave={g.chave} pintura={g.previa} abertas={comum.mascaras} nitida={caixa.porPonto >= 3} aoAbrir={refazer} />}
              </div>
            ))}
          </div>
          {(escudo || naoSalva) && (
            <ContornoDoEscudo escudo={escudo} desenho={null} naoSalva={naoSalva} plano={plano} corte={corte} largura={tam.largura} altura={tam.altura} porPonto={caixa.porPonto} />
          )}
        </div>
      )}
    </div>
  )
}
