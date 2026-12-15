// TEMA VISUAL (CLÁSSICO / NOVO)
//
// Dimensao SEPARADA do claro/escuro (lib/tema.ts). O claro/escuro troca
// a LUZ da tela; o tema visual troca a IDENTIDADE (cores da marca,
// superficies, cantos). Os dois convivem: da pra ter "novo + claro",
// "novo + escuro", "classico + claro"... sem um atrapalhar o outro.
//
// Como funciona, por baixo: todas as telas leem "tokens" de cor
// (variaveis --rgb-* no globals.css). O tema visual so troca o VALOR
// desses tokens, atraves do atributo data-visual no <html>:
//   data-visual="classico"  -> identidade azul de sempre (PADRAO)
//   data-visual="novo"       -> identidade nova
// Como nenhuma tela foi tocada, nada some: e so uma troca de valores.
//
// Tres preferencias possiveis (guardadas no navegador, chave "visual"):
//   'padrao'   -> segue o padrao do sistema Radix, definido pelo servidor
//                 na variavel de ambiente RADIX_VISUAL_PADRAO (classico|novo).
//                 E o estado inicial de quem nunca escolheu. O padrao de
//                 fabrica e "classico".
//   'classico' / 'novo' -> escolha manual feita no botao (VisualToggle).
//
// O servidor carimba no <html>, antes de tudo:
//   data-visual="<padrao>"         (ja deixa a tela certa p/ quem nao escolheu)
//   data-visual-padrao="<padrao>"  (guarda qual e o padrao, p/ o botao saber)
// e um script roda ANTES da 1a pintura (app/layout.tsx) aplicando a escolha
// salva por cima, sem "piscar". Mantenha os dois lados iguais.

export type Visual = 'classico' | 'novo'
export type PreferenciaVisual = Visual | 'padrao'

const CHAVE = 'visual'

/** valido? (protege contra lixo salvo no navegador) */
function ehVisual(v: unknown): v is Visual {
  return v === 'classico' || v === 'novo'
}

/** a escolha manual salva; sem escolha, 'padrao' (segue o servidor) */
export function preferenciaVisualSalva(): PreferenciaVisual {
  try {
    const v = localStorage.getItem(CHAVE)
    return ehVisual(v) ? v : 'padrao'
  } catch {
    return 'padrao'
  }
}

export function salvarVisual(p: PreferenciaVisual) {
  try {
    if (p === 'padrao') localStorage.removeItem(CHAVE)
    else localStorage.setItem(CHAVE, p)
  } catch {
    // navegador sem armazenamento: vale so ate recarregar a pagina
  }
}

/** o padrao definido pelo servidor (lido do <html>); sem a informacao, classico */
export function visualPadrao(): Visual {
  try {
    const p = document.documentElement.getAttribute('data-visual-padrao')
    return ehVisual(p) ? p : 'classico'
  } catch {
    return 'classico'
  }
}

/** o tema visual que deve aparecer na tela, dado a escolha e o padrao */
export function visualEfetivo(p: PreferenciaVisual, padrao: Visual): Visual {
  return p === 'padrao' ? padrao : p
}

export function aplicarVisual(visual: Visual) {
  const html = document.documentElement
  if (html.getAttribute('data-visual') === visual) return
  html.setAttribute('data-visual', visual)
}

/** ordem do botao: padrao -> o oposto do padrao -> o padrao (explicito) -> padrao */
export function proximaPreferenciaVisual(atual: PreferenciaVisual, padrao: Visual): PreferenciaVisual {
  const oposto: Visual = padrao === 'classico' ? 'novo' : 'classico'
  if (atual === 'padrao') return oposto
  if (atual === oposto) return padrao
  return 'padrao'
}

// Script que roda antes da 1a pintura (app/layout.tsx). O servidor ja
// deixou data-visual = padrao no <html>; aqui so aplicamos POR CIMA a
// escolha manual salva, se houver uma valida. Sem escolha, nada muda
// (fica no padrao do servidor), entao nao ha "piscar".
export const SCRIPT_VISUAL_INICIAL =
  "(function(){try{var v=localStorage.getItem('visual');if(v==='classico'||v==='novo'){document.documentElement.setAttribute('data-visual',v)}}catch(e){}})();"
