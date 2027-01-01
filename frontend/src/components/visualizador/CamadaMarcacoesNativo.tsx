'use client'

/**
 * CAMADA DE MARCACOES do visor 2D nativo (13/12/2026).
 *
 * Desenha as marcacoes (do curador e as SUGERIDAS pelo revisor) por cima do
 * visor nativo, acompanhando zoom/mover/giro. Reaproveita a MESMA geometria do
 * Radix (`geometriaMarcacao`): a unica diferenca e a funcao `paraTela`, que aqui
 * vem do Cornerstone (vista do visor), em vez do tamanho fixo da miniatura.
 *
 * Por que isto existe: na Curadoria as marcacoes sao uma camada nativa; ja na
 * segunda opiniao (e na Pesquisa) elas eram desenhadas DENTRO do OHIF. Para o
 * visor nativo substituir o OHIF nessas telas, ele precisa desenhar as marcacoes
 * - e e o que esta camada faz.
 *
 * HOLOFOTE (14/12/2026): com `holofote` ligado, escurece a imagem FORA das
 * marcacoes (so as formas fechadas - oval/retangulo - "furam" o escuro), para
 * destacar a lesao. Antes so o OHIF tinha isto.
 */
import { useEffect, useId, useState } from 'react'
import { geometriaMarcacao, corMarcacao, type Marcacao } from '../../lib/marcacoes'
import { textoMarcacao } from '../../lib/descricaoCuradoria'
import type { Visor2d } from '../../lib/estacao/motor2d'

// descritor da marcacao para o tooltip (hover): o nome ESPECIFICO do achado
// (achado_rotulo, ex.: "Cárie em dentina") quando houver, senao o rotulo geral
function descritorMarcacao(m: Marcacao): string {
  const especifico = (m.achado_rotulo ?? '').trim()
  if (especifico) return especifico
  const geral = textoMarcacao(m)
  return geral === '—' ? '' : geral
}

const ROSA_SUGERIDA = '#F472B6'
// marcacoes PESSOAIS (16/12/2026): cor ambar, distinta do curador (cor do
// achado) e das sugeridas (rosa) - deixa claro que sao notas do proprio usuario
const AMBAR_PESSOAL = '#FBBF24'

