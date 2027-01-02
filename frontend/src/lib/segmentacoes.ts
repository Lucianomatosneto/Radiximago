// SEGMENTACAO (pintura de estruturas) - pedido de 22/10/2026.
// O curador pinta uma estrutura (ex.: dente 36) pixel a pixel. Cada
// estrutura tem nome, dente FDI opcional, cor e uma MASCARA: imagem PNG
// cobrindo a radiografia INTEIRA (pintado = opaco, resto = transparente).
// Backend: app/modules/segmentacoes.py e segmentacoes_router.py.

import type { VolumeEstrutura } from './segmentacao3d'
import { dentesDoQuadrante } from './dentesFdi'
import { fetchOuNulo } from './fetchSeguro'
import type { Tubo } from './linhaEscudo'
import type { PontoDoDente } from './roteiroDoDente'

const SEM_CONEXAO = 'Sem conexão com o servidor. Tente de novo.'

export interface Segmentacao {
  id: number
  curation_id: number
  nome: string
  dente: number | null
  cor: string
  largura: number
  altura: number
  /** data URL PNG: branco opaco onde foi pintado */
  mascara: string
  /** quantos pontos estao pintados; 0 = vazia (RDX-123) */
  pixels?: number
  atualizado_em: string | null
  /** tomografia (24/11/2026): o corte pintado; null = radiografia */
  plano?: 'axial' | 'sagital' | 'coronal' | null
  corte?: number | null
  /** precisão semiautomática (21/12/2026): faixa de densidade (HU) que refina o
   *  VOLUME no cálculo (a pintura não muda). Nulo = sem filtro. */
  limiar_min?: number | null
  limiar_max?: number | null
}

const API = process.env.NEXT_PUBLIC_API_URL

/** Paleta das estruturas (Okabe-Ito + extras): legivel para daltonicos. */
export const CORES_ESTRUTURA = [
  '#56b4e9',
  '#e69f00',
  '#009e73',
  '#cc79a7',
  '#f0e442',
  '#d55e00',
  '#0072b2',
  '#b8e986',
  '#ff8fa3',
  '#c3cedd',
]

export function proximaCor(usadas: string[]): string {
  return CORES_ESTRUTURA.find((c) => !usadas.includes(c)) ?? CORES_ESTRUTURA[usadas.length % CORES_ESTRUTURA.length]
}

/** Tipos de estrutura sugeridos ao criar (o nome pode ser editado). */
export const TIPOS_ESTRUTURA = ['dente', 'canal', 'lesao', 'restauracao', 'osso', 'outra'] as const
export type TipoEstrutura = (typeof TIPOS_ESTRUTURA)[number]

/** Todos os dentes permanentes, na ordem dos quadrantes 1, 2, 3, 4. */
export const TODOS_OS_DENTES: number[] = ([1, 2, 3, 4] as const).flatMap((q) => dentesDoQuadrante(q))

/** o erro leva o codigo HTTP: quem salva a pintura trata 404 e 409 de outro jeito */
async function erroDaResposta(r: Response, padrao: string): Promise<Error> {
  try {
    const dados = await r.json()
    if (typeof dados?.detail === 'string') return Object.assign(new Error(dados.detail), { status: r.status })
  } catch {
    // sem corpo legivel
  }
  return Object.assign(new Error(padrao), { status: r.status })
}

export async function listarSegmentacoes(curationId: number): Promise<Segmentacao[]> {
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}`, { credentials: 'include', cache: 'no-store' })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível carregar a pintura.')
  return (await r.json()).itens as Segmentacao[]
}

export type TotaisDasAreas = { pessoal: number; ficha: number }
/** Quantas estruturas ha em cada area de pintura do exame (RDX-060). Falhou: null, e a tela nao afirma nada. */
export async function contarAreasDePintura(curationId: number): Promise<TotaisDasAreas | null> {
  const r = await fetchOuNulo(`${API}/segmentacoes/areas/${curationId}`, { credentials: 'include', cache: 'no-store' })
  return r?.ok ? r.json().catch(() => null) : null
}
const ouvintes = new Set<(ficha: number | null) => void>()
/** avisa quando uma estrutura foi criada, renomeada, apagada ou publicada nesta pagina (null = ficha nao informada) */
export function ouvirEstruturas(f: (ficha: number | null) => void): () => void {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}
const estruturasMudaram = (ficha: number | null) => ouvintes.forEach((f) => f(ficha))

export async function criarSegmentacao(
  curationId: number,
  dados: { nome: string; dente: number | null; cor: string; mascara: string; plano?: 'axial' | 'sagital' | 'coronal'; corte?: number }
): Promise<Segmentacao> {
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível criar a estrutura.')
  estruturasMudaram(curationId)
  return r.json()
}

/** ninguem pinta durante a troca de nome (RDX-086): nao pode ser para sempre */
const prazoDoNome = (dados: { nome?: string }) => (dados.nome === undefined ? {} : { signal: AbortSignal.timeout(PRAZO_DO_LOTE_MS) })

export async function alterarSegmentacao(
  id: number,
  dados: Partial<{ nome: string; dente: number; sem_dente: boolean; cor: string; mascara: string; versao_esperada: string; limiar_min: number | null; limiar_max: number | null; sem_limiar: boolean }>
): Promise<Segmentacao> {
  const r = await fetchOuNulo(`${API}/segmentacoes/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
    ...prazoDoNome(dados),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível salvar a pintura.')
  if (dados.nome !== undefined) estruturasMudaram(null)
  return r.json()
}

