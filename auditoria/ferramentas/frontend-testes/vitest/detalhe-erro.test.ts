// A tela do "salvar aula" mostrava sempre a mensagem generica e escondia o
// motivo real. detalheErro() le o detalhe do servidor: texto (erros comuns) OU
// lista de {msg} (validacao 422 do FastAPI). 08/12/2026.
import { describe, expect, it } from 'vitest'
import { detalheErro } from '../../../../frontend/src/lib/detalheErro'

const GENERICA = 'Não foi possível salvar. Tente de novo.'

describe('detalheErro', () => {
  it('usa o texto quando o detalhe é um texto', () => {
    expect(detalheErro({ detail: 'Série não encontrada.' }, GENERICA)).toBe('Série não encontrada.')
  })

  it('junta as mensagens quando o detalhe é a lista de validação (422)', () => {
    const corpo = {
      detail: [
        { loc: ['body', 'passos', 0, 'raio_mm'], msg: 'Input should be less than or equal to 150', type: 'less_than_equal' },
        { loc: ['body', 'passos', 0, 'resposta'], msg: 'Field required', type: 'missing' },
      ],
    }
    expect(detalheErro(corpo, GENERICA)).toBe('Input should be less than or equal to 150 · Field required')
  })

  it('cai na mensagem genérica quando não há detalhe aproveitável', () => {
    expect(detalheErro({}, GENERICA)).toBe(GENERICA)
    expect(detalheErro(null, GENERICA)).toBe(GENERICA)
    expect(detalheErro({ detail: [] }, GENERICA)).toBe(GENERICA)
    expect(detalheErro({ detail: '   ' }, GENERICA)).toBe(GENERICA)
  })
})
