// AQUISICAO EM ROTACAO DO 3D (01/12/2026, pasta pessoal).
//
// A pessoa escolhe QUANTAS imagens quer para cada lado (esquerda, direita,
// cima, baixo) e o PASSO em graus. A Estacao gira a "camera" do 3D em volta do
// centro da cena, tira uma foto a cada passo e devolve tudo para o servidor
// gravar na pasta pessoal. Aqui fica so a MATEMATICA (sem WebGL), para poder
// ser testada: a ordem das fotos e a camera de cada uma.
//
// Ordem das fotos (como um "filme" que vai da esquerda para a direita e depois
// de cima para baixo): E_n ... E_1, FRENTE, D_1 ... D_n, C_n ... C_1, B_1 ... B_n.

export type Direcao = 'esquerda' | 'direita' | 'cima' | 'baixo'
export const DIRECOES: readonly Direcao[] = ['esquerda', 'direita', 'cima', 'baixo']
/** o mesmo limite do servidor (pasta_router.MAX_POR_DIRECAO) */
export const MAX_POR_DIRECAO = 18
export const PASSO_MAX = 45

export type Quantidades = Record<Direcao, number>

/** uma foto da aquisicao: para que lado e quantos graus a partir da frente */
export interface Tomada {
  direcao: Direcao | 'frente'
  graus: number
}

/** confere e arruma os numeros digitados (inteiros dentro dos limites) */
export function limparQuantidades(q: Partial<Quantidades>): Quantidades {
  const limpar = (n: number | undefined) => Math.min(MAX_POR_DIRECAO, Math.max(0, Math.floor(Number.isFinite(n) ? Number(n) : 0)))
  return { esquerda: limpar(q.esquerda), direita: limpar(q.direita), cima: limpar(q.cima), baixo: limpar(q.baixo) }
}

export function limparPasso(graus: number): number {
  return Number.isFinite(graus) ? Math.min(PASSO_MAX, Math.max(1, Math.round(graus))) : 10
}

/** total de fotos (a da frente sempre entra) */
export function totalTomadas(q: Quantidades): number {
  return q.esquerda + q.direita + q.cima + q.baixo + 1
}

/** a lista de fotos, na ordem do "filme" */
export function planoDeTomadas(q: Quantidades, passo: number): Tomada[] {
  const serie = (direcao: Direcao, n: number) => Array.from({ length: n }, (_, i) => ({ direcao, graus: (i + 1) * passo }))
  return [
    ...serie('esquerda', q.esquerda).reverse(),
    { direcao: 'frente', graus: 0 },
    ...serie('direita', q.direita),
    ...serie('cima', q.cima).reverse(),
    ...serie('baixo', q.baixo),
  ]
}

const vetorial = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const escalar = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function normalizar(a: number[]) {
  const n = Math.hypot(a[0], a[1], a[2]) || 1
  return a.map((x) => x / n)
}
/** formula de Rodrigues: gira v em volta do eixo (unitario) pelo angulo em radianos */
function girar(v: number[], eixo: number[], rad: number) {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const x = vetorial(eixo, v)
  const k = escalar(eixo, v) * (1 - c)
  return v.map((vi, i) => vi * c + x[i] * s + eixo[i] * k)
}

/** camera do 3D (como o cornerstone guarda): a normal aponta do centro para quem olha */
export interface Camera3d {
  focalPoint: number[]
  position: number[]
  viewUp: number[]
}

/**
 * A camera de uma foto: a camera da FRENTE girada em volta do centro.
 * "esquerda" = quem olha anda para a sua esquerda (ve mais o lado esquerdo da
 * tela); "cima" = anda para cima (ve o objeto mais de cima).
 */
export function cameraDaTomada(frente: Camera3d, tomada: Tomada): Camera3d {
  if (tomada.direcao === 'frente' || tomada.graus === 0) {
    return { focalPoint: [...frente.focalPoint], position: [...frente.position], viewUp: [...frente.viewUp] }
  }
  const raio = frente.position.map((x, i) => x - frente.focalPoint[i])
  const normal = normalizar(raio)
  const cima = normalizar(frente.viewUp)
  const direita = normalizar(vetorial(cima, normal))
  const rad = (tomada.graus * Math.PI) / 180
  // horizontal: gira em volta do "para cima"; vertical: em volta do "para a direita"
  const [eixo, sinal] =
    tomada.direcao === 'esquerda' ? [cima, -1]
      : tomada.direcao === 'direita' ? [cima, 1]
        : tomada.direcao === 'cima' ? [direita, -1]
          : [direita, 1]
  const novoRaio = girar(raio, eixo, sinal * rad)
  const novoCima = girar(cima, eixo, sinal * rad)
  return {
    focalPoint: [...frente.focalPoint],
    position: frente.focalPoint.map((x, i) => x + novoRaio[i]),
    viewUp: novoCima,
  }
}

/** o nome de cada foto (vai junto da imagem, no DICOM) */
export function rotuloDaTomada(tomada: Tomada, nomes: Record<Direcao | 'frente', string>): string {
  return tomada.direcao === 'frente' ? nomes.frente : `${nomes[tomada.direcao]} ${tomada.graus}°`
}

/** lado maior da foto gravada (o servidor aceita ate 2048) */
export const LADO_MAX_FOTO = 1024

/** tamanho final da foto, mantendo a proporcao */
export function tamanhoDaFoto(largura: number, altura: number, max = LADO_MAX_FOTO): [number, number] {
  const maior = Math.max(largura, altura, 1)
  const k = maior > max ? max / maior : 1
  return [Math.max(1, Math.round(largura * k)), Math.max(1, Math.round(altura * k))]
}
