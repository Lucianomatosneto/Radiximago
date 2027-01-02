// Cabecalho do pedido de cada corte DICOMweb (14/12/2026): pede JPEG-LS
// lossless para carregar mais rapido, mantendo o formato atual como alternativa.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCEPT_CORTE_COMPRIMIDO, JPEGLS_LOSSLESS, cabecalhosCorte } from '../../../../frontend/src/lib/estacao/cabecalhos'

describe('cabecalhosCorte: pede compressao lossless com formato atual de reserva', () => {
  it('prefere JPEG-LS lossless (pixels identicos ao original)', () => {
    expect(JPEGLS_LOSSLESS).toBe('1.2.840.10008.1.2.4.80')
    expect(ACCEPT_CORTE_COMPRIMIDO).toContain(`transfer-syntax=${JPEGLS_LOSSLESS}`)
    expect(ACCEPT_CORTE_COMPRIMIDO.indexOf('image/x-jls')).toBeLessThan(
      ACCEPT_CORTE_COMPRIMIDO.indexOf('application/octet-stream'),
    )
  })
  it('mantem o formato de hoje (octet-stream, qualquer sintaxe) como alternativa — nunca quebra', () => {
    expect(ACCEPT_CORTE_COMPRIMIDO).toContain('application/octet-stream')
    expect(ACCEPT_CORTE_COMPRIMIDO).toContain('transfer-syntax=*')
  })
  it('cabecalhosCorte devolve o Accept pronto para o beforeSend', () => {
    expect(cabecalhosCorte()).toEqual({ Accept: ACCEPT_CORTE_COMPRIMIDO })
  })
  // RDX-109: a portaria so poe etiqueta no corte pedido com ESTE Accept. Se um mudar
  // sem o outro, recarregar volta a baixar a tomografia inteira, sem erro nenhum
  it('a portaria das imagens reconhece este pedido', () => {
    const portaria = readFileSync(path.resolve(__dirname, '../../../../orthanc/cors-proxy.conf.template'), 'utf8')
    const regra = /map \$http_accept \$radix_formato \{[^}]*'~(\^.*\$)' "a";/.exec(portaria)![1]
    expect(new RegExp(regra).test(ACCEPT_CORTE_COMPRIMIDO)).toBe(true)
  })
})
