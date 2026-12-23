// APOIO DOS TESTES DE TELAS (13/11/2026). Guia: frontend/testes/LEIA-ME.md.
//
// - montarTela(<Pagina />): monta a tela com as traducoes REAIS em portugues
//   (frontend/messages/pt.json), como o usuario ve;
// - servidorFalso({...}): troca o servidor por respostas inventadas e anota
//   cada pedido que a tela fez (metodo, endereco e corpo), para o teste conferir.
import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { vi } from 'vitest'
import mensagens from '../../../../../frontend/messages/pt.json'
import { textosFaltando } from './textosFaltando'
import { esquecerSessao } from '../../../../../frontend/src/lib/sessao'

export const API = 'http://api.teste' // o mesmo do vitest.config.ts (env)

/** as traducoes reais em volta da tela (tambem serve para o rerender) */
export function comIdioma(tela: ReactElement) {
  return (
    <NextIntlClientProvider
      locale="pt"
      messages={mensagens}
      timeZone="America/Sao_Paulo"
      onError={(erro) => {
        // chave que nao existe em pt.json: o teste falha no fim (preparar.ts)
        if (erro.code === 'MISSING_MESSAGE') textosFaltando.push(erro.message)
      }}
    >
      {tela}
    </NextIntlClientProvider>
  )
}
export const montarTela = (tela: ReactElement) => render(comIdioma(tela))

/** Resposta inventada: corpo (JSON) e codigo HTTP (200 se nao disser). */
export interface RespostaFalsa {
  status?: number
  corpo?: unknown
  /** cabecalhos extras (ex.: content-disposition com o nome do arquivo baixado) */
  cabecalhos?: Record<string, string>
}
/** "SEM_CONEXAO" simula o servidor fora do ar (o fetch da erro). */
export type Rota = RespostaFalsa | 'SEM_CONEXAO' | ((pedido: PedidoFeito) => RespostaFalsa | 'SEM_CONEXAO')

export interface PedidoFeito {
  metodo: string
  caminho: string // sem o endereco do servidor: "/vocabulario?x=1"
  corpo: unknown
}

/**
 * Rotas no formato "METODO /caminho" (o caminho inclui o "?..." quando houver).
 * Terminada em "*", a rota vale para todo caminho que comeca igual.
 * Pedido sem rota cadastrada responde 404 e fica anotado, para o teste perceber.
 */
export function servidorFalso(rotas: Record<string, Rota>) {
  // servidor novo = pagina nova: a resposta de sessao que as telas guardam por
  // 2 segundos (D-8, 07/12/2026) nao vale para o proximo "usuario" do teste
  esquecerSessao()
  const pedidos: PedidoFeito[] = []
  const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada)
    const caminho = url.startsWith(API) ? url.slice(API.length) : url
    const metodo = (init?.method ?? 'GET').toUpperCase()
    let corpo: unknown = undefined
    if (typeof init?.body === 'string') {
      try {
        corpo = JSON.parse(init.body)
      } catch {
        corpo = init.body
      }
    } else if (init?.body instanceof URLSearchParams) {
      // formulario simples (ex.: login): vira { campo: valor }
      corpo = Object.fromEntries(init.body)
    } else if (init?.body instanceof FormData) {
      // formulario com arquivo: cada campo vira texto; o arquivo vira "arquivo:<nome>:<tipo>"
      corpo = Object.fromEntries(
        [...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `arquivo:${(v as File).name}:${v.type}`])
      )
    }
    const pedido = { metodo, caminho, corpo }
    pedidos.push(pedido)
    // rota exata; senao, a rota "com asterisco" cujo comeco bate
    // ("GET /search?*" atende qualquer pesquisa; o teste confere o endereco nos pedidos)
    const chave = `${metodo} ${caminho}`
    const curinga = Object.keys(rotas).find((k) => k.endsWith('*') && chave.startsWith(k.slice(0, -1)))
    const rota = rotas[chave] ?? (curinga ? rotas[curinga] : undefined)
    const resposta = typeof rota === 'function' ? rota(pedido) : rota
    if (resposta === 'SEM_CONEXAO') throw new TypeError('Failed to fetch')
    const { status = 200, corpo: dados = {}, cabecalhos = {} } = resposta ?? { status: 404, corpo: { detail: 'rota nao cadastrada no teste' } }
    // 204 ("deu certo, sem conteudo") nao pode ter corpo
    const texto = status === 204 ? null : JSON.stringify(dados)
    return new Response(texto, { status, headers: { 'Content-Type': 'application/json', ...cabecalhos } })
  })
  vi.stubGlobal('fetch', fetchFalso)
  return {
    pedidos,
    /** pedidos que mudam algo no servidor (tudo menos GET) */
    alteracoes: () => pedidos.filter((p) => p.metodo !== 'GET'),
  }
}
