/**
 * LETRAS DE ORIENTACAO NAS BORDAS DOS QUADROS (30/11/2026) - funcoes puras.
 *
 * O DICOM usa o sistema do paciente "LPS": x cresce para a Esquerda (L) do
 * paciente, y para tras (P) e z para cima (S). Para cada borda do quadro, a
 * letra e a do eixo do paciente que mais aponta para aquela borda. Como vem
 * da camera, as letras acompanham o plano mesmo quando as linhas sao giradas
 * (MPR obliquo). Em portugues: D/E (direita/esquerda), A/P (anterior/
 * posterior), S/I (superior/inferior).
 */
export type Vetor = [number, number, number]

const LETRAS = {
  pt: { '+x': 'E', '-x': 'D', '+y': 'P', '-y': 'A', '+z': 'S', '-z': 'I' },
  en: { '+x': 'L', '-x': 'R', '+y': 'P', '-y': 'A', '+z': 'S', '-z': 'I' },
} as const

export function letraDoVetor(v: number[], idioma: 'pt' | 'en' = 'pt'): string {
  const abs = v.map(Math.abs)
  const eixo = abs[0] >= abs[1] && abs[0] >= abs[2] ? 0 : abs[1] >= abs[2] ? 1 : 2
  const nome = (v[eixo] >= 0 ? '+' : '-') + 'xyz'[eixo]
  return LETRAS[idioma][nome as keyof (typeof LETRAS)['pt']]
}

export function produtoVetorial(a: number[], b: number[]): Vetor {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/** letras de cima, de baixo, da esquerda e da direita do quadro */
export function letrasDasBordas(viewUp: number[], viewPlaneNormal: number[], idioma: 'pt' | 'en' = 'pt') {
  // direita da tela = viewUp x normal (a camera olha no sentido de -normal)
  const direita = produtoVetorial(viewUp, viewPlaneNormal)
  const neg = (v: number[]) => v.map((x) => -x)
  return {
    cima: letraDoVetor(viewUp, idioma),
    baixo: letraDoVetor(neg(viewUp), idioma),
    direita: letraDoVetor(direita, idioma),
    esquerda: letraDoVetor(neg(direita), idioma),
  }
}
