// O que os testes de pintura na tomografia dividem: exame sintetico e servidor simulado.
import { deflateSync } from 'node:zlib'
import { expect, type Page } from '@playwright/test'
import { CALIBRADO, pontosClaros, type Plano } from './apoio'
import { abrirImagemSalva, responder } from './simular'

export type P2d = Exclude<Plano, 'tresD'>

// exame sintetico: 80 cortes, 120 linhas, 120 colunas, voxel de 0,5 mm; a esfera
// (raio 8 mm) tem o centro em 20 mm nos tres eixos (backend/tests/exame_sintetico.py)
export const [CORTES, LADO, CENTRO] = [80, 120, 20 / 0.5]
/** a imagem de cada plano, como o servidor a monta: o alto do paciente em cima no sagital e no coronal */
export const TAMANHO: Record<P2d, [number, number]> = { axial: [LADO, LADO], sagital: [LADO, CORTES], coronal: [LADO, CORTES] }
export const ESFERA_NA_IMAGEM: Record<P2d, [number, number]> = { axial: [CENTRO, CENTRO], sagital: [CENTRO, CORTES - CENTRO], coronal: [CENTRO, CORTES - CENTRO] }
export const CORTE_DA_ESFERA = 41

/** PNG liso, no tamanho pedido: cinza, ou na cor dada */
export function png(l: number, a: number, cor?: [number, number, number]) {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
  const parte = (tipo: string, dados: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados])
    const [n, fim] = [Buffer.alloc(4), Buffer.alloc(4)]
    n.writeUInt32BE(dados.length)
    fim.writeUInt32BE(crc(corpo))
    return Buffer.concat([n, corpo, fim])
  }
  const cab = Buffer.alloc(13)
  cab.writeUInt32BE(l, 0)
  cab.writeUInt32BE(a, 4)
  cab[8] = 8
  if (cor) cab[9] = 2 // RGB
  const pontos = cor ? Buffer.concat(Array.from({ length: a }, () => Buffer.from([0, ...Array.from({ length: l }, () => cor).flat()]))) : Buffer.alloc((l + 1) * a, 128)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', cab), parte('IDAT', deflateSync(pontos)), parte('IEND', Buffer.alloc(0))])
}

export interface Guardada { id: number; nome: string; cor: string; dente: number | null; plano: P2d; corte: number; mascara: string; [k: string]: unknown }

