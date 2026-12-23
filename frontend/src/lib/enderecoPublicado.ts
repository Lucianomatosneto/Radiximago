// ENDERECO QUE NAO GUARDA O LOGIN (RDX-058, 23/12/2026).
//
// O cookie da sessao e SameSite=Lax (backend: core/sessao.py): o navegador so o
// guarda quando a pagina e a API sao do mesmo site. Com o Radix publicado, a API
// fica no dominio publicado. Quem abre a tela por outro endereco - por exemplo
// localhost:3000, no proprio computador do servidor - digita a senha e o codigo
// certos, o servidor aceita, mas o navegador nao guarda a sessao e a tela
// pede tudo de novo. Aqui a tela descobre isso ANTES de a pessoa digitar.
//
// Como: na publicacao, a API fica em "api.<dominio>" e as telas em
// "app.<dominio>" (docker-compose.tunel.yml). Se a pagina nao foi aberta dentro
// desse mesmo dominio, a sessao nao sera guardada. Em desenvolvimento a API nao
// comeca com "api." e nada e avisado.

export interface EnderecoPublicado {
  /** para mostrar: "app.exemplo.org" */
  nome: string
  /** o mesmo caminho em que a pessoa esta, no endereco publicado */
  link: string
}

type Pagina = Pick<Location, 'hostname' | 'pathname' | 'search'>

/** Endereco publicado, quando a pagina foi aberta por outro que nao guarda a sessao; senao, null. */
export function enderecoQueGuardaSessao(api: string | undefined, pagina: Pagina): EnderecoPublicado | null {
  let url: URL
  try {
    url = new URL(api ?? '')
  } catch {
    return null
  }
  if (!url.hostname.startsWith('api.')) return null
  const dominio = url.hostname.slice('api.'.length)
  if (pagina.hostname === dominio || pagina.hostname.endsWith(`.${dominio}`)) return null
  const nome = `app.${dominio}`
  return { nome, link: `${url.protocol}//${nome}${pagina.pathname}${pagina.search}` }
}
