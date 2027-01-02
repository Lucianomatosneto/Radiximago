'use client'

/**
 * PILHA 2D (13/12/2026) - camada de DADOS do visualizador 2D nativo.
 *
 * O visualizador nativo (Cornerstone, no lugar do iframe do OHIF) precisa da
 * lista de "imageIds" (os cortes) de uma serie, do mesmo jeito que a Estacao.
 * Aqui so montamos ESSA LISTA; o desenho na tela fica em motor2d.ts.
 *
 * Por que "resolver a serie": nas radiografias 2D o StudyInstanceUID existe,
 * mas o SeriesInstanceUID as vezes vem VAZIO (o OHIF descobre a serie sozinho
 * pelo estudo). Entao, se a serie nao for informada, descobrimos pelo QIDO
 * (listarSeries) e abrimos a primeira serie que tem cortes - igual ao OHIF.
 */
import { iniciarMotor } from './motor'
import { ehDeCortes, listarSeries, carregarSerie } from './dados'
import { buscarEscala, type Calibracao } from './calibracao'

/** dados de calibracao da serie 2D aberta (para o painel de calibrar medidas) */
export interface InfoCalibracao2d {
  serie: string
  calibracao: Calibracao | null
  /** o curador confirmou a escala? null = nao se sabe */
  confirmada?: boolean | null
  /** tamanho do pixel (mm) que o ARQUIVO informa, ou null se nao informa */
  pixelArquivoMm: number | null
  /** tomografia ou ressonancia: as imagens da serie sao cortes do mesmo exame */
  emCortes?: boolean
}

/**
 * Decide qual serie abrir:
 * - se `serie` veio preenchida, usa ela;
 * - senao, lista as series do estudo. Com uma so, e ela. Com mais de uma (imagem de
 *   localizacao, serie gerada pela Estacao), o servidor diz qual e a da `imagem`
 *   (orthanc_reference_id); se ele nao responde, e erro: abrir a primeira mostraria
 *   outra serie sem ninguem saber (RDX-327);
 * - sem `imagem`, ou se o cadastro nao sabe a serie, a primeira COM cortes (se nenhuma
 *   informar a contagem, a primeira da lista).
 * Lanca 'sem-serie' se o estudo nao tiver nenhuma serie.
 */
export async function resolverSerie(estudo: string, serie?: string | null, imagem?: number | null): Promise<string> {
  if (serie) return serie
  const series = await listarSeries(estudo)
  const comCortes = series.filter((s) => s.cortes > 0)
  const candidatas = comCortes.length ? comCortes : series
  if (imagem && candidatas.length > 1) {
    const uid = await serieDaImagem(imagem)
    if (candidatas.some((s) => s.uid === uid)) return uid!
  }
  const escolhida = candidatas[0]
  if (!escolhida?.uid) throw new Error('sem-serie')
  return escolhida.uid
}

async function serieDaImagem(imagem: number): Promise<string | null> {
  const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/visualizador/serie/${imagem}`, { credentials: 'include' }).catch(() => null)
  if (!r?.ok) throw new Error(r && [401, 403, 404].includes(r.status) ? 'sem-permissao' : 'falha-dicomweb')
  return (await r.json()).series_instance_uid ?? null
}

/**
 * Monta a pilha de cortes (imageIds) de uma serie 2D, descobrindo a serie se
 * preciso. Lanca 'sem-imagens' se a serie escolhida nao tiver nenhum corte.
 *
 * METROLOGIA (igual a Estacao, BUG-02): aplica a calibracao do curador
 * (mm_por_pixel) nos metadados ANTES de montar - assim as medidas (regua,
 * angulo) ja saem na escala fisica certa. Sem calibracao, cai na escala que o
 * proprio arquivo informar.
 */
export async function carregarPilha2d(
  estudo: string,
  serie?: string | null,
  aoInfo?: (info: InfoCalibracao2d) => void,
  imagem?: number | null,
): Promise<string[]> {
  // o motor precisa estar ligado ANTES de receber os metadados (como na Estacao):
  // senao a primeira imagem aberta na pagina saia preta e a regua, sem valor
  await iniciarMotor()
  const uid = await resolverSerie(estudo, serie, imagem)
  const { calibracao, confirmada } = await buscarEscala(uid)
  let pixelArquivoMm: number | null = null
  let emCortes = false
  const ids = await carregarSerie(estudo, uid, calibracao?.mm_por_pixel ?? null, (px, modalidade) => { pixelArquivoMm = px; emCortes = ehDeCortes(modalidade) })
  aoInfo?.({ serie: uid, calibracao, pixelArquivoMm, confirmada, emCortes })
  if (!ids.length) throw new Error('sem-imagens')
  return ids
}
