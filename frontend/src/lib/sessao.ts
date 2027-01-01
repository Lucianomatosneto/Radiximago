import { esquecerPesquisa } from './ultimaPesquisa'

export interface SessaoUsuario {
  id: number
  nome: string
  email: string
  perfil: string
  /** Plano de assinatura (21/12/2026): 'free' | 'pago' | 'workstation'.
   * Servidor antigo (sem o campo) é tratado como 'pago', para não barrar. */
  plano?: string
  foto_perfil_url: string | null
  /** falta aceitar a versao atual dos Termos de Uso (GET /auth/me) */
  termos_uso_pendentes?: boolean
  /** falta aceitar o termo de ciencia desta sessao (GET /auth/me) */
  termo_ciencia_pendente?: boolean
}

// GATING POR PLANO (21/12/2026 — DECISAO_planos_3_niveis_workstation).
// Espelha a regra do backend (app/modules/planos.py): hierarquia
// free < pago < workstation, e a EQUIPE INTERNA (administrador/curador/
// suporte) passa por qualquer cadeado. Isto é só para ESCONDER controles;
// a segurança de verdade é o 403 do servidor, que o navegador não contorna.
export type NivelPlano = 'free' | 'pago' | 'workstation'
const _NIVEL_PLANO: Record<string, number> = { free: 0, pago: 1, workstation: 2 }
const _PERFIS_EQUIPE = new Set(['administrador', 'curador', 'suporte'])

/** O usuário da sessão tem um plano >= `minimo`? Equipe interna sempre sim.
 * Sessão ausente -> false. Plano desconhecido/nulo cai em 'pago' (default). */
export function planoPeloMenos(sessao: SessaoUsuario | null | undefined, minimo: NivelPlano): boolean {
  if (!sessao) return false
  if (_PERFIS_EQUIPE.has(sessao.perfil)) return true
  const nivel = _NIVEL_PLANO[sessao.plano ?? 'pago'] ?? _NIVEL_PLANO.pago
  return nivel >= _NIVEL_PLANO[minimo]
}

// Migracao de localStorage pra cookie httpOnly (2026-08): o token do JWT
// agora vive num cookie que o JS nao consegue ler (httpOnly - mitiga
// roubo via XSS, o que localStorage nunca protegia). Por isso nao da mais
// pra saber "quem esta logado" so lendo uma chave local - cada tela
// pergunta pro backend via GET /auth/me, que le o cookie enviado
// automaticamente pelo navegador (credentials: 'include').
//
// TRES RESULTADOS (Fase 3e, 16/11/2026), no padrao dos grandes sistemas:
// so o SERVIDOR desloga. Antes, "sem conexao" e "sessao invalida" davam a
// mesma resposta e o Wi-Fi oscilando mandava a pessoa para o login.
// - "valida": o servidor respondeu 200 com quem esta logado;
// - "invalida": o servidor RECUSOU (401, ou outra recusa 4xx, como era
//   antes) - a tela vai ao login;
// - "sem_conexao": o pedido nem chegou, ou o servidor falhou (5xx) ou
//   respondeu algo ilegivel - nao e motivo para deslogar: a tela avisa e
//   deixa tentar de novo. Nada restrito aparece enquanto isso.
export type ResultadoSessao =
  | { estado: 'valida'; sessao: SessaoUsuario }
  | { estado: 'invalida' }
  | { estado: 'sem_conexao' }

// BUG-45 (relatorio de 06/12/2026): a barra do topo, o menu e a propria tela
// perguntavam "quem esta logado?" ao mesmo tempo - 3 pedidos iguais a cada
// pagina. Enquanto uma pergunta esta NO AR, as outras esperam a mesma
// resposta.
//
// D-8 (reconferencia de 06/12, feita em 07/12/2026): na producao sobravam 2
// pedidos por tela. O segundo saia cerca de meio segundo depois, de uma peca
// que so e montada quando a resposta do primeiro ja chegou. Por isso a
// resposta VALIDA vale por um instante (VALE_MS): quem pergunta logo em
// seguida reaproveita. Limites, de proposito:
// - so a resposta valida: "sessao recusada" e "sem conexao" nunca sao
//   guardadas, a proxima pergunta vai sempre ao servidor;
// - so por 2 segundos e so na memoria desta pagina (nada no navegador);
// - quem sai do sistema recarrega a pagina inteira, o que apaga tudo; quem
//   entra chama esquecerSessao().
// O servidor continua sendo quem decide: cada pedido de dados e conferido la.
const VALE_MS = 2000
let perguntaNoAr: Promise<ResultadoSessao> | null = null
let ultimaValida: { quando: number; resultado: ResultadoSessao } | null = null
// muda a cada esquecerSessao(): uma pergunta feita ANTES da mudanca (entrar no
// sistema, aceitar um termo) nao serve para quem pergunta DEPOIS dela
let mudancas = 0
// a ultima pessoa que o servidor confirmou nesta pagina, sem prazo: serve para saber de quem e o que
// ainda nao foi gravado (RDX-092), nunca para liberar nada
let pessoaConfirmada: number | null = null
/** id da ultima pessoa confirmada nesta pagina; null logo depois de entrar ou sem resposta nenhuma */
export const ultimaPessoaConfirmada = () => pessoaConfirmada
// as respostas podem chegar fora de ordem: vale a do pedido que SAIU por ultimo
let pedidosFeitos = 0
let anotadoAte = 0
/**
 * Outra resposta do servidor tambem diz de quem e a sessao (a lista de medidas, RDX-192). Chamar
 * antes do pedido; a funcao devolvida anota a pessoa quando a resposta chega. Nao anota se um
 * pedido mais novo ja respondeu, ou se a sessao mudou nesta pagina enquanto ela vinha.
 */
