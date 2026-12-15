// Motivo REAL de um erro do servidor, pronto para mostrar na tela.
//
// O FastAPI manda o detalhe de VALIDACAO (erro 422) como uma LISTA de objetos
// {loc, msg, type}, e os erros comuns como um TEXTO em `detail`. Sem tratar a
// lista, a tela caía sempre na mensagem generica e escondia o porque - foi o
// que fazia o "salvar aula" parecer que nao funcionava (08/12/2026).
export function detalheErro(dados: unknown, generica: string): string {
  const d = (dados as { detail?: unknown } | null | undefined)?.detail
  if (typeof d === 'string' && d.trim()) return d
  if (Array.isArray(d)) {
    const msgs = d
      .map((e) => (typeof (e as { msg?: unknown })?.msg === 'string' ? (e as { msg: string }).msg : ''))
      .filter(Boolean)
    if (msgs.length) return msgs.join(' · ')
  }
  return generica
}
