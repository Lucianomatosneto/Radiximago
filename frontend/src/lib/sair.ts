// SAIR DO SISTEMA: o mesmo caminho na barra do topo, na Estacao e na Segunda opiniao.
//
// O servidor encerra a sessao e pede ao navegador que limpe o que guardou, mas esse
// pedido so vale para o endereco DELE (api.). Os cortes das tomografias ficam no
// endereco das telas (app.), e continuavam no disco depois de sair. Por isso o
// segundo pedido, a um arquivo das telas que leva a mesma ordem (next.config.mjs).
// RDX-143, 25/12/2026; OWASP ASVS 14.3.1.
export const LIMPAR_CACHE = '/limpar-cache.txt'
/** limpar pode demorar com muita coisa guardada: quem sai nao fica preso por isso */
const ESPERA_MS = 4000

/** apaga o que o navegador guardou das telas. Nunca falha nem prende: ha um limite de espera */
export async function limparNavegador(): Promise<void> {
  const limpar = fetch(LIMPAR_CACHE, { cache: 'no-store' }).catch(() => undefined)
  await Promise.race([limpar, new Promise((ok) => setTimeout(ok, ESPERA_MS))])
}

export async function sairDoSistema(): Promise<void> {
  try {
    await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/logout`, { method: 'POST', credentials: 'include' })
  } catch {
    // mesmo sem resposta (rede fora), volta ao login: o cookie vale so ate expirar
  }
  await limparNavegador()
  // recarrega a pagina inteira (nao so troca de tela): descarta da memoria do
  // navegador tudo o que foi carregado com o login (ASVS 14.3.1)
  window.location.replace('/login')
}
