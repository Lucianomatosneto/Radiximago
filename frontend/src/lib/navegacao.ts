// Navegacao (01/11/2026): pagina inicial de cada perfil, trilha de
// navegacao (breadcrumb) e as telas que usam largura maxima de leitura.
// So leitura de rota - nao muda rotas nem permissoes.

export const paginaInicial = (perfil: string | null | undefined) =>
  perfil === 'administrador' ? '/dashboard' : perfil === 'administrador_instituicao' ? '/minha-instituicao' : '/banco-imagens'

/** Telas de texto, lista e formulario: conteudo com no maximo ~1200px,
 * centralizado. As telas de imagem (Pesquisa, Banco de imagens, Minhas
 * imagens, Compartilhadas, Curadoria, visualizador)
 * continuam com a largura toda. */
export const ROTAS_LARGURA_LIMITADA = [
  '/sugestoes', '/enviar-imagem', '/grupos', '/aparelhos', '/pranchas-recebidas', '/macros', '/vocabulario', '/usuarios', '/painel-admin', '/configuracoes',
  '/integracoes', '/meus-acessos', '/relatorios', '/dashboard', '/instituicoes', '/minha-instituicao',
]

/** Rotas sem trilha (telas de tela cheia). */
export const ROTAS_SEM_TRILHA = ['/curadoria']

export const casaRota = (rota: string, lista: string[]) =>
  lista.some((r) => rota === r || rota.startsWith(`${r}/`))

/** Nome da tela atual, para a barra do topo (05/12/2026): a ultima parte
 * conhecida do endereco. Ex.: /grupos -> segmento "grupos";
 * /visualizar/12 -> numero "12"; so a raiz (/) -> "inicio". */
export function telaDaRota(rota: string):
  { tipo: 'inicio' } | { tipo: 'segmento'; chave: string } | { tipo: 'numero'; id: string } | null {
  const partes = rota.split('/').filter(Boolean)
  if (!partes.length) return { tipo: 'inicio' }
  for (let i = partes.length - 1; i >= 0; i--) {
    const p = partes[i]
    if (/^\d+$/.test(p)) return { tipo: 'numero', id: p }
    if (SEGMENTOS[p]) return { tipo: 'segmento', chave: SEGMENTOS[p] }
  }
  return null
}

/** Segmento da rota -> chave de texto (namespace Navegacao.segmentos). */
export const SEGMENTOS: Record<string, string> = {
  dashboard: 'painel', 'painel-admin': 'painelAdministrativo', usuarios: 'usuarios', imagens: 'imagensRecebidas',
  curadoria: 'curadoria', 'segunda-opiniao': 'segundaOpiniao', 'banco-imagens': 'bancoImagens', pesquisa: 'pesquisa',
  'minhas-imagens': 'minhasImagens', 'compartilhadas-comigo': 'compartilhadasComigo', vocabulario: 'vocabulario',
  macros: 'macros', relatorios: 'relatorios', auditoria: 'auditoria', integracoes: 'integracoes',
  configuracoes: 'configuracoes', sugestoes: 'sugestoes', 'meus-acessos': 'meusAcessos', visualizar: 'imagem', 'enviar-imagem': 'enviarImagem', grupos: 'grupos', aula: 'aula', 'meus-grupos': 'meusGrupos', aparelhos: 'aparelhos', 'pranchas-recebidas': 'pranchasRecebidas',
  instituicoes: 'instituicoes', 'minha-instituicao': 'minhaInstituicao',
  ligacoes: 'ligacoesDecs', terminologias: 'terminologias', 'revisao-independente': 'revisaoIndependente',
}
