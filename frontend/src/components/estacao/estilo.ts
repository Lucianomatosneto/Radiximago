// VISUAL DA ESTACAO DE TRABALHO (04/12/2026, decisao do Luciano: paleta C,
// "grafite neutro", so dentro da Estacao; logo e um pequeno detalhe
// verde-agua mantidos).
//
// Por que grafite neutro: na leitura de imagens o olho se adapta ao escuro, e
// cor forte nos controles compete com a imagem (os programas de radiologia
// usam controles cinza). O verde-agua do Radix fica so como DETALHE: a
// barrinha da ferramenta ativa, o foco do teclado e as mensagens de sucesso.
//
// Tudo num lugar so: mudar o visual e mudar aqui.

/** fundo da tela: grafite, com um brilho neutro bem leve */
export const FUNDO =
  'radial-gradient(1100px 600px at 12% -12%, rgba(255,255,255,.055), transparent), radial-gradient(900px 520px at 110% 112%, rgba(255,255,255,.035), transparent), #0a0b0d'

/** painel de vidro (barra de cima, coluna de ferramentas, painel, rodape) */
export const VIDRO =
  'border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.022))] backdrop-blur-xl shadow-[0_10px_34px_rgba(0,0,0,.5),inset_0_1px_0_rgba(255,255,255,.06)]'

/** foco do teclado: o detalhe verde-agua */
export const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70'

/** botao de alternar (ferramenta, layout): ligado e desligado */
export const ALTERNAR_LIGADO =
  'bg-white/[0.18] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.18),0_0_0_1px_rgba(255,255,255,.28)]'
export const ALTERNAR_DESLIGADO = 'text-slate-400 hover:bg-white/[0.07] hover:text-white'

/** acao principal (gerar, salvar, seguir no guia): vidro claro, sem cor forte */
export const BOTAO_PRINCIPAL =
  `flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/[0.12] px-3 py-2 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.14)] transition hover:bg-white/[0.18] disabled:cursor-not-allowed disabled:opacity-50 ${FOCO}`

/** acao secundaria (publicar no estudo, alternativas) */
export const BOTAO_SECUNDARIO =
  `flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50 ${FOCO}`

/** caixa de numero e de texto do painel */
export const CAMPO = 'mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100 focus:border-white/30 focus:outline-none'

/** mensagem de sucesso (o detalhe verde-agua) */
export const SUCESSO = 'text-brand-300'

/** controle deslizante */
export const DESLIZANTE = 'w-full accent-slate-300'
