/**
 * PINTURA AINDA NAO CONFIRMADA PELO SERVIDOR (RDX-059, 22/12/2026).
 *
 * O navegador cancela o envio quando a pagina fecha: quem saia antes do "✓"
 * podia perder o traco, sem aviso. Agora cada traco:
 *  1. e guardado neste navegador ANTES de ser enviado;
 *  2. so sai daqui quando o servidor confirma;
 *  3. enquanto estiver pendente, fechar ou trocar de pagina pede confirmacao;
 *  4. ao reabrir o exame, o que faltou e reenviado (ver `conferirPendentes`).
 *
 * Regras que evitam trocar uma perda por outra:
 *  - a fila e UMA por estrutura e vale para a pagina inteira: trocar de corte
 *    remonta o pintor, e um envio antigo nao pode passar por cima de um novo;
 *  - cada aba guarda na SUA chave: uma aba nao apaga o rascunho da outra;
 *  - o REENVIO leva a versao esperada: se algo mudou no servidor, ele recusa
 *    (409) e o exame e conferido de novo, em vez de sobrescrever.
 *
 * O que fica guardado: o desenho da mascara (sem a imagem do exame) e os
 * numeros do usuario, da ficha e da estrutura, por ate 30 dias.
 */
import type { Segmentacao } from './segmentacoes'

const PREFIXO = 'radix-pintura-pendente'
const VALIDADE_MS = 30 * 24 * 60 * 60 * 1000

export type CamadaPintura = 'ficha' | 'pessoal'
export interface DonoPintura {
  usuario: number
  ficha: number
  camada: CamadaPintura
}
export type Estrutura = DonoPintura & { id: number }
interface Rascunho extends Estrutura {
  mascara: string
  /** a ultima mascara que saiu para o servidor (pode ter chegado sem a resposta voltar) */
  enviada: string | null
  /** a mascara que o servidor tinha confirmado antes destes tracos */
  confirmada: string | null
  quando: number
}
/** rascunho encontrado no navegador, com a chave dele e a versao atual no servidor */
export type PinturaGuardada = Rascunho & { chave: string; versao: string | null }
type Alterar = (id: number, dados: { mascara: string; versao_esperada?: string }) => Promise<Segmentacao>

interface NaFila {
  dados: Rascunho
  alterar: Alterar
  envio: Promise<Segmentacao> | null
  /** so no reenvio, ate a primeira confirmacao */
  versaoEsperada?: string
  /** rascunhos de outra vez que este envio substitui ao ser confirmado */
  origens: PinturaGuardada[]
}

const fila = new Map<string, NaFila>()
const confirmadas = new Set<string>()
let salvas = 0
let seguradas = 0
let aba = novaAba()

function novaAba() {
  return Math.random().toString(36).slice(2, 10)
}
const chaveDe = (d: Estrutura) => `${PREFIXO}:${d.usuario}:${d.camada}:${d.ficha}:${d.id}`

// ------------------------------------------------------------------ navegador
function ler(chave: string): Rascunho | null {
  try {
    const d = JSON.parse(window.localStorage.getItem(chave) ?? 'null') as Rascunho | null
    return d && typeof d.id === 'number' && typeof d.mascara === 'string' ? d : null
  } catch {
    return null // bloqueado ou texto estragado
  }
}
function guardar(d: Rascunho) {
  // sem dono conhecido nao guarda: outra pessoa poderia reenviar no lugar dele
  if (!d.usuario) return
  try {
    window.localStorage.setItem(`${chaveDe(d)}:${aba}`, JSON.stringify(d))
  } catch {
    // armazenamento cheio ou bloqueado: resta o aviso antes de sair
  }
}
function remover(chave: string) {
  try {
    window.localStorage.removeItem(chave)
  } catch {
    // bloqueado: nada foi guardado
  }
}
/** a outra aba pode ter guardado algo mais novo nessa chave: so apaga o que foi lido */
function removerOrigem(g: PinturaGuardada) {
  if (ler(g.chave)?.mascara === g.mascara) remover(g.chave)
}
function chavesGuardadas(comeco: string): string[] {
  try {
    return Object.keys(window.localStorage).filter((c) => c.startsWith(comeco))
  } catch {
    return []
  }
}