/**
 * Grava a faixa de densidade em todos os cortes da estrutura e devolve o volume, num pedido
 * so (RDX-084): era um por corte pintado, cada um esperando a internet, e mais o do volume.
 * `faixa` null = sem filtro.
 */
export async function aplicarFaixaNaEstrutura(curationId: number, nome: string, faixa: { min: number; max: number } | null, pessoal: boolean) {
  const r = await fetchOuNulo(`${API}/segmentacoes/ficha/${curationId}/estrutura-limiar`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome, pessoal, ...(faixa ? { limiar_min: faixa.min, limiar_max: faixa.max } : { sem_limiar: true }) }),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível salvar a pintura.')
  return (await r.json()) as { itens: { id: number; atualizado_em: string | null }[]; volume: VolumeEstrutura | null }
}

/** Como esta pintura estava antes (RDX-035), da mais nova para a mais antiga. */
export interface VersaoDaPintura { id: number; salva_em: string; pixels: number; mascara: string }
export async function listarVersoesDaPintura(id: number, pessoal: boolean): Promise<VersaoDaPintura[]> {
  const r = await fetchOuNulo(`${API}/${pessoal ? 'segmentacoes-pessoais' : 'segmentacoes'}/${id}/versoes`, { credentials: 'include', cache: 'no-store' })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível carregar as versões anteriores.')
  return (await r.json()).itens as VersaoDaPintura[]
}

export async function apagarSegmentacao(id: number): Promise<void> {
  const r = await fetchOuNulo(`${API}/segmentacoes/${id}`, { method: 'DELETE', credentials: 'include' })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível apagar a estrutura.')
  estruturasMudaram(null)
}

// ------------------------------------------------------------------ a estrutura INTEIRA (RDX-156)
/** Uma estrutura apagada de todos os cortes, que ainda da para recuperar. */
export interface EstruturaApagada { lote: string; nome: string; cor: string; cortes: number; apagada_em: string; guardada_ate: string }

