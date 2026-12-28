/**
 * PINTURA AINDA NAO CONFIRMADA PELO SERVIDOR (RDX-059, 22/12/2026).
 *
 * O navegador cancela o envio quando a pagina fecha: quem saia antes do "✓"
 * podia perder o traco, sem aviso. Agora cada traco:
 *  1. e guardado neste navegador ANTES de ser enviado;
 *  2. so sai daqui quando o servidor confirma;
 *  3. enquanto estiver pendente, fechar ou trocar de pagina pede confirmacao;
 *  4. ao reabrir o exame, o que faltou e reenviado (ver `conferirPendentes`);
 *  5. se a rede ou o servidor falhar, tenta de novo sozinho (RDX-035).
 *
 * Regras que evitam trocar uma perda por outra:
 *  - a fila e UMA por estrutura e vale para a pagina inteira: trocar de corte
 *    remonta o pintor, e um envio antigo nao pode passar por cima de um novo;
 *  - cada aba guarda na SUA chave: uma aba nao apaga o rascunho da outra;
 *  - todo REENVIO (de outra vez, ou depois de uma falha) leva a versao
 *    esperada: se algo mudou no servidor, ele recusa (409) e o exame e
 *    conferido de novo, em vez de sobrescrever;
 *  - so o dono reenvia: `tentarDeNovo` confere quem esta com a sessao aberta.
 *
 * O que fica guardado: o desenho da mascara (sem a imagem do exame) e os
 * numeros do usuario, da ficha e da estrutura, por ate 30 dias. E uma excecao
 * autorizada (docs/SEGURANCA.md, ASVS 14.3.3): campo novo exige nova decisao.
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
  /** quando saiu o pedido que esta a caminho */
  saiuEm?: number
  /** `atualizado_em` conhecido da estrutura */
  versao: string | null
  /** exigir essa versao: em todo reenvio, ate a primeira confirmacao */
  exigirVersao: boolean
  /** a falha foi da rede ou do servidor (5xx): vale tentar de novo sozinho */
  passageira?: boolean
  /** rascunhos de outra vez que este envio substitui ao ser confirmado */
  origens: PinturaGuardada[]
}

const fila = new Map<string, NaFila>()
/** o que o servidor confirmou nesta pagina; `ordem` e o contador de confirmacoes */
const confirmadas = new Map<string, { mascara: string; versao: string | null; ordem: number; em: number }>()
/** estruturas sendo criadas agora: o pintor e remontado a cada corte, e a criacao continua.
 *  O valor e a hora em que o pedido saiu; null = esperando para tentar de novo */
