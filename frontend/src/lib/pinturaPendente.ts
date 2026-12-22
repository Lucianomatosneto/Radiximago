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
 * A fila e UMA por estrutura e vale para a pagina inteira: trocar de corte
 * remonta o pintor, e um envio antigo nao pode passar por cima de um novo.
 *
 * O que fica guardado: o desenho da mascara (sem a imagem do exame) e os
 * numeros do usuario, da ficha e da estrutura.
 */
import type { Segmentacao } from './segmentacoes'

const PREFIXO = 'radix-pintura-pendente'

export type CamadaPintura = 'ficha' | 'pessoal'
export interface DonoPintura {
  usuario: number
  ficha: number
  camada: CamadaPintura
}
export interface PinturaGuardada extends DonoPintura {
  id: number
  mascara: string
  /** a ultima mascara que saiu para o servidor (pode ter chegado sem a resposta voltar) */
  enviada: string | null
  /** `atualizado_em` do servidor quando este traco foi feito */
  base: string | null
}
type Alterar = (id: number, dados: { mascara: string }) => Promise<Segmentacao>

interface NaFila {
  dados: PinturaGuardada
  envio: Promise<Segmentacao> | null
}
const fila = new Map<string, NaFila>()

const chaveDe = (d: DonoPintura & { id: number }) => `${PREFIXO}:${d.usuario}:${d.camada}:${d.ficha}:${d.id}`

function guardar(d: PinturaGuardada) {
  // sem dono conhecido nao guarda: outra pessoa poderia reenviar no lugar dele
  if (!d.usuario) return
  try {
    window.localStorage.setItem(chaveDe(d), JSON.stringify(d))
  } catch {
    // armazenamento cheio ou bloqueado: resta o aviso antes de sair
  }
}

function avisarAntesDeSair(ev: BeforeUnloadEvent) {
  ev.preventDefault()
}
function atualizarAviso() {
  if (fila.size > 0) window.addEventListener('beforeunload', avisarAntesDeSair)
  else window.removeEventListener('beforeunload', avisarAntesDeSair)
}

/** Guarda e envia. A promessa termina quando a versao MAIS NOVA foi confirmada. */
export function salvarPintura(novo: Omit<PinturaGuardada, 'enviada'>, alterar: Alterar): Promise<Segmentacao> {
  const chave = chaveDe(novo)
  let item = fila.get(chave)
  if (item) item.dados.mascara = novo.mascara
  else {
    item = { dados: { ...novo, enviada: null }, envio: null }
    fila.set(chave, item)
    atualizarAviso()
  }
  guardar(item.dados)
  item.envio ??= enviar(chave, item, alterar)
  return item.envio
}

async function enviar(chave: string, item: NaFila, alterar: Alterar): Promise<Segmentacao> {
  try {
    let resposta: Segmentacao
    do {
      item.dados.enviada = item.dados.mascara
      guardar(item.dados)
      resposta = await alterar(item.dados.id, { mascara: item.dados.enviada })
      item.dados.base = resposta.atualizado_em ?? item.dados.base
    } while (fila.get(chave) === item && item.dados.mascara !== item.dados.enviada)
    if (fila.get(chave) === item) descartarPintura(item.dados)
    return resposta
  } finally {
    item.envio = null
  }
}

/** A versao mais nova desta estrutura que ainda esta na fila desta pagina. */
export function pinturaNaFila(d: DonoPintura & { id: number }): string | null {
  return fila.get(chaveDe(d))?.dados.mascara ?? null
}

/** Tira da fila e do navegador (confirmada, descartada ou estrutura apagada). */
export function descartarPintura(d: DonoPintura & { id: number }) {
  fila.delete(chaveDe(d))
  atualizarAviso()
  try {
    window.localStorage.removeItem(chaveDe(d))
  } catch {
    // armazenamento bloqueado: nada foi guardado
  }
}

function guardadas(dono: DonoPintura): PinturaGuardada[] {
  const comeco = `${PREFIXO}:${dono.usuario}:${dono.camada}:${dono.ficha}:`
  const achadas: PinturaGuardada[] = []
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const chave = window.localStorage.key(i)
      if (!chave?.startsWith(comeco)) continue
      const d = JSON.parse(window.localStorage.getItem(chave) ?? 'null') as PinturaGuardada | null
      if (d && typeof d.id === 'number' && typeof d.mascara === 'string') achadas.push({ ...d, ...dono })
    }
  } catch {
    // armazenamento bloqueado ou texto estragado: segue com o que leu
  }
  return achadas
}

/**
 * Ao abrir o exame: o que fazer com cada pintura guardada.
 *  - `recuperar`: o servidor ainda tem a versao de antes do traco: reenviar;
 *  - `conflito`: a estrutura mudou em outro lugar: quem decide e a pessoa;
 *  - ja chegou, ou a estrutura foi apagada: sai do navegador sem perguntar.
 */
export async function conferirPendentes(
  dono: DonoPintura,
  noServidor: Segmentacao[],
  iguais: (a: string, b: string, s: Segmentacao) => Promise<boolean>,
): Promise<{ recuperar: PinturaGuardada[]; conflito: PinturaGuardada[] }> {
  const recuperar: PinturaGuardada[] = []
  const conflito: PinturaGuardada[] = []
  for (const g of guardadas(dono)) {
    if (fila.has(chaveDe(g))) continue // esta pagina ja esta cuidando dela
    const s = noServidor.find((x) => x.id === g.id)
    if (!s || (await iguais(s.mascara, g.mascara, s))) descartarPintura(g)
    else if (s.atualizado_em === g.base || (g.enviada && (await iguais(s.mascara, g.enviada, s)))) recuperar.push({ ...g, base: s.atualizado_em })
    else conflito.push({ ...g, base: s.atualizado_em })
  }
  return { recuperar, conflito }
}

/** So para os testes: como se a pagina tivesse sido fechada. */
export function esquecerPendentesDaMemoria() {
  fila.clear()
  atualizarAviso()
}
