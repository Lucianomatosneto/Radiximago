// FILA DAS MINIATURAS (RDX-380, 02/01/2027). Uma pagina pode ter dezenas delas, e cada uma da trabalho ao servidor. Pedidas
// todas de uma vez, a imagem que a pessoa abria esperava atras delas: uns 35 s no teste do Luciano. Aqui vao poucas por vez,
// e nenhuma nova enquanto uma imagem esta abrindo. As que ja foram pedidas terminam.

/** pedidos ao mesmo tempo: o bastante para encher a tela depressa, e sobra servidor para o resto */
export const MINIATURAS_POR_VEZ = 4
/** quatro pedidos sem resposta nao podem parar a fila inteira */
export const VAGA_PRESA_MS = 15_000
/** nem a imagem que nao acaba de abrir: depois disto, as miniaturas seguem */
export const ESPERA_MAXIMA_MS = 30_000

const esperando: (() => void)[] = []
let baixando = 0
let abrindo = 0

function andar() {
  while (!abrindo && baixando < MINIATURAS_POR_VEZ && esperando.length) {
    baixando += 1
    esperando.shift()!()
  }
}

/** a que a pessoa pediu, ou a inteira: na hora, sem fila */
export async function baixarJa(endereco: string, sinal: AbortSignal): Promise<Blob | null> {
  const resposta = await fetch(endereco, { credentials: 'include', signal: sinal })
  return resposta.ok ? resposta.blob() : null
}

/** como `baixarJa`, na vez dela. Desistir (`sinal`) tira da fila, ou para o download; o erro e o mesmo do fetch */
export async function baixarMiniatura(endereco: string, sinal: AbortSignal): Promise<Blob | null> {
  await new Promise<void>((minhaVez, desistir) => {
    sinal.throwIfAborted()
    const entrar = () => { sinal.removeEventListener('abort', sair); minhaVez() }
    const sair = () => {
      const i = esperando.indexOf(entrar)
      if (i >= 0) esperando.splice(i, 1)
      desistir(sinal.reason)
    }
    sinal.addEventListener('abort', sair, { once: true })
    esperando.push(entrar)
    andar()
  })
  // a vaga e devolvida uma vez so: ao terminar, ao desistir, ou se o servidor demora demais (o download continua)
  let ocupada = true
  const sairDaVaga = () => {
    if (!ocupada) return
    ocupada = false
    clearTimeout(presa)
    sinal.removeEventListener('abort', sairDaVaga)
    baixando -= 1
    andar()
  }
  const presa = setTimeout(sairDaVaga, VAGA_PRESA_MS)
  sinal.addEventListener('abort', sairDaVaga, { once: true })
  try {
    // "priority" e ignorado nos navegadores sem a Fetch Priority API
    const resposta = await fetch(endereco, { credentials: 'include', priority: 'low', signal: sinal } as RequestInit)
    return resposta.ok ? await resposta.blob() : null
  } finally {
    sairDaVaga()
  }
}

/** uma imagem esta abrindo: as miniaturas que faltam esperam, ate chamar o que isto devolve */
export function segurarMiniaturas(): () => void {
  abrindo += 1
  let solta = false
  const soltar = () => {
    if (solta) return
    solta = true
    clearTimeout(prazo)
    abrindo -= 1
    andar()
  }
  const prazo = setTimeout(soltar, ESPERA_MAXIMA_MS)
  return soltar
}