const criacoes = new Map<string, number | null>()
/** o pedido saiu (ou parou, com null). So de quem ainda esta criando */
const marcarCriacao = (onde: string, saiuEm: number | null) => { if (criacoes.has(onde)) criacoes.set(onde, saiuEm) }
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
  if (d.usuario) escrever(`${chaveDe(d)}:${aba}`, d)
}
/** o unico lugar que grava a pintura no navegador */
function escrever(chave: string, d: Rascunho) {
  // campo a campo: quem chama pode trazer mais coisa (ex.: o nome da estrutura)
  const { usuario, ficha, camada, id, mascara, enviada, confirmada, quando } = d
  const texto = JSON.stringify({ usuario, ficha, camada, id, mascara, enviada, confirmada, quando })
  semEspaco.delete(chave)
  try {
    window.localStorage.setItem(chave, texto)
  } catch {
    semEspaco.set(chave, texto) // cheio ou bloqueado: resta o aviso antes de sair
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
/** `porCriar`: a estrutura ainda nao existe no servidor (RDX-040) */
export type PinturaComFalha = Estrutura & { porCriar?: string; motivo?: string }
let falhas: PinturaComFalha[] = []
function mudou() {
  const semLugar = [...porCriar].filter(([, p]) => p.situacao !== 'enviando')
  if (fila.size > 0 || seguradas > 0 || semLugar.length > 0) window.addEventListener('beforeunload', avisarAntesDeSair)
  else window.removeEventListener('beforeunload', avisarAntesDeSair)
  falhas = [
    ...[...fila.values()].filter((i) => !i.envio).map((i) => i.dados),
    ...semLugar.map(([chave, p]) => ({ usuario: p.usuario, ficha: p.lugar.ficha, camada: p.lugar.camada, id: 0, porCriar: chave, motivo: p.motivo })),
  ]
  ouvintes.forEach((f) => f())
}
/** pinturas cujo envio falhou e que continuam guardadas */
export const pinturasComFalha = (): PinturaComFalha[] => falhas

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

export type LugarDaPintura = Pick<DonoPintura, 'ficha' | 'camada'> & { corte?: string }
const lugar = (l: LugarDaPintura) => `${l.camada}:${l.ficha}:${l.corte ?? ''}`
export const criandoEstrutura = (l: LugarDaPintura) => criacoes.has(lugar(l))
type FimDaCriacao = { id: number } | { erro: string }
const ouvintesCriada = new Map<string, Set<(fim: FimDaCriacao) => void>>()
/** terminaram sem ninguem naquele lugar para saber: avisa quem abrir */
const terminadas = new Map<string, FimDaCriacao>()
let criadas = 0
/** avisa quando termina uma criacao neste lugar, mesmo que ja tenha terminado enquanto ele estava fechado */
export function ouvirCriacao(l: LugarDaPintura, f: (fim: FimDaCriacao) => void): () => void {
  const onde = lugar(l)
  const aqui = ouvintesCriada.get(onde) ?? new Set()
  ouvintesCriada.set(onde, aqui.add(f))
  const fim = terminadas.get(onde)
  terminadas.delete(onde)
  if (fim) f(fim)
  return () => {
    aqui.delete(f)
    if (aqui.size === 0 && ouvintesCriada.get(onde) === aqui) ouvintesCriada.delete(onde)
  }
}
export async function criarComAviso(l: LugarDaPintura, criar: () => Promise<Segmentacao>): Promise<Segmentacao> {
  const onde = lugar(l)
  criacoes.set(onde, Date.now())
  terminadas.delete(onde)
  const soltar = segurarSaida()
  let fim: FimDaCriacao | undefined
  try {
    const nova = await criar()
    criadas += 1
    fim = { id: nova.id }
    return nova
  } catch (e) {
    fim = { erro: (e as Error).message }
    throw e
  } finally {
    criacoes.delete(onde)
    soltar()
    const quem = ouvintesCriada.get(onde)
    if (fim && quem) for (const f of [...quem]) f(fim)
    else if (fim) terminadas.set(onde, fim)
  }
}

// ------------------------------------------------------------------ estrutura que nasce com o 1o traco (RDX-040)
interface ComTraco {
  usuario: number
  nome: string
  /** o desenho deste momento: a pessoa pode continuar pintando enquanto a estrutura nasce */
  mascara: () => string
  criar: (mascara: string) => Promise<Segmentacao>
  /** a resposta pode ter se perdido no caminho, e criar de novo deixaria duas */
  procurar: (mascara: string) => Promise<Segmentacao | undefined>
}
interface PorCriar {
  lugar: LugarDaPintura
  usuario: number
  nome: string
  situacao: 'enviando' | 'insistindo' | 'recusada'
  /** recusada: por que, e o desenho que nao entrou */
  motivo?: string
  mascara?: string
  tentar: () => Promise<Segmentacao>
  acordar?: () => void
  desistiu?: boolean
}
/** O desenho fica so na memoria da pagina ate a estrutura existir: sair antes pede confirmacao. */
const porCriar = new Map<string, PorCriar>()
const chaveDoNascimento = (l: LugarDaPintura, nome: string) => `${lugar(l)}|${nome.trim().toLowerCase()}`
/** o pior estado das estruturas por criar nesta ficha */
export function criacaoFalhando(d: Pick<DonoPintura, 'ficha' | 'camada'>): 'recusada' | 'insistindo' | null {
  const daqui = [...porCriar.values()].filter((p) => p.lugar.ficha === d.ficha && p.lugar.camada === d.camada).map((p) => p.situacao)
  return daqui.includes('recusada') ? 'recusada' : daqui.includes('insistindo') ? 'insistindo' : null
}
/** o desenho que o servidor recusou neste lugar, para voltar a tela */
export const desenhoRecusado = (l: LugarDaPintura, nome: string) => porCriar.get(chaveDoNascimento(l, nome))?.mascara ?? null

/** a pessoa desfez ou apagou o que tinha sido recusado: nao ha mais o que salvar */
export function esquecerRecusado(l: LugarDaPintura, nome: string) {
  const chave = chaveDoNascimento(l, nome)
  if (porCriar.get(chave)?.situacao === 'recusada' && porCriar.delete(chave)) mudou()
}

/**
 * Cria a estrutura ja com a pintura. Falha de rede, do servidor ou sessao vencida:
 * insiste ate conseguir, mesmo que a pessoa troque de corte, e so com a mesma
 * pessoa. Recusa: o desenho fica guardado, com aviso em qualquer tela, ate ela
 * tentar de novo ou desistir.
 */
export function criarComTraco(l: LugarDaPintura, t: ComTraco): Promise<Segmentacao> {
  const chave = chaveDoNascimento(l, t.nome)
  const este: PorCriar = {
    lugar: l, usuario: t.usuario, nome: t.nome, situacao: 'enviando',
    // de novo, sempre com o desenho guardado: o quadro ja pode estar com outra estrutura
    tentar: () => { const guardado = este.mascara ?? mascara; return criarComTraco(l, { ...t, mascara: () => guardado }) },
  }
  const mascara = t.mascara()
  porCriar.set(chave, este)
  return criarComAviso(l, async () => {
    try {
      for (let esperar = PRIMEIRA_ESPERA_MS, falhou = false; ; esperar = Math.min(esperar * 2, MAIOR_ESPERA_MS)) {
        try {
          if (falhou) {
            const s = await obterSessaoAtual()
            if (s.estado !== 'valida') throw Object.assign(new Error('sessao'), { status: 503 })
            // o aviso so aparece para a dona do desenho, se ela voltar a entrar nesta pagina
            if (s.sessao.id !== t.usuario) throw Object.assign(new Error('outra pessoa'), { status: 403, outraPessoa: true })
          }
          if (este.desistiu) throw Object.assign(new Error('desistiu'), { status: 400 })
          const nova = (falhou ? await t.procurar(mascara) : undefined) ?? (await t.criar(mascara))
          if (porCriar.get(chave) === este) porCriar.delete(chave)
          anotarPorFora(l, true)
          return nova
        } catch (e) {
          const status = (e as { status?: number }).status
          if (status !== undefined && status < 500 && status !== 401) throw e
          falhou = true
          este.situacao = 'insistindo'
          marcarCriacao(lugar(l), null) // nada a caminho: os cortes nao precisam ceder a vez
          mudou()
          await new Promise<void>((ok) => {
            const seguir = () => { clearTimeout(hora); window.removeEventListener('online', seguir); ok() }
            const hora = setTimeout(seguir, esperar)
            este.acordar = seguir
            window.addEventListener('online', seguir)
          })
          marcarCriacao(lugar(l), Date.now())
          mudou()
        }
      }
    } catch (e) {
      if (este.desistiu) { if (porCriar.get(chave) === este) porCriar.delete(chave) }
      else Object.assign(este, { situacao: 'recusada', motivo: (e as { outraPessoa?: boolean }).outraPessoa ? undefined : (e as Error).message, mascara: t.mascara() })
      throw e
    }
  })
}

/** muda a cada confirmacao: uma lista pedida antes disso pode estar velha */
export const contadorDeSalvas = () => salvas
/** o mesmo, para estrutura criada */
export const contadorDeCriadas = () => criadas

export function estadoDaPintura(d: Estrutura): 'salvando' | 'salvo' | 'erro' | null {
  const item = fila.get(chaveDe(d))
  if (item) return item.envio ? 'salvando' : 'erro'
  return confirmadas.has(chaveDe(d)) ? 'salvo' : null
}

/** alguma falha desta lista esta sendo tentada de novo sozinha */
export const vaiTentarSozinho = (ds: Estrutura[]) => ds.some((d) => fila.get(chaveDe(d))?.passageira)
/** RDX-065: quantos pintores ha na tela */
let pintores = 0
/** avisa que ha um pintor na tela, ate a funcao devolvida ser chamada */
export function pintorAberto(): () => void {
  let fechado = false
  pintores += 1
  mudou()
  return () => {
    if (fechado) return
    fechado = true
    pintores -= 1
    mudou()
  }
}
/** Um salvamento leva poucos segundos. Sem resposta depois disto, os cortes param de esperar por ele (RDX-130) */
export const PRAZO_DA_VEZ_MS = 15_000
/** quanto falta para os cortes pararem de esperar pelo ultimo pedido que saiu */
export function restoDaVezMs(): number {
  const saidas = [...criacoes.values(), ...[...fila.values()].map((i) => (i.envio && i.saiuEm) || null)]
  return Math.max(0, ...saidas.map((em) => (em === null ? 0 : em + PRAZO_DA_VEZ_MS - Date.now())))
}
/** RDX-065: quem baixa imagens cede a internet conforme isto (`motor.ts`) */
export function usoDaPintura(): 'salvando' | 'aberta' | null {
  if (restoDaVezMs() > 0) return 'salvando'
  return pintores > 0 ? 'aberta' : null
}
/** a hora do ultimo salvamento confirmado entre estas estruturas, nesta pagina */
export function ultimoSalvamento(ds: Estrutura[]): Date | null {
  const horas = ds.flatMap((d) => confirmadas.get(chaveDe(d))?.em ?? [])
  return horas.length > 0 ? new Date(Math.max(...horas)) : null
}

/** a ultima confirmacao desta estrutura, venha de onde vier (ex.: "Tentar de novo" do aviso geral) */
export const ultimaConfirmada = (d: Estrutura) => confirmadas.get(chaveDe(d)) ?? null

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

const PRIMEIRA_ESPERA_MS = 5000
const MAIOR_ESPERA_MS = 60_000
let espera = PRIMEIRA_ESPERA_MS
let marcada: ReturnType<typeof setTimeout> | null = null
const paradaPorFalhaPassageira = () => [...fila.values()].some((i) => i.passageira && !i.envio)
/** 5 s, 10 s, 20 s... ate 1 min entre uma tentativa e outra; volta a 5 s quando salvar */
function marcarNovaTentativa() {
  if (marcada !== null || !paradaPorFalhaPassageira()) return
  marcada = setTimeout(() => void tentarDeNovo().finally(marcarNovaTentativa), espera)
  espera = Math.min(espera * 2, MAIOR_ESPERA_MS)
}
/** a internet voltou: nao espera a hora marcada */
const aoVoltarARede = () => { if (paradaPorFalhaPassageira()) void tentarDeNovo().finally(marcarNovaTentativa) }

/** Tenta de novo o que falhou, se for da pessoa que esta com a sessao aberta.
 *  `aPedido`: a pessoa clicou; so entao vale repetir o que o servidor recusou ao criar. */
export async function tentarDeNovo(aPedido = false) {
  if (marcada !== null) clearTimeout(marcada)
  marcada = null
  const s = await obterSessaoAtual()
  if (s.estado !== 'valida') return
  for (const [chave, item] of [...fila]) {
    if (!item.envio && item.dados.usuario === s.sessao.id) enviar(chave, item).catch(() => undefined)
  }
  if (!aPedido) return
  for (const p of [...porCriar.values()]) {
    if (p.usuario !== s.sessao.id) continue
    if (p.situacao === 'insistindo') p.acordar?.()
    else if (p.situacao === 'recusada') await p.tentar().catch(() => undefined)
  }
}

function enviar(chave: string, item: NaFila): Promise<Segmentacao> {
  window.addEventListener('online', aoVoltarARede) // repetir nao duplica
  item.passageira = false
  item.envio ??= enviarAteAMaisNova(chave, item)
  mudou()
  return item.envio
}

async function enviarAteAMaisNova(chave: string, item: NaFila): Promise<Segmentacao> {
  const { dados } = item
  let enviadaAntes: string | null = null
  try {
    for (;;) {
      const mascara = dados.mascara
      enviadaAntes = dados.enviada
      dados.enviada = mascara
      item.saiuEm = Date.now()
      // reenvio puro: a chave de origem ja tem o rascunho
      if (!item.origens.some((g) => g.mascara === mascara)) guardar(dados)
      let resposta: Segmentacao
      try {
        resposta = await item.alterar(dados.id, { mascara, ...(item.exigirVersao && item.versao ? { versao_esperada: item.versao } : {}) })
      } catch (e) {
        // recusou um desenho que ja nao vale: enquanto ele ia, a linha escudo o cortou, ou a pessoa
        // o refez. O de agora ainda nao foi mandado (RDX-167)
        if ((e as { status?: number }).status !== 422 || fila.get(chave) !== item || dados.mascara === mascara) throw e
        dados.enviada = enviadaAntes
        item.exigirVersao = true // e um reenvio: nao pode passar por cima do que mudou no servidor
        continue
      }
      item.exigirVersao = false
      item.versao = resposta.atualizado_em ?? item.versao
      dados.confirmada = mascara
      salvas += 1
      confirmadas.set(chave, { mascara, versao: item.versao, ordem: salvas, em: Date.now() })
      espera = PRIMEIRA_ESPERA_MS
      if (fila.get(chave) !== item) return resposta // apagada ou descartada no meio
      if (dados.mascara !== mascara) {
        item.saiuEm = Date.now()
        mudou() // o traco que esperava atras deste tambem passa na frente dos cortes
        continue
      }
      fila.delete(chave)
      remover(`${chave}:${aba}`)
      item.origens.forEach(removerOrigem)
      return resposta
    }
  } catch (e) {
    const status = (e as { status?: number }).status
    item.exigirVersao = true // a proxima tentativa ja e um reenvio
    item.passageira = status === undefined || status >= 500
    // 409: mudou no servidor; sai da fila (continua no navegador) e quem abriu o exame confere de novo
    if (status === 409 && fila.get(chave) === item) {
      // esta nao entrou; a de antes pode ter entrado sem a resposta voltar
      dados.enviada = enviadaAntes
      if (item.origens.length === 0 || dados.mascara !== item.origens[0].mascara) guardar(dados)
      fila.delete(chave)
      ouvintesMudouNoServidor.forEach((f) => f())
    }
    // 404: a estrutura foi apagada; nao ha mais onde gravar
    if (status === 404 && fila.get(chave) === item) descartarPintura(dados)
    throw e
  } finally {
    item.envio = null
    mudou()
    marcarNovaTentativa()
  }
}

/** A versao mais nova desta estrutura que ainda esta na fila desta pagina. */
export function pinturaNaFila(d: Estrutura): string | null {
  return fila.get(chaveDe(d))?.dados.mascara ?? null
}

/** RDX-157: a linha escudo segura parte do que ainda nao foi salvo: o servidor recusaria sempre.
 *  Troca o desenho que espera na fila; o envio seguinte ja leva este. */
export function trocarNaFila(d: Estrutura, mascara: string) {
  const item = fila.get(chaveDe(d))
  if (!item) return
  item.dados.mascara = mascara
  guardar(item.dados)
}
/** o mesmo, para o rascunho de outra vez */
export function trocarGuardada(g: PinturaGuardada, mascara: string): PinturaGuardada {
  const guardado = ler(g.chave)
  if (guardado?.mascara === g.mascara) escrever(g.chave, { ...guardado, mascara })
  return { ...g, mascara }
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
export function desistirDaPintura(d: PinturaComFalha) {
  const p = d.porCriar ? porCriar.get(d.porCriar) : undefined
  if (p) {
    p.desistiu = true
    porCriar.delete(d.porCriar!)
    p.acordar?.()
    mudou()
  } else descartarPintura(d)
  ouvintesMudouNoServidor.forEach((f) => f())
}
/** Os quadros da Estacao dividem as perguntas: a resposta dada num vale para os outros (RDX-040). */
export const conferirExameDeNovo = () => ouvintesMudouNoServidor.forEach((f) => f())
/** RDX-042: ha traco desta ficha que o servidor ainda nao confirmou, ou trabalho pela metade
 *  nesta pagina (botao apertado, propagar, sementes)? Gravar varios cortes agora o perderia:
 *  o envio dele levaria o corte de antes. */
export const temPinturaACaminho = (d: Pick<DonoPintura, 'ficha' | 'camada'>) =>
  seguradas > 0 || [...[...fila.values()].map((i) => i.dados), ...[...porCriar.values()].map((p) => p.lugar)].some((l) => l.ficha === d.ficha && l.camada === d.camada)
type Ficha = Pick<DonoPintura, 'ficha' | 'camada'>
const chaveDaFicha = (d: Ficha) => `${d.ficha}|${d.camada}`
/** O que cada ficha gravou por ultimo fora da fila dos tracos, nesta pagina: varios cortes de uma
 *  vez, ou o 1o traco de um corte, que ja nasce gravado. E a hora do selo "Salvo as" (RDX-137) */
const gravadasPorFora = new Map<string, { em: number; certo: boolean }>()
/** Os lotes que nao entraram e continuam na tela, a espera de "Tentar de novo" ou de a pessoa
 *  desistir. Um por ferramenta: desistir de uma nao esconde a falha da outra (RDX-146) */
export type FerramentaDeLote = 'semente' | 'dente'
const lotesParados = new Map<string, number>()
const chaveDoLote = (d: Ficha, quem: FerramentaDeLote) => `${chaveDaFicha(d)}|${quem}`
const anotarPorFora = (d: Ficha, certo: boolean) => void gravadasPorFora.set(chaveDaFicha(d), { em: Date.now(), certo })
/** sem `quem`, ninguem mais segura o lote: a falha vale ate a proxima gravacao */
function anotarFalha(d: Ficha, quem?: FerramentaDeLote) {
  if (quem) lotesParados.set(chaveDoLote(d, quem), Date.now())
  else anotarPorFora(d, false)
}
/** gravou fora da fila, com os quadros ja atualizados (Propagar) */
export function avisarGravadaPorFora(d: Ficha) {
  anotarPorFora(d, true)
  mudou()
}
/** a pessoa largou o lote que nao entrou: nao ha mais o que salvar */
export function esquecerLoteParado(d: Ficha, quem: FerramentaDeLote) {
  if (lotesParados.delete(chaveDoLote(d, quem))) mudou()
}
/** `parado`: vale ate ser resolvido, mesmo que outra coisa tenha sido salva depois */
export function gravadaPorFora(d: Ficha): { em: number; certo: boolean; parado?: boolean } | null {
  const parados = (['semente', 'dente'] as const).flatMap((quem) => lotesParados.get(chaveDoLote(d, quem)) ?? [])
  return parados.length > 0 ? { em: Math.max(...parados), certo: false, parado: true } : gravadasPorFora.get(chaveDaFicha(d)) ?? null
}
/** varios cortes nao entraram, e nada chegou a ser enviado */
export function avisarLoteNaoEnviado(d: Ficha, quem?: FerramentaDeLote) {
  anotarFalha(d, quem)
  mudou()
}
/** RDX-042: varios cortes mudaram no servidor de uma vez: os quadros releem o exame.
 *  `certo` = false: falhou, ou a resposta se perdeu (e pode ter entrado); null: nada mudou.
 *  `quem`: a ferramenta que gravou, se ela continua com o lote na tela */
export function avisarLoteGravado(d: Ficha, certo: boolean | null, quem?: FerramentaDeLote) {
  if (certo === false) anotarFalha(d, quem)
  else if (certo) anotarPorFora(d, true)
  if (certo && quem) lotesParados.delete(chaveDoLote(d, quem))
  criadas += 1
  mudou()
  conferirExameDeNovo()
}
/** A pessoa respondeu que nao quer o rascunho. */
export const descartarGuardada = removerOrigem

// ------------------------------------------------------------------ ao abrir o exame
/** Tira o que passou de 30 dias, de qualquer pessoa. Roda ao abrir qualquer tela do Radix. */
export function limparVencidas() {
  for (const chave of chavesGuardadas(`${PREFIXO}:`)) {
    const d = ler(chave)
    if (!d || !(Date.now() - d.quando < VALIDADE_MS)) remover(chave)
  }
}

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
  limparVencidas()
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
  criacoes.clear()
  porCriar.clear()
  terminadas.clear()
  semEspaco.clear()
  gravadasPorFora.clear()
  lotesParados.clear()
  seguradas = 0
  if (marcada !== null) clearTimeout(marcada)
  marcada = null
  espera = PRIMEIRA_ESPERA_MS
  aba = novaAba()
  mudou()
}
