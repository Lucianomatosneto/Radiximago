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
 *  - todo REENVIO (de outra vez, ou depois de uma falha) leva a versao
 *    esperada: se algo mudou no servidor, ele recusa (409) e o exame e
 *    conferido de novo, em vez de sobrescrever;
 *  - so o dono reenvia: com a sessao recusada (401) a pintura sai da memoria e
 *    espera, no navegador, o dono abrir o exame de novo.
 *
 * O que fica guardado: o desenho da mascara (sem a imagem do exame) e os
 * numeros do usuario, da ficha e da estrutura, por ate 30 dias.
 */
import { obterSessaoAtual } from './sessao'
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
  /** `atualizado_em` conhecido da estrutura */
  versao: string | null
  /** exigir essa versao: em todo reenvio, ate a primeira confirmacao */
  exigirVersao: boolean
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
/** o que nao coube no armazenamento do navegador: vale enquanto a pagina estiver aberta */
const semEspaco = new Map<string, string>()
function ler(chave: string): Rascunho | null {
  try {
    const d = JSON.parse(semEspaco.get(chave) ?? window.localStorage.getItem(chave) ?? 'null') as Rascunho | null
    return d && typeof d.id === 'number' && typeof d.mascara === 'string' ? d : null
  } catch {
    return null // bloqueado ou texto estragado
  }
}
function guardar(d: Rascunho) {
  // sem dono conhecido nao guarda: outra pessoa poderia reenviar no lugar dele
  if (!d.usuario) return
  const chave = `${chaveDe(d)}:${aba}`
  semEspaco.delete(chave)
  try {
    window.localStorage.setItem(chave, JSON.stringify(d))
  } catch {
    semEspaco.set(chave, JSON.stringify(d)) // cheio ou bloqueado: resta o aviso antes de sair
  }
}
function remover(chave: string) {
  semEspaco.delete(chave)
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
  const chaves = new Set(semEspaco.keys())
  try {
    Object.keys(window.localStorage).forEach((c) => chaves.add(c))
  } catch {
    // bloqueado: so o que esta na memoria
  }
  return [...chaves].filter((c) => c.startsWith(comeco))
}

// ------------------------------------------------------------------ avisos
const ouvintes = new Set<() => void>()
export function ouvirPintura(f: () => void): () => void {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}
const ouvintesMudouNoServidor = new Set<() => void>()
/** o que esta na tela nao vale mais (o servidor recusou, ou a pessoa desistiu): conferir o exame de novo */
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
export function salvarPintura(d: Estrutura, mascara: string, antes: { confirmada: string | null; versao: string | null }, alterar: Alterar): Promise<Segmentacao> {
  const chave = chaveDe(d)
  let item = fila.get(chave)
  if (item) Object.assign(item.dados, { mascara, quando: Date.now() })
  else {
    item = { dados: { ...d, mascara, confirmada: antes.confirmada, enviada: null, quando: Date.now() }, alterar, envio: null, versao: antes.versao, exigirVersao: false, origens: [] }
    fila.set(chave, item)
  }
  guardar(item.dados)
  return enviar(chave, item)
}

/**
 * Guarda sem enviar: a tela esta sendo trocada pela versao do servidor, e este
 * traco comecou antes. `conferirPendentes` decide o que fazer com ele.
 */
export function guardarPintura(d: Estrutura, mascara: string, confirmada: string | null) {
  guardar({ ...d, mascara, confirmada, enviada: null, quando: Date.now() })
}

/** Reenvia um rascunho de outra vez. Ele continua na chave dele ate ser confirmado. */
export function reenviarGuardada(g: PinturaGuardada, alterar: Alterar): Promise<Segmentacao> {
  const { chave: _origem, versao, ...dados } = g
  const chave = chaveDe(g)
  const item: NaFila = { dados: { ...dados, enviada: null }, alterar, envio: null, versao, exigirVersao: true, origens: [g] }
  fila.set(chave, item)
  return enviar(chave, item)
}

/** Tenta de novo o que falhou, se for da pessoa que esta com a sessao aberta. */
export async function tentarDeNovo() {
  const s = await obterSessaoAtual()
  if (s.estado !== 'valida') return
  for (const [chave, item] of [...fila]) {
    if (!item.envio && item.dados.usuario === s.sessao.id) enviar(chave, item).catch(() => undefined)
  }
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
      const resposta = await item.alterar(dados.id, { mascara, ...(item.exigirVersao && item.versao ? { versao_esperada: item.versao } : {}) })
      item.exigirVersao = false
      item.versao = resposta.atualizado_em ?? item.versao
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
    item.exigirVersao = true // a proxima tentativa ja e um reenvio
    // 409: mudou no servidor; sai da fila (continua no navegador) e quem abriu o exame confere de novo
    // 401: sessao recusada; idem, e outra pessoa que entrar nao herda a pintura
    if ((status === 409 || status === 401) && fila.get(chave) === item) {
      if (item.origens.length === 0 || dados.mascara !== item.origens[0].mascara) guardar(dados)
      fila.delete(chave)
      if (status === 409) ouvintesMudouNoServidor.forEach((f) => f())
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
/** A pessoa desistiu, no aviso geral: a tela aberta volta ao que esta no servidor. */
export function desistirDaPintura(d: Estrutura) {
  descartarPintura(d)
  ouvintesMudouNoServidor.forEach((f) => f())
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
  pedidaEm: number,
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
    // fora de uma lista pedida ANTES do traco: a estrutura pode ser nova (outra aba)
    if (!s && d.quando >= pedidaEm) continue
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
  semEspaco.clear()
  seguradas = 0
  aba = novaAba()
  mudou()
}
