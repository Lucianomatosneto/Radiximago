// CONTEUDO DA AJUDA (29/11/2026 - relatorio, ponto 26): conferencias que
// pegam ajuda desatualizada ou quebrada antes de chegar ao usuario.
import { describe, expect, it } from 'vitest'
import { TOPICOS_AJUDA } from '../../../../frontend/src/lib/ajuda/conteudo'

const PERFIS = ['administrador', 'curador', 'professor', 'estudante', 'pesquisador', 'suporte']

describe('conteudo da ajuda', () => {
  it('ids unicos; pt e en com o mesmo numero de passos; perfis validos', () => {
    const ids = TOPICOS_AJUDA.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const t of TOPICOS_AJUDA) {
      expect(t.pt.passos.length, t.id).toBe(t.en.passos.length)
      expect(t.pt.titulo && t.en.titulo && t.pt.resumo && t.en.resumo, t.id).toBeTruthy()
      for (const p of t.perfis ?? []) expect(PERFIS, t.id).toContain(p)
    }
  })

  it('nao manda para a tela antiga de pranchas nem para o "+ Anotação" que saiu da imagem', () => {
    const texto = JSON.stringify(TOPICOS_AJUDA)
    expect(texto).not.toContain('+ Anotação')
    expect(texto).not.toMatch(/menu[^"]*"Pranchas recebidas"/)
    for (const t of TOPICOS_AJUDA) expect(t.link ?? '', t.id).not.toBe('/pranchas-recebidas')
  })

  it('documenta as mudancas de 29/11 (tomografia, Voltar, abas, ficha do achado)', () => {
    const porId = Object.fromEntries(TOPICOS_AJUDA.map((t) => [t.id, t]))
    expect(porId.tomografia.pt.titulo).toBe('Tomografia: planos, espessura e janelas')
    expect(porId.navegar.pt.passos.join(' ')).toContain('"Voltar"')
    expect(porId.compartilhadasComigo.pt.passos.join(' ')).toContain('aba "Pranchas"')
    expect(porId.marcacoesCurador.pt.passos.join(' ')).toContain('O "?"')
    expect(porId.curadoria.pt.passos[0]).toContain('Qual modalidade você quer curar agora?')
  })
})
