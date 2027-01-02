'use client'

/**
 * DADOS DA ESTACAO (30/11/2026): series e cortes de um estudo pelo DICOMweb.
 *
 * As imagens vem do endereco /dicom-web DA PROPRIA TELA (o Next.js repassa
 * para a portaria das imagens - ver next.config.mjs). A portaria confere o
 * login do Radix e se a pessoa pode ver aquele estudo, exatamente como no
 * OHIF. Nada de dado pessoal: o DICOM ja chega anonimizado no acervo.
 */
import { metaData } from '@cornerstonejs/core'
import dicomImageLoader from '@cornerstonejs/dicom-image-loader'
import { utilities as utilsMetadata, Enums as EnumsMetadata } from '@cornerstonejs/metadata'
import { contaParaFrente } from './contagem'
import { aplicarCalibracao, comPixelProvisorio, pixelDoArquivo } from './calibracao'

export const RAIZ_DICOMWEB = '/dicom-web'

type ValorDicom = { vr?: string; Value?: unknown[] }
export type InstanciaDicom = Record<string, ValorDicom>

export interface SerieResumo {
  uid: string
  numero: number | null
  modalidade: string
  cortes: number
  descricao: string
}

const valor = (inst: InstanciaDicom, tag: string) => inst[tag]?.Value?.[0]
/** todos os números de um tag multivalorado (ex.: posição, orientação) */
const valores = (inst: InstanciaDicom, tag: string): number[] => {
  const v = inst[tag]?.Value
  return Array.isArray(v) ? v.map((x) => Number(x)).filter((n) => Number.isFinite(n)) : []
}

/**
 * ORDENA OS CORTES como manda o DICOM (P1-01, 22/12/2026). Antes, a lista saía
 * na ordem em que o servidor devolvia os metadados — que nem sempre é a ordem
 * física dos cortes, deixando a tomografia "embaralhada" no visor nativo.
 * Critério, nesta ordem:
 *  1. se TODOS os cortes informam posição (ImagePositionPatient, 00200032) e
 *     orientação (ImageOrientationPatient, 00200037): ordena pela posição
 *     projetada na NORMAL do corte (produto vetorial linha×coluna) — a medida
 *     física de "quão fundo" está cada corte;
 *  2. senão, se algum informa o número da instância (InstanceNumber, 00200013):
 *     ordena por ele;
 *  3. senão, mantém a ordem de chegada.
 * Em empate, mantém a ordem de chegada (ordenação estável). Para radiografia 2D
 * (um único corte) é inofensivo. Função PURA, para ser testável.
 */
export function ordenarInstancias(instancias: InstanciaDicom[]): InstanciaDicom[] {
  const comIdx = instancias.map((inst, i) => ({ inst, i }))
  const posProjetada = (inst: InstanciaDicom): number | null => {
    const pos = valores(inst, '00200032')
    const ori = valores(inst, '00200037')
    if (pos.length < 3 || ori.length < 6) return null
    const [rx, ry, rz, cx, cy, cz] = ori
    // normal = linha × coluna (produto vetorial dos cossenos de orientação)
    const nx = ry * cz - rz * cy
    const ny = rz * cx - rx * cz
    const nz = rx * cy - ry * cx
    return pos[0] * nx + pos[1] * ny + pos[2] * nz
  }
  if (comIdx.every((x) => posProjetada(x.inst) !== null)) {
    return [...comIdx]
      .sort((a, b) => {
        const d = (posProjetada(a.inst) as number) - (posProjetada(b.inst) as number)
        return d !== 0 ? d : a.i - b.i
      })
      .map((x) => x.inst)
  }
  const numInstancia = (inst: InstanciaDicom): number | null => {
    const v = valor(inst, '00200013')
    return v === undefined || v === null ? null : Number(v)
  }
  if (comIdx.some((x) => numInstancia(x.inst) !== null)) {
    return [...comIdx]
      .sort((a, b) => {
        const na = numInstancia(a.inst) ?? Infinity
        const nb = numInstancia(b.inst) ?? Infinity
        return na !== nb ? na - nb : a.i - b.i
      })
      .map((x) => x.inst)
  }
  return instancias
}

/**
 * NA CONTAGEM DO SERVIDOR (RDX-322). O visor 2D numera os cortes pela posicao na pilha. Serie
 * gravada de cabeca para baixo saia contada ao contrario da Estacao, da Pintura e das marcacoes:
 * aqui a pilha vira, e o corte N e o mesmo em todas as telas. `ordenadas` vem de ordenarInstancias.
 */