async function pedirDaEstrutura<T>(pessoal: boolean, caminho: string, method: string, padrao: string, corpo?: object): Promise<T> {
  const r = await fetchOuNulo(`${API}/${pessoal ? 'segmentacoes-pessoais' : 'segmentacoes'}/ficha/${caminho}`, {
    method, credentials: 'include', cache: 'no-store',
    signal: AbortSignal.timeout(PRAZO_DO_LOTE_MS), // ninguem pinta enquanto isso: nao pode ser para sempre
    ...(corpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {}),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, padrao)
  return r.json()
}
/** Tira a estrutura de todos os cortes; devolve em quantos ela estava pintada. */
export async function apagarEstruturaInteira(curationId: number, nome: string, pessoal: boolean): Promise<number> {
  const { cortes } = await pedirDaEstrutura<{ cortes: number }>(pessoal, `${curationId}/estrutura?nome=${encodeURIComponent(nome)}`, 'DELETE', 'Não foi possível apagar a estrutura.')
  estruturasMudaram(curationId)
  return cortes
}
/** RDX-086: troca o nome em todos os cortes da tomografia, ou em nenhum. */
export async function renomearEstrutura(curationId: number, nome: string, novoNome: string, pessoal: boolean): Promise<void> {
  await pedirDaEstrutura(pessoal, `${curationId}/estrutura-nome`, 'PUT', 'Não foi possível trocar o nome da estrutura.', { nome, novo_nome: novoNome })
  estruturasMudaram(curationId)
}
export const listarApagadas = async (curationId: number, pessoal: boolean) =>
  (await pedirDaEstrutura<{ itens: EstruturaApagada[] }>(pessoal, `${curationId}/apagadas`, 'GET', 'Não foi possível carregar as estruturas apagadas.')).itens
export async function recuperarApagada(curationId: number, lote: string, pessoal: boolean): Promise<{ nome: string; cortes: number }> {
  const feito = await pedirDaEstrutura<{ nome: string; cortes: number }>(pessoal, `${curationId}/apagadas/${lote}/recuperar`, 'POST', 'Não foi possível recuperar a estrutura.')
  estruturasMudaram(curationId)
  return feito
}

/** RDX-364: um pedaco da pintura, em voxels da tomografia. `dados`: 1 bit por voxel, x mais rapido */
export interface PedacoATirar { dimensoes: [number, number, number]; inicio: [number, number, number]; dados: string }
/** um corte que perdeu o pedaco, e como ele estava */
export interface CorteSemPedaco { id: number; versao: string; anterior: string
  /** a versao que o corte tinha; nulo = nasceu agora */
  versao_antes?: string | null }
/** Tira o pedaco de todos os cortes da estrutura, nos tres planos, ou de nenhum. Repetir nao tira mais nada. */
export const tirarPedaco = async (curationId: number, nome: string, pessoal: boolean, pedaco: PedacoATirar) =>
  (await pedirDaEstrutura<{ itens: CorteSemPedaco[] }>(false, `${curationId}/estrutura-tirar`, 'POST', 'Não foi possível tirar a tinta.', { nome, pessoal, ...pedaco })).itens
/** RDX-366: poe o pedaco nos cortes axiais, ou em nenhum; o que bate em outra estrutura, ou passa da linha escudo, fica de fora */
export const porPedaco = async (curationId: number, nome: string, pessoal: boolean, pedaco: PedacoATirar) =>
  (await pedirDaEstrutura<{ itens: CorteSemPedaco[] }>(false, `${curationId}/estrutura-acrescentar`, 'POST', 'Não foi possível acrescentar a tinta.', { nome, pessoal, ...pedaco })).itens
/** volta os cortes que `tirarPedaco` ou `porPedaco` mudaram */
export const devolverPedacos = (curationId: number, nome: string, pessoal: boolean, itens: CorteSemPedaco[]) =>
  pedirDaEstrutura<{ desfeitos: number }>(false, `${curationId}/estrutura-tirar/desfazer`, 'POST', 'Não foi possível desfazer.', { nome, pessoal, itens })

// ------------------------------------------------------------------ a LINHA ESCUDO (RDX-157)
/** O limite de uma estrutura: nenhuma ferramenta pinta fora dele. Vale nas duas areas. */
/** `dente`: o numero, guardado para quando a estrutura ainda nao tem tinta (RDX-232) */
export interface Escudo extends Tubo { nome: string; dente?: number | null; ligada: boolean; atualizado_em: string | null }
const qualEscudo = (nome: string, pessoal: boolean) => new URLSearchParams({ nome, pessoal: String(pessoal) })
export const listarEscudos = async (curationId: number, pessoal: boolean) =>
  (await pedirDaEstrutura<{ itens: Escudo[] }>(false, `${curationId}/escudos?pessoal=${pessoal}`, 'GET', 'Não foi possível carregar a linha escudo.')).itens
export const gravarEscudo = (curationId: number, dados: Pick<Escudo, 'nome'> & Partial<Pick<Escudo, 'pontos' | 'sagital' | 'coronal' | 'corte_inicial' | 'corte_final' | 'ligada' | 'dente'>> & { pessoal: boolean }) =>
  pedirDaEstrutura<Escudo>(false, `${curationId}/escudo`, 'PUT', 'Não foi possível salvar a linha escudo.', dados)
export const apagarEscudo = (curationId: number, nome: string, pessoal: boolean) =>
  pedirDaEstrutura<{ nome: string }>(false, `${curationId}/escudo?${qualEscudo(nome, pessoal)}`, 'DELETE', 'Não foi possível apagar a linha escudo.')
export const contarForaDoEscudo = (curationId: number, nome: string, pessoal: boolean) =>
  pedirDaEstrutura<{ cortes: number; pixels: number }>(false, `${curationId}/escudo/fora?${qualEscudo(nome, pessoal)}`, 'GET', 'Não foi possível conferir a pintura.')
/** cada corte guarda como estava, em "Versões anteriores" */
export const apagarForaDoEscudo = (curationId: number, nome: string, pessoal: boolean) =>
  pedirDaEstrutura<{ cortes: number; pixels: number }>(false, `${curationId}/escudo/apagar-fora`, 'POST', 'Não foi possível apagar o que está fora da linha.', { nome, pessoal })

// ------------------------------------------------------------------ camada PESSOAL
// 20/12/2026 (revisão da D16): pintura PESSOAL (uso próprio), de qualquer perfil
// que pode abrir a imagem — privada do dono, separada da camada oficial. Mesma
// forma de dados; só muda o caminho (/segmentacoes-pessoais).
const API_PESSOAL = `${API}/segmentacoes-pessoais`

export async function listarSegmentacoesPessoais(curationId: number, prazoMs?: number): Promise<Segmentacao[]> {
  const r = await fetchOuNulo(`${API_PESSOAL}/ficha/${curationId}`, { credentials: 'include', cache: 'no-store', ...(prazoMs ? { signal: AbortSignal.timeout(prazoMs) } : {}) })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível carregar a pintura.')
  return (await r.json()).itens as Segmentacao[]
}

export async function criarSegmentacaoPessoal(
  curationId: number,
  dados: { nome: string; dente: number | null; cor: string; mascara: string; plano?: 'axial' | 'sagital' | 'coronal'; corte?: number }
): Promise<Segmentacao> {
  const r = await fetchOuNulo(`${API_PESSOAL}/ficha/${curationId}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível criar a estrutura.')
  estruturasMudaram(curationId)
  return r.json()
}

export async function alterarSegmentacaoPessoal(
  id: number,
  dados: Partial<{ nome: string; dente: number; sem_dente: boolean; cor: string; mascara: string; versao_esperada: string; limiar_min: number | null; limiar_max: number | null; sem_limiar: boolean }>
): Promise<Segmentacao> {
  const r = await fetchOuNulo(`${API_PESSOAL}/${id}`, {
    method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados), ...prazoDoNome(dados),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível salvar a pintura.')
  if (dados.nome !== undefined) estruturasMudaram(null)
  return r.json()
}

export async function apagarSegmentacaoPessoal(id: number): Promise<void> {
  const r = await fetchOuNulo(`${API_PESSOAL}/${id}`, { method: 'DELETE', credentials: 'include' })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível apagar a estrutura.')
  estruturasMudaram(null)
}

/** RDX-042: um corte que o lote mudou, e como ele estava (null = nasceu no lote) */
export interface CorteDoLote { id: number; versao: string; anterior: string | null }

export const PRAZO_DO_LOTE_MS = 90_000
async function enviarLote<T>(caminho: string, corpo: object, padrao: string): Promise<T> {
  const r = await fetchOuNulo(`${API_PESSOAL}/ficha/${caminho}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(PRAZO_DO_LOTE_MS), // os quadros ficam sem pintar enquanto isso: nao pode ser para sempre
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, padrao)
  estruturasMudaram(null)
  return r.json()
}
/** RDX-207: de onde a conta do dente rapido partiu */
export interface PontosDoDente { pontos: PontoDoDente[]; raizes: number }
/** Soma a pintura a varios cortes: ou entra tudo, ou nada. Repetir nao muda nada. `trocar`: a que
 *  a estrutura ja tem sai, e fica nas apagadas. */
export const pintarVariosCortes = async (curationId: number, dados: { nome: string; dente: number | null; cor: string; cortes: { plano: 'axial'; corte: number; mascara: string }[]; dente_rapido?: PontosDoDente; trocar?: boolean }) =>
  (await enviarLote<{ itens: CorteDoLote[] }>(`${curationId}/lote`, dados, 'Não foi possível salvar a pintura.')).itens
/** Volta os cortes do lote ao que eram; recusa (409) se algum mudou depois. */
export const desfazerVariosCortes = (curationId: number, itens: CorteDoLote[]) =>
  enviarLote<{ desfeitos: number }>(`${curationId}/lote/desfazer`, { itens }, 'Não foi possível desfazer.')

/** Os dentes rapidos desta pessoa no exame. `itens`: o que tira a pintura de cada um; nulo = ela mudou depois. */
export interface DenteGuardado extends PontosDoDente { nome: string; itens: CorteDoLote[] | null }
export const listarDentesRapidos = async (curationId: number) =>
  (await pedirDaEstrutura<{ itens: DenteGuardado[] }>(true, `${curationId}/dentes-rapidos`, 'GET', 'Não foi possível carregar os pontos do dente.')).itens

/** 20/12/2026 (PR 3): o CURADOR publica a PRÓPRIA pintura pessoal no acervo
 *  oficial (camada de ensino). Copia (mantém a pessoal). Devolve quantas foram. */
export async function publicarSegmentacaoPessoal(curationId: number, nome: string): Promise<{ nome: string; publicadas: number }> {
  const r = await fetchOuNulo(`${API_PESSOAL}/ficha/${curationId}/publicar`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome }),
  })
  if (!r) throw new Error(SEM_CONEXAO)
  if (!r.ok) throw await erroDaResposta(r, 'Não foi possível publicar no acervo.')
  estruturasMudaram(curationId)
  return r.json()
}

/** Resolucao da mascara: a da imagem, limitada a 1024 px no lado maior. */
export function tamanhoDaMascara(largura: number, altura: number): { largura: number; altura: number } {
  const escala = Math.min(1, 1024 / Math.max(largura, altura))
  return {
    largura: Math.max(8, Math.round(largura * escala)),
    altura: Math.max(8, Math.round(altura * escala)),
  }
}