export function anotarPessoaDaResposta(): (id: number) => boolean {
  pedidosFeitos += 1
  const este = pedidosFeitos
  return (id) => {
    if (este <= anotadoAte) return false
    anotadoAte = este
    if (ultimaValida?.resultado.estado === 'valida' && ultimaValida.resultado.sessao.id !== id) ultimaValida = null
    pessoaConfirmada = id
    return true
  }
}

export function obterSessaoAtual(): Promise<ResultadoSessao> {
  if (ultimaValida && Date.now() - ultimaValida.quando < VALE_MS) return Promise.resolve(ultimaValida.resultado)
  if (!perguntaNoAr) {
    const daVez = mudancas
    const anotar = anotarPessoaDaResposta()
    const pergunta: Promise<ResultadoSessao> = perguntarSessao()
      .then((resultado) => {
        if (daVez === mudancas) {
          // respondeu depois de um pedido mais novo: serve a quem perguntou, e nao fica guardada
          const vale = resultado.estado === 'valida' && anotar(resultado.sessao.id)
          ultimaValida = vale ? { quando: Date.now(), resultado } : null
        }
        return resultado
      })
      .finally(() => {
        if (perguntaNoAr === pergunta) perguntaNoAr = null
      })
    perguntaNoAr = pergunta
  }
  return perguntaNoAr
}

/**
 * Descarta a resposta guardada e a pergunta que estiver no ar. Chamar quando a
 * sessao muda sem recarregar a pagina (ao entrar no sistema, ao aceitar um termo).
 */
export function esquecerSessao(): void {
  esquecerPesquisa()
  ultimaValida = null
  perguntaNoAr = null
  pessoaConfirmada = null
  anotadoAte = pedidosFeitos
  mudancas += 1
}

async function perguntarSessao(): Promise<ResultadoSessao> {
  let resposta: Response
  try {
    resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/me`, {
      credentials: 'include',
    })
  } catch {
    return { estado: 'sem_conexao' }
  }
  if (resposta.status >= 500) return { estado: 'sem_conexao' }
  if (!resposta.ok) return { estado: 'invalida' }
  try {
    const dados = await resposta.json()
    // so e sessao se tiver o formato esperado; resposta estranha (ex.: um
    // proxy no caminho) nao abre nada restrito e nao desloga
    if (dados && typeof dados === 'object' && typeof dados.perfil === 'string' && typeof dados.id === 'number') {
      return { estado: 'valida', sessao: dados as SessaoUsuario }
    }
    return { estado: 'sem_conexao' }
  } catch {
    return { estado: 'sem_conexao' }
  }
}

// AS TELAS SO PEDEM DADOS DEPOIS DO ACEITE DOS TERMOS (decisao D11 do
// responsavel, 07/12/2026; reconferencia de 06/12, achado N-5).
//
// Logo depois do login, antes de a pessoa aceitar o termo de ciencia ou os
// Termos de Uso, as telas ja pediam os seus dados. O servidor recusava (403
// "termo pendente"), como deve, e cada recusa virava uma linha "Acesso
// negado" na Auditoria: ruido a cada login, que esconde as recusas de verdade.
//
// O /auth/me ja informa o que falta. Enquanto faltar um aceite, quem usa a
// sessao nas telas (lib/useVerificarSessao.ts) nao a recebe e, por isso, nao
// pede dado nenhum. Quando o ultimo aceite acontece sem recarregar a pagina,
// a janela dos termos chama avisarTermosAceitos() e todos conferem de novo.
// A PROTECAO continua sendo do servidor, que recusa tudo sem o aceite; isto
// so evita o pedido que ja se sabe que sera recusado.

/** A pessoa esta logada, mas ainda falta aceitar um termo? (servidor antigo, sem os campos: nao falta) */
export function faltaAceitarTermo(sessao: SessaoUsuario): boolean {
  return sessao.termos_uso_pendentes === true || sessao.termo_ciencia_pendente === true
}

/** Aviso, dentro da pagina, de que o ultimo termo pendente acabou de ser aceito. */
export const EVENTO_TERMOS_ACEITOS = 'radix-termos-aceitos'

/** Chamada pela janela dos termos: descarta a resposta guardada (ela dizia "falta aceitar") e avisa as telas. */
export function avisarTermosAceitos(): void {
  esquecerSessao()
  window.dispatchEvent(new Event(EVENTO_TERMOS_ACEITOS))
}

// Codigos que o servidor manda (403) enquanto a pessoa LOGADA ainda nao
// aceitou o termo de ciencia desta sessao ou a versao atual dos Termos de
// Uso (backend: termo_ciencia.py e termos_uso.py, CODIGO_PENDENTE).
export const CODIGOS_TERMO_PENDENTE = ['termo_ciencia_pendente', 'termos_uso_pendentes']

/** A recusa (403) e so "falta aceitar o termo"? Nesse caso a pessoa continua
 * logada: a janela do termo aparece e a tela nao deve mandar para o login. */
export async function termoPendente(resposta: Response): Promise<boolean> {
  if (resposta.status !== 403) return false
  try {
    const dados = await resposta.clone().json()
    return CODIGOS_TERMO_PENDENTE.includes(dados?.detail)
  } catch {
    return false
  }
}
