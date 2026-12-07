// CENTRAL DE AJUDA EM ESPANHOL (05/12/2026, Documento Mestre Parte 9).
// Os mesmos topicos de conteudo.ts (mesmo id), traduzidos. Ao mudar um
// topico em conteudo.ts, atualize aqui tambem; se faltar um topico aqui, a
// ajuda em espanhol mostra o texto em portugues (CentralAjuda/busca).
// Os comandos de voz ficam em portugues: e o idioma que a voz entende.
// O TEXTO fica em conteudoEs.json (07/12/2026): e dado, nao codigo. Assim o
// Sonar nao confunde o mesmo conteudo em outro idioma com codigo copiado
// (duplicacao) e a traducao pode ser editada sem mexer em programa.
import type { TextoAjuda } from './conteudo'
import dados from './conteudoEs.json'

export const AJUDA_ES: Record<string, TextoAjuda> = dados as Record<string, TextoAjuda>
