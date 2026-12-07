export interface SessaoUsuario {
  id: number
  nome: string
  email: string
  perfil: string
  foto_perfil_url: string | null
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

export function obterSessaoAtual(): Promise<ResultadoSessao> {
  if (ultimaValida && Date.now() - ultimaValida.quando < VALE_MS) return Promise.resolve(ultimaValida.resultado)
  if (!perguntaNoAr) {
    perguntaNoAr = perguntarSessao()
      .then((resultado) => {
        ultimaValida = resultado.estado === 'valida' ? { quando: Date.now(), resultado } : null
        return resultado
      })
      .finally(() => {
        perguntaNoAr = null
      })
  }
  return perguntaNoAr
}

/** Descarta a resposta guardada. Chamar quando a sessao muda sem recarregar a pagina (ao entrar no sistema). */
export function esquecerSessao(): void {
  ultimaValida = null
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
