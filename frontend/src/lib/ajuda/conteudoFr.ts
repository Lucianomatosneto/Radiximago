// CENTRAL DE AJUDA EM FRANCES (07/12/2026, DeCS F5b - frances como idioma
// completo do site). Os mesmos topicos de conteudo.ts (mesmo id), traduzidos.
// Ao mudar um topico em conteudo.ts, atualize aqui tambem; se faltar um
// topico aqui, a ajuda em frances mostra o texto em portugues.
// Os comandos de voz ficam em portugues: e o idioma que a voz entende.
// O TEXTO fica em conteudoFr.json (07/12/2026): e dado, nao codigo. Assim o
// Sonar nao confunde o mesmo conteudo em outro idioma com codigo copiado
// (duplicacao) e a traducao pode ser editada sem mexer em programa.
import type { TextoAjuda } from './conteudo'
import dados from './conteudoFr.json'

export const AJUDA_FR: Record<string, TextoAjuda> = dados as Record<string, TextoAjuda>