export default function CamadaMarcacoesNativo({
  visor,
  marcacoes,
  sugeridas = [],
  pessoais = [],
  aoClicarPessoal,
  mostrar,
  holofote = false,
  foco = null,
  isolada = null,
  aoIsolar,
  noCorte = () => true,
}: {
  visor: Visor2d | null
  marcacoes: Marcacao[]
  sugeridas?: Marcacao[]
  /** marcacoes PESSOAIS do usuario (apoio de estudo) - sempre visiveis, ambar */
  pessoais?: Marcacao[]
  /** clicar numa marcacao pessoal (ex.: para abrir/editar o descritor dela) */
  aoClicarPessoal?: (id: string) => void
  /** mostra/esconde as marcacoes do curador (as sugeridas aparecem sempre) */
  mostrar: boolean
  /** escurece a imagem fora das marcacoes (destaque da lesao) */
  holofote?: boolean
  /** marcacao do curador (posicao na lista) em destaque: aparece mesmo com as outras escondidas */
  foco?: number | null
  /** so esta marcacao do curador aparece (posicao na lista) */
  isolada?: number | null
  /** clicar numa marcacao do curador (para isolar, ou mostrar todas de novo) */
  aoIsolar?: (indice: number) => void
  /** a marcacao e da imagem que esta na tela? (RDX-322: numa tomografia, so as do corte aberto) */
  noCorte?: (m: Marcacao) => boolean
}) {
  // re-desenha quando a vista muda (zoom/mover/giro/tamanho)
  const [, forcar] = useState(0)
  const maskId = useId()
  useEffect(() => {
    if (!visor) return
    return visor.assinarVista(() => forcar((n) => n + 1))
  }, [visor])

  const vista = visor?.vista() ?? null
  if (!vista) return null

  const paraTela = (rx: number, ry: number): [number, number] =>
    vista.paraTela(rx, ry) ?? [Number.NaN, Number.NaN]

  // RDX-311, as regras que o OHIF seguia: a marcacao em foco aparece sempre, mesmo com as
  // outras desligadas ou isolada outra; a que esta em destaque fica por cima e as demais, claras
  const existe = (i: number | null) => i !== null && i < marcacoes.length
  const soEsta = existe(isolada) ? isolada : null
  const destaque = existe(foco) && noCorte(marcacoes[foco!]) ? foco : mostrar ? soEsta : null
  const curador = marcacoes
    .map((m, i) => ({ m, numero: i + 1, sugerida: false, destacada: i === destaque }))
    .filter((c, i) => i === foco || (mostrar && (soEsta === null || i === soEsta)))
  const itens = [...curador, ...sugeridas.map((m, i) => ({ m, numero: i + 1, sugerida: true, destacada: false }))]
    .filter(({ m }) => noCorte(m)) // depois de numerar: cada uma mantem o seu numero
    .sort((a, b) => Number(a.destacada) - Number(b.destacada))
  // geometria de cada marcacao, reusada pelo holofote e pelos tracos
  const itensG = itens
    .map((it) => ({ ...it, g: geometriaMarcacao(it.m, paraTela) }))
    .filter(({ g }) => Number.isFinite(g.selo[0]) && Number.isFinite(g.pontos[0]?.[0]))
  // so as formas FECHADAS (oval/retangulo) "furam" o escuro do holofote; setas
  // nao tem area, entao nao recortam nada
  const emDestaque = itensG.filter(({ destacada, g }) => destacada && !g.seta)
  const furos = emDestaque.length ? emDestaque : itensG.filter(({ g }) => !g.seta)
  // marcacoes pessoais: numeradas a parte, sempre visiveis (independem do
  // `mostrar`, que e so das marcacoes do curador)
  const pessoaisG = pessoais
    .map((m, i) => ({ m, numero: i + 1, g: geometriaMarcacao(m, paraTela) }))
    .filter(({ m, g }) => noCorte(m) && Number.isFinite(g.selo[0]) && Number.isFinite(g.pontos[0]?.[0]))

  return (
    <svg
      width={vista.largura}
      height={vista.altura}
      className="pointer-events-none absolute inset-0 overflow-visible"
      aria-hidden="true"
    >
      {holofote && furos.length > 0 && (
        <>
          <defs>
            <mask id={maskId}>
              <rect x={0} y={0} width={vista.largura} height={vista.altura} fill="white" />
              {furos.map(({ g }, k) => (
                <path key={`furo-${k}`} d={g.caminho} fill="black" />
              ))}
            </mask>
          </defs>
          <rect x={0} y={0} width={vista.largura} height={vista.altura} fill="#000" opacity={0.6} mask={`url(#${maskId})`} />
        </>
      )}
      {itensG.map(({ m, numero, sugerida, destacada, g }, k) => {
        const cor = sugerida ? ROSA_SUGERIDA : corMarcacao(m)
        // ao passar o mouse no contorno ou no selo, mostra o descritor (tooltip
        // nativo via <title>). pointer-events: auto só nas formas pintadas - o
        // meio vazio da marcação continua deixando o mouse chegar na imagem.
        const descritor = descritorMarcacao(m)
        const dica = descritor ? `${numero}. ${descritor}` : `${numero}`
        return (
          <g
            key={m.id ?? k}
            style={{ pointerEvents: 'auto', cursor: aoIsolar && !sugerida ? 'pointer' : undefined }}
            opacity={destaque !== null && !destacada && !sugerida ? 0.35 : undefined}
            data-destacada={destacada || undefined}
            onClick={aoIsolar && !sugerida ? () => aoIsolar(numero - 1) : undefined}
          >
            <title>{dica}</title>
            <path
              d={g.caminho}
              fill="none"
              stroke={cor}
              strokeWidth={destacada ? 4 : 2}
              strokeDasharray={sugerida ? '5 3' : undefined}
            />
            {g.seta && <path d={g.seta.ponta} fill="none" stroke={cor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <circle cx={g.selo[0]} cy={g.selo[1]} r={11} fill={cor} stroke="#0b1220" strokeWidth={2} />
            <text x={g.selo[0]} y={g.selo[1]} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={700} fill="#0b1220">
              {numero}
            </text>
          </g>
        )
      })}
      {pessoaisG.map(({ m, numero, g }, k) => {
        const descritor = descritorMarcacao(m)
        const dica = descritor ? `${numero}. ${descritor}` : `${numero}`
        return (
          <g
            key={m.id ?? `p${k}`}
            style={{ pointerEvents: 'auto', cursor: aoClicarPessoal ? 'pointer' : undefined }}
            onClick={aoClicarPessoal ? () => aoClicarPessoal(m.id ?? '') : undefined}
          >
            <title>{dica}</title>
            <path d={g.caminho} fill="none" stroke={AMBAR_PESSOAL} strokeWidth={2} />
            {g.seta && <path d={g.seta.ponta} fill="none" stroke={AMBAR_PESSOAL} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <circle cx={g.selo[0]} cy={g.selo[1]} r={11} fill={AMBAR_PESSOAL} stroke="#0b1220" strokeWidth={2} />
            <text x={g.selo[0]} y={g.selo[1]} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={700} fill="#0b1220">
              {numero}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
