// Cabecalho HTTP do pedido de cada corte (frame) DICOMweb. Fica num modulo
// puro, sem o Cornerstone, para poder ser testado sozinho (DRY / SoC).
//
// CARREGAR MAIS RAPIDO (14/12/2026): pedir os cortes COMPRIMIDOS sem perda.
// JPEG-LS lossless (UID 1.2.840.10008.1.2.4.80) devolve pixels IDENTICOS ao
// original (nao e "baixa resolucao"): seguro para medicao. O Orthanc comprime
// na hora e manda menos bytes pelo tunel => carrega mais rapido. A 2a opcao
// (octet-stream, transfer-syntax=*) e o formato de hoje, sem compressao: se o
// Orthanc NAO souber comprimir, cai nela e nada muda (nunca quebra). O visor
// decodifica pelo que o servidor DEVOLVE, nao pelo que pedimos.

/** UID da sintaxe de transferencia JPEG-LS sem perda (lossless) */
export const JPEGLS_LOSSLESS = '1.2.840.10008.1.2.4.80'

/** Accept: pede JPEG-LS lossless, com o formato atual (sem compressao) como alternativa */
export const ACCEPT_CORTE_COMPRIMIDO =
  `multipart/related; type="image/x-jls"; transfer-syntax=${JPEGLS_LOSSLESS}, ` +
  'multipart/related; type="application/octet-stream"; transfer-syntax=*'

/** cabecalhos do pedido de cada corte (usado no beforeSend do dicom-image-loader) */
export function cabecalhosCorte(): Record<string, string> {
  return { Accept: ACCEPT_CORTE_COMPRIMIDO }
}