export function naContagemDoServidor(ordenadas: InstanciaDicom[]): InstanciaDicom[] {
  const [a, b] = [ordenadas[0], ordenadas[ordenadas.length - 1]]
  if (ordenadas.length < 2) return ordenadas
  const [p, q, ori] = [valores(a, '00200032'), valores(b, '00200032'), valores(a, '00200037')]
  if (p.length < 3 || q.length < 3) return ordenadas
  // sem a orientacao no arquivo vale so a altura, como no servidor
  const passo = q.map((v, i) => v - p[i])
  return (ori.length < 6 ? passo[2] >= 0 : contaParaFrente(ori.slice(0, 3), ori.slice(3, 6), passo)) ? ordenadas : [...ordenadas].reverse()
}

async function lerJson(caminho: string) {
  const r = await fetch(caminho, { credentials: 'include', headers: { Accept: 'application/dicom+json' } }).catch(() => null)
  if (!r) throw new Error('falha-dicomweb') // sem conexao
  if (r.status === 401 || r.status === 403) throw new Error('sem-permissao')
  if (!r.ok) throw new Error('falha-dicomweb')
  return r.json()
}

/** series do estudo (QIDO), em ordem de numero */
export async function listarSeries(estudo: string): Promise<SerieResumo[]> {
  const lista = (await lerJson(`${RAIZ_DICOMWEB}/studies/${encodeURIComponent(estudo)}/series`)) as InstanciaDicom[]
  return lista
    .map((s) => ({
      uid: String(valor(s, '0020000E') ?? ''),
      numero: valor(s, '00200011') === undefined || valor(s, '00200011') === null ? null : Number(valor(s, '00200011')),
      modalidade: String(valor(s, '00080060') ?? ''),
      cortes: Number(valor(s, '00201209') ?? 0),
      descricao: String(valor(s, '0008103E') ?? ''),
    }))
    .filter((s) => s.uid)
    .sort((a, b) => (a.numero ?? 9999) - (b.numero ?? 9999))
}

/** uma serie e reconstruivel em volume: varios cortes, mesma orientacao */
export function eVolume(serie: SerieResumo): boolean {
  return serie.cortes >= 10 && ehDeCortes(serie.modalidade)
}
/** modalidade em que cada imagem da serie e um corte do mesmo exame (e nao outra radiografia) */
export const ehDeCortes = (modalidade: string) => ['CT', 'MR', 'PT'].includes(modalidade)

/**
 * Busca os metadados da serie, guarda no motor e devolve os enderecos dos
 * cortes ("imageIds"), na ordem da posicao (ImagePositionPatient).
 * Com `mmPorPixel` (calibracao do curador, 06/12/2026 - BUG-02), a escala
 * dos metadados e corrigida antes de o motor ler (ver calibracao.ts);
 * `aoArquivo` recebe o tamanho do pixel que o ARQUIVO informa, e a modalidade. `emVolume`: o motor
 * precisa de um tamanho de pixel, mesmo provisorio, para montar o volume.
 */
export async function carregarSerie(
  estudo: string,
  serie: string,
  mmPorPixel?: number | null,
  aoArquivo?: (pixelArquivoMm: number | null, modalidade: string) => void,
  emVolume = false,
): Promise<string[]> {
  const caminho = `${RAIZ_DICOMWEB}/studies/${encodeURIComponent(estudo)}/series/${encodeURIComponent(serie)}`
  const ordenadas = ordenarInstancias((await lerJson(`${caminho}/metadata`)) as InstanciaDicom[])
  // o volume tem a contagem dele (cortesParaCima, em cena.ts); a pilha 2D conta pela ordem
  const lidas = emVolume ? ordenadas : naContagemDoServidor(ordenadas)
  aoArquivo?.(pixelDoArquivo(lidas[0]), String((lidas[0] && valor(lidas[0], '00080060')) ?? ''))
  const instancias = mmPorPixel ? lidas.map((inst) => aplicarCalibracao(inst, mmPorPixel)) : emVolume ? lidas.map(comPixelProvisorio) : lidas
  const NATURALIZADO = EnumsMetadata.MetadataModules.NATURALIZED
  const ids: string[] = []
  for (const inst of instancias) {
    const sop = String(valor(inst, '00080018'))
    const id = `wadors:${window.location.origin}${caminho}/instances/${sop}/frames/1`
    dicomImageLoader.wadors.metaDataManager.add(id, inst as never)
    // addDicomWebInstance devolve uma promessa: ESPERAR o registro antes de
    // entregar o corte ao motor, e deixar uma falha chegar a quem chamou
    // (Sonar S9383, 07/12/2026 - antes a falha sumia em silencio)
    if (metaData.get(NATURALIZADO, id) === undefined) await utilsMetadata.addDicomWebInstance(id, inst as never)
    ids.push(id)
  }
  return ids
}
