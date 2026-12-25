/**
 * DIAGNOSTICO DA PLACA DE VIDEO (RDX-135, 24/12/2026). A tomografia some no computador do
 * Luciano e a bancada nao repete a falha. Quando acontecer, o aviso deixa copiar este texto,
 * com o que o navegador sabia no momento.
 *
 * SEM DADO PESSOAL: nada de nome, conta, numero de exame ou endereco da pagina. So o
 * computador (placa, navegador, tela), as contagens de areas de desenho e os ultimos passos
 * da Estacao com a hora. Fica na memoria da pagina e so sai daqui se a pessoa copiar.
 */
import { VERSAO_PUBLICADA } from '../versao'

const MAXIMO_DE_PASSOS = 40 // a volta sozinha acrescenta passos: os de antes da queda nao podem sair
const passos: { quando: number; passo: string }[] = []
let placa = ''
const contas = { criados: 0, reaproveitados: 0, caidos: 0, guardados: 0 }

export function anotarPasso(passo: string) {
  passos.push({ quando: Date.now(), passo })
  if (passos.length > MAXIMO_DE_PASSOS) passos.shift()
}
export const contarMotores = (mudanca: Partial<typeof contas>) => { Object.assign(contas, mudanca) }
export const contasDosMotores = (): Readonly<typeof contas> => contas

/** nome da placa e do driver, como o navegador os ve; so da para ler com a area funcionando */
export function anotarPlaca(gl: WebGL2RenderingContext | null | undefined) {
  if (!gl || gl.isContextLost()) return
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    placa = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || placa)
  } catch { /* o navegador esconde */ }
}

/** a pagina ja desenhou alguma vez? Se nunca, pode ser que o navegador tenha desligado o desenho */
export const placaJaFuncionou = () => placa !== ''

const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour12: false })

/** o texto para copiar; e um registro tecnico, em portugues em todos os idiomas */
export function textoDoDiagnostico(agora = Date.now()): string {
  return [
    `Radix Imago: diagnóstico da placa de vídeo, ${new Date(agora).toLocaleDateString('pt-BR')} ${hora(agora)}`,
    `Versão: ${VERSAO_PUBLICADA ?? 'não informada'}`,
    `Placa: ${placa || 'não informada'}`,
    `Navegador: ${navigator.userAgent}`,
    `Janela: ${window.innerWidth} x ${window.innerHeight}, densidade ${window.devicePixelRatio}`,
    `Motores de imagem: ${contas.criados} criados, ${contas.reaproveitados} reaproveitados, ${contas.guardados} guardados, ${contas.caidos} caídos`,
    `Página aberta há ${Math.round(performance.now() / 1000)} s`,
    'Últimos passos:',
    ...passos.map((p) => `  ${hora(p.quando)} ${p.passo}`),
  ].join('\n')
}