// ------------------------------------------------------------------ avisos
const ouvintes = new Set<() => void>()
export function ouvirPintura(f: () => void): () => void {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}
const ouvintesMudouNoServidor = new Set<() => void>()
/** o servidor recusou um reenvio porque a pintura mudou: conferir o exame de novo */
export function ouvirMudouNoServidor(f: () => void): () => void {
  ouvintesMudouNoServidor.add(f)
  return () => { ouvintesMudouNoServidor.delete(f) }
}
function avisarAntesDeSair(ev: BeforeUnloadEvent) {
  ev.preventDefault()
}
let falhas: Estrutura[] = []
function mudou() {
  if (fila.size > 0 || seguradas > 0) window.addEventListener('beforeunload', avisarAntesDeSair)
  else window.removeEventListener('beforeunload', avisarAntesDeSair)
  falhas = [...fila.values()].filter((i) => !i.envio).map((i) => i.dados)
  ouvintes.forEach((f) => f())
}
/** pinturas cujo envio falhou e que continuam guardadas */
export const pinturasComFalha = (): Estrutura[] => falhas

/** Pede confirmacao antes de sair ate a funcao devolvida ser chamada (traco em andamento, estrutura sendo criada). */
export function segurarSaida(): () => void {
  let solta = false
  seguradas += 1
  mudou()
  return () => {
    if (solta) return
    solta = true
    seguradas -= 1
    mudou()
  }
}

/** muda a cada confirmacao: uma lista pedida antes disso pode estar velha */
export const contadorDeSalvas = () => salvas

export function estadoDaPintura(d: Estrutura): 'salvando' | 'salvo' | 'erro' | null {
  const item = fila.get(chaveDe(d))
  if (item) return item.envio ? 'salvando' : 'erro'
  return confirmadas.has(chaveDe(d)) ? 'salvo' : null
}

// ------------------------------------------------------------------ envio
/** Guarda e envia. A promessa termina quando a versao MAIS NOVA foi confirmada. */
export function salvarPintura(d: Estrutura, mascara: string, confirmada: string | null, alterar: Alterar): Promise<Segmentacao> {
  const chave = chaveDe(d)
  let item = fila.get(chave)
  if (item) Object.assign(item.dados, { mascara, quando: Date.now() })
  else {
    item = { dados: { ...d, mascara, confirmada, enviada: null, quando: Date.now() }, alterar, envio: null, origens: [] }
    fila.set(chave, item)
  }
  guardar(item.dados)
  return enviar(chave, item)
}

/** Reenvia um rascunho de outra vez. Ele continua na chave dele ate ser confirmado. */
export function reenviarGuardada(g: PinturaGuardada, alterar: Alterar): Promise<Segmentacao> {
  const { chave: _origem, versao, ...dados } = g
  const chave = chaveDe(g)
  const item: NaFila = { dados: { ...dados, enviada: null }, alterar, envio: null, versaoEsperada: versao ?? undefined, origens: [g] }
  fila.set(chave, item)
  return enviar(chave, item)
}

/** Tenta de novo tudo o que falhou. */
export function tentarDeNovo() {
  for (const [chave, item] of fila) if (!item.envio) enviar(chave, item).catch(() => undefined)
}

function enviar(chave: string, item: NaFila): Promise<Segmentacao> {
  item.envio ??= enviarAteAMaisNova(chave, item)
  mudou()
  return item.envio
}