/** `esperarCarga` = false: segue com os cortes ainda chegando */
export async function abrirEstacao(page: Page, serie = `${CALIBRADO}.1`, novaTela = true, esperarCarga = true) {
  await page.addInitScript((nova) => {
    window.localStorage.setItem('radix-estacao-guia-visto', '1')
    if (nova) window.localStorage.setItem('workstation_v2', '1')
  }, novaTela)
  const guardadas: Guardada[] = []
  const tiradas: { lote: string; itens: Guardada[] }[] = [] // RDX-156: a estrutura inteira apagada
  await page.route('**/reconstrucao/55/geometria', (r) => responder(r, {
    cortes: CORTES, linhas: LADO, colunas: LADO, espacamento_mm: [0.5, 0.5, 0.5], altura_mm: 39.5, calibrado: true, serie_uid: serie,
    limites: { espessura_mm: [0.5, 40], intervalo_mm: [0.2, 10], largura_mm: [5, 80] },
  }))
  await page.route('**/reconstrucao/55/plano.png**', (r) => responder(r, png(...TAMANHO[new URL(r.request().url()).searchParams.get('plano') as P2d])))
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', (r) => responder(r, png(LADO, CORTES)))
  await page.route('**/segmentacoes-pessoais/**', async (r) => {
    const [pedido, id] = [r.request(), Number(new URL(r.request().url()).pathname.split('/').pop())]
    if (pedido.method() === 'OPTIONS') return responder(r, {})
    if (pedido.url().endsWith('/apagadas')) return responder(r, { itens: tiradas.map(({ lote, itens }) => ({ lote, nome: itens[0].nome, cor: itens[0].cor, cortes: itens.length, apagada_em: '2026-12-25T12:00:00Z', guardada_ate: '2027-01-24T12:00:00Z' })) })
    if (pedido.url().endsWith('/recuperar')) {
      const [{ itens }] = tiradas.splice(tiradas.findIndex((x) => pedido.url().includes(`/${x.lote}/`)), 1)
      guardadas.push(...itens)
      return responder(r, { nome: itens[0].nome, cortes: itens.length })
    }
    if (pedido.url().endsWith('/dentes-rapidos')) return responder(r, { itens: [] }) // RDX-207
    if (pedido.method() === 'GET') return responder(r, { itens: guardadas })
    if (pedido.method() === 'DELETE' && pedido.url().includes('/estrutura?')) {
      const nome = new URL(pedido.url()).searchParams.get('nome')
      const itens = guardadas.filter((s) => s.nome === nome)
      guardadas.splice(0, guardadas.length, ...guardadas.filter((s) => s.nome !== nome))
      tiradas.push({ lote: `lote${tiradas.length}`, itens })
      return responder(r, { nome, cortes: itens.length })
    }
    if (pedido.method() === 'POST' && pedido.url().endsWith('/lote')) {
      const { cortes, ...estrutura } = pedido.postDataJSON() as Omit<Guardada, 'plano' | 'corte' | 'mascara'> & { cortes: Pick<Guardada, 'plano' | 'corte' | 'mascara'>[] }
      const itens = cortes.map((c) => {
        const s = { ...estrutura, ...c, id: Math.max(0, ...guardadas.map((x) => x.id)) + 1, curation_id: 101, largura: LADO, altura: LADO, atualizado_em: new Date().toISOString() } as Guardada
        guardadas.push(s)
        return { id: s.id, versao: s.atualizado_em, anterior: null }
      })
      return responder(r, { itens })
    }
    if (pedido.method() === 'POST' && pedido.url().endsWith('/lote/desfazer')) {
      const { itens } = pedido.postDataJSON() as { itens: { id: number }[] }
      guardadas.splice(0, guardadas.length, ...guardadas.filter((s) => !itens.some((i) => i.id === s.id)))
      return responder(r, { desfeitos: itens.length })
    }
    if (pedido.method() === 'POST') {
      const dados = pedido.postDataJSON() as Guardada
      const [largura, altura] = TAMANHO[dados.plano]
      guardadas.push({ ...dados, id: guardadas.length + 1, curation_id: 101, largura, altura, atualizado_em: new Date().toISOString() })
      return responder(r, guardadas.at(-1))
    }
    const s = guardadas.find((x) => x.id === id)!
    Object.assign(s, pedido.postDataJSON(), { atualizado_em: new Date().toISOString() })
    return responder(r, s)
  })
  // RDX-157: a linha escudo de cada estrutura
  const linhas: { nome: string; [k: string]: unknown }[] = []
  await page.route('**/segmentacoes/ficha/101/escudo**', (r) => {
    const [pedido, url] = [r.request(), new URL(r.request().url())]
    if (pedido.method() === 'OPTIONS') return responder(r, {})
    if (url.pathname.endsWith('/escudos')) return responder(r, { itens: linhas })
    if (url.pathname.endsWith('/fora')) return responder(r, { cortes: 0, pixels: 0 })
    const dados = pedido.postDataJSON() as { nome: string }
    // o que nao veio fica como esta (RDX-211)
    const nova = { pontos: [[0, 0], [1, 0], [1, 1], [0, 1]], sagital: null, coronal: null, corte_inicial: 0, corte_final: CORTES - 1, ligada: true, ...linhas.find((l) => l.nome === dados.nome), ...dados, cortes: CORTES, linhas: LADO, colunas: LADO, atualizado_em: null }
    linhas.splice(0, linhas.length, ...linhas.filter((l) => l.nome !== nova.nome), nova)
    return responder(r, nova)
  })
  await page.route('**/search/101/series', (r) => responder(r, { series: [{ series_instance_uid: `${CALIBRADO}.1`, modalidade: 'CT', total_instancias: CORTES, descricao: 'Exame sintetico' }] }))
  await page.route('**/search/101/serie-info', (r) => responder(r, { eh_serie: true, total_cortes: CORTES, orthanc_reference_id: 55 }))
  await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: CORTES })
  await page.locator('[data-celula="0"]').dblclick()
  await page.locator('[data-abrir-estacao]').click()
  if (esperarCarga) await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 90_000 }).toBeGreaterThan(500)
  return guardadas
}
