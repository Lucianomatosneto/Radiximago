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
import { aplicarCalibracao, pixelDoArquivo } from './calibracao'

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

async function lerJson(caminho: string) {
  const r = await fetch(caminho, { credentials: 'include', headers: { Accept: 'application/dicom+json' } })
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
  return serie.cortes >= 10 && ['CT', 'MR', 'PT'].includes(serie.modalidade)
}

/**
 * Busca os metadados da serie, guarda no motor e devolve os enderecos dos
 * cortes ("imageIds"), na ordem da posicao (ImagePositionPatient).
 * Com `mmPorPixel` (calibracao do curador, 06/12/2026 - BUG-02), a escala
 * dos metadados e corrigida antes de o motor ler (ver calibracao.ts);
 * `aoArquivo` recebe o tamanho do pixel que o ARQUIVO informa.
 */
export async function carregarSerie(
  estudo: string,
  serie: string,
  mmPorPixel?: number | null,
  aoArquivo?: (pixelArquivoMm: number | null) => void,
): Promise<string[]> {
  const caminho = `${RAIZ_DICOMWEB}/studies/${encodeURIComponent(estudo)}/series/${encodeURIComponent(serie)}`
  const lidas = (await lerJson(`${caminho}/metadata`)) as InstanciaDicom[]
  aoArquivo?.(pixelDoArquivo(lidas[0]))
  const instancias = mmPorPixel ? lidas.map((inst) => aplicarCalibracao(inst, mmPorPixel)) : lidas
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