async function enviarAteAMaisNova(chave: string, item: NaFila): Promise<Segmentacao> {
  const { dados } = item
  try {
    for (;;) {
      const mascara = dados.mascara
      dados.enviada = mascara
      // reenvio puro: a chave de origem ja tem o rascunho
      if (!item.origens.some((g) => g.mascara === mascara)) guardar(dados)
      const resposta = await item.alterar(dados.id, { mascara, ...(item.versaoEsperada ? { versao_esperada: item.versaoEsperada } : {}) })
      item.versaoEsperada = undefined
      dados.confirmada = mascara
      salvas += 1
      if (fila.get(chave) !== item) return resposta // apagada ou descartada no meio
      if (dados.mascara !== mascara) continue
      fila.delete(chave)
      confirmadas.add(chave)
      remover(`${chave}:${aba}`)
      item.origens.forEach(removerOrigem)
      return resposta
    }
  } catch (e) {
    const status = (e as { status?: number }).status
    // 409: mudou no servidor; sai da fila (continua no navegador) e quem abriu o exame confere de novo
    if (status === 409 && fila.get(chave) === item) {
      fila.delete(chave)
      ouvintesMudouNoServidor.forEach((f) => f())
    }
    // 404: a estrutura foi apagada; nao ha mais onde gravar
    if (status === 404 && fila.get(chave) === item) descartarPintura(dados)
    throw e
  } finally {
    item.envio = null
    mudou()
  }
}

/** A versao mais nova desta estrutura que ainda esta na fila desta pagina. */
export function pinturaNaFila(d: Estrutura): string | null {
  return fila.get(chaveDe(d))?.dados.mascara ?? null
}

/** A estrutura foi apagada, ou a pessoa desistiu do que falhou. */
export function descartarPintura(d: Estrutura) {
  const chave = chaveDe(d)
  const item = fila.get(chave)
  fila.delete(chave)
  remover(`${chave}:${aba}`)
  item?.origens.forEach(removerOrigem)
  mudou()
}
/** A pessoa respondeu que nao quer o rascunho. */
export const descartarGuardada = removerOrigem

// ------------------------------------------------------------------ ao abrir o exame
/**
 * O que fazer com cada rascunho deste exame:
 *  - `recuperar`: o servidor ainda tem a pintura de antes do traco: reenviar;
 *  - `conflito`: a pintura mudou em outro lugar: quem decide e a pessoa;
 *  - ja chegou, a estrutura foi apagada ou venceu: sai sem perguntar.
 */
export async function conferirPendentes(
  dono: DonoPintura,
  noServidor: Segmentacao[],
  iguais: (a: string, b: string, s: Segmentacao) => Promise<boolean>,
): Promise<{ recuperar: PinturaGuardada[]; conflito: PinturaGuardada[] }> {
  for (const chave of chavesGuardadas(`${PREFIXO}:`)) {
    const d = ler(chave)
    if (!d || !(Date.now() - d.quando < VALIDADE_MS)) remover(chave)
  }
  const recuperar: PinturaGuardada[] = []
  const conflito: PinturaGuardada[] = []
  const achadas = chavesGuardadas(`${PREFIXO}:${dono.usuario}:${dono.camada}:${dono.ficha}:`)
    .flatMap((chave) => { const d = ler(chave); return d ? [{ ...d, chave }] : [] })
    .sort((a, b) => b.quando - a.quando)
  for (const d of achadas) {
    if (fila.has(chaveDe(d))) continue // esta pagina ja esta cuidando dela
    const s = noServidor.find((x) => x.id === d.id)
    const g = { ...d, versao: s?.atualizado_em ?? null }
    const temNoServidor = async (m: string | null) => Boolean(s && m && (await iguais(s.mascara, m, s)))
    if (!s || (await temNoServidor(d.mascara))) removerOrigem(g)
    else if (!recuperar.some((r) => r.id === d.id) && ((await temNoServidor(d.confirmada)) || (await temNoServidor(d.enviada)))) recuperar.push(g)
    else conflito.push(g)
  }
  return { recuperar, conflito }
}

/** So para os testes: como se a pagina tivesse sido fechada e outra aberta. */
export function esquecerPendentesDaMemoria() {
  fila.clear()
  confirmadas.clear()
  seguradas = 0
  aba = novaAba()
  mudou()
}
