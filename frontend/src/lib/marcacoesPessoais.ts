'use client'

/**
 * MARCACOES PESSOAIS POR FORMA (16/12/2026) - item 6.
 *
 * Marcacao pessoal de estudo (seta/oval/retangulo) do proprio usuario sobre
 * uma imagem, com descritor oficial (DeCS/achado) OPCIONAL "so como apoio".
 * Reusa a rota /annotations (ja escopada por usuario) e o backend que ganhou
 * os campos forma/geometria/descritor. NADA disso toca a curadoria oficial.
 *
 * A geometria usa o MESMO formato de Marcacao (lib/marcacoes.ts): oval/
 * retangulo com x,y,largura,altura; seta com x1,y1,x2,y2; angulo opcional -
 * assim o desenho (CamadaDesenhoNativo) e o render (CamadaMarcacoesNativo)
 * funcionam sem conversao.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Marcacao, TipoMarcacao } from './marcacoes'

/** uma marcacao pessoal ja carregada (Marcacao + o id da anotacao no banco) */
export interface MarcacaoPessoal extends Marcacao {
  anotacaoId: number
}

/** geometria como vem/vai ao backend (subconjunto de Marcacao) */
interface GeometriaApi {
  tipo?: string
  x?: number | null
  y?: number | null
  largura?: number | null
  altura?: number | null
  x1?: number | null
  y1?: number | null
  x2?: number | null
  y2?: number | null
  angulo?: number | null
  /** tomografia: o corte em que foi feita (RDX-330) */
  plano?: Marcacao['plano']
  corte?: number | null
}

interface AnotacaoApi {
  id: number
  forma: string | null
  geometria: GeometriaApi | null
  descritor_codigo: string | null
  descritor_rotulo: string | null
}

const num = (v: number | null | undefined): number | undefined => (v === null || v === undefined ? undefined : v)

function paraMarcacao(a: AnotacaoApi): MarcacaoPessoal | null {
  if (!a.forma || !a.geometria) return null // ignora as notas de texto antigas
  const g = a.geometria
  return {
    anotacaoId: a.id,
    id: `p${a.id}`,
    tipo: a.forma as TipoMarcacao,
    x: num(g.x), y: num(g.y), largura: num(g.largura), altura: num(g.altura),
    x1: num(g.x1), y1: num(g.y1), x2: num(g.x2), y2: num(g.y2),
    angulo: g.angulo ?? null,
    plano: g.plano ?? null, corte: g.corte ?? null,
    achado: a.descritor_codigo,
    achado_rotulo: a.descritor_rotulo,
  }
}

function corpoGeometria(m: Marcacao): GeometriaApi {
  return {
    tipo: m.tipo,
    x: m.x ?? null, y: m.y ?? null, largura: m.largura ?? null, altura: m.altura ?? null,
    x1: m.x1 ?? null, y1: m.y1 ?? null, x2: m.x2 ?? null, y2: m.y2 ?? null,
    angulo: m.angulo ?? null,
    plano: m.plano ?? null, corte: m.corte ?? null,
  }
}

/**
 * Gerencia as marcacoes pessoais de UMA imagem: carrega, cria (desenho),
 * remove e define/limpa o descritor oficial (apoio). curationId null => vazio.
 */
export function useMarcacoesPessoais(curationId: number | null) {
  const [lista, setLista] = useState<MarcacaoPessoal[]>([])
  const base = process.env.NEXT_PUBLIC_API_URL

  // a resposta que chega depois de trocar de imagem nao pode por a marcacao de uma sobre a outra (RDX-330)
  const aberta = useRef(curationId)
  aberta.current = curationId

  const carregar = useCallback(async () => {
    if (curationId === null) return
    try {
      const r = await fetch(`${base}/annotations/${curationId}`, { credentials: 'include' })
      if (!r.ok) return
      const d = await r.json()
      const itens = ((d.itens ?? []) as AnotacaoApi[]).map(paraMarcacao).filter((m): m is MarcacaoPessoal => m !== null)
      if (aberta.current === curationId) setLista(itens)
    } catch {
      /* silencioso: sem conexao, a imagem segue sem as marcacoes pessoais */
    }
  }, [base, curationId])

  useEffect(() => { setLista([]); void carregar() }, [carregar])

  const criar = useCallback(async (m: Marcacao, descritor?: { codigo: string; rotulo: string } | null): Promise<MarcacaoPessoal | null> => {
    if (curationId === null) return null
    try {
      const r = await fetch(`${base}/annotations/${curationId}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forma: m.tipo, geometria: corpoGeometria(m),
          descritor_codigo: descritor?.codigo ?? null, descritor_rotulo: descritor?.rotulo ?? null,
        }),
      })
      if (!r.ok) return null
      const criada: AnotacaoApi = await r.json()
      await carregar()
      return paraMarcacao(criada)
    } catch { return null }
  }, [base, curationId, carregar])

  const remover = useCallback(async (anotacaoId: number) => {
    try {
      const r = await fetch(`${base}/annotations/${anotacaoId}`, { method: 'DELETE', credentials: 'include' })
      if (r.ok) await carregar()
    } catch { /* silencioso */ }
  }, [base, carregar])

  const definirDescritor = useCallback(async (mp: MarcacaoPessoal, codigo: string | null, rotulo: string | null) => {
    try {
      const r = await fetch(`${base}/annotations/${mp.anotacaoId}`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forma: mp.tipo, geometria: corpoGeometria(mp), descritor_codigo: codigo, descritor_rotulo: rotulo }),
      })
      if (r.ok) await carregar()
    } catch { /* silencioso */ }
  }, [base, carregar])

  return { lista, criar, remover, definirDescritor, recarregar: carregar }
}
