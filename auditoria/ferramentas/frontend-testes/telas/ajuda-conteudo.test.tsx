// CONTEUDO DA AJUDA (29/11/2026 - relatorio, ponto 26): conferencias que
// pegam ajuda desatualizada ou quebrada antes de chegar ao usuario.
import { describe, expect, it } from 'vitest'
import { TOPICOS_AJUDA } from '../../../../frontend/src/lib/ajuda/conteudo'
import { AJUDA_ES } from '../../../../frontend/src/lib/ajuda/conteudoEs'
import { AJUDA_FR } from '../../../../frontend/src/lib/ajuda/conteudoFr'
import { buscarAjuda } from '../../../../frontend/src/lib/ajuda/busca'
import { ACOES_ES, ACOES_FR, ENTIDADES_ES, ENTIDADES_FR, GRUPOS_ACOES, GRUPOS_ES, GRUPOS_FR, rotuloAcao, rotuloEntidade, rotuloGrupo, rotuloItem, ipLegivel } from '../../../../frontend/src/lib/acoesAuditoria'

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

// ESPANHOL (05/12/2026, Documento Mestre 9): a ajuda e os nomes das acoes da
// auditoria tambem em espanhol; o que faltar aparece em portugues.
describe('ajuda e auditoria em espanhol', () => {
  it('todo topico tem a versao em espanhol (titulo, resumo, passos e palavras)', () => {
    for (const t of TOPICOS_AJUDA) {
      const es = AJUDA_ES[t.id]
      expect(es, t.id).toBeTruthy()
      expect(es.titulo && es.resumo && es.palavras && es.passos.length > 0, t.id).toBeTruthy()
      expect(Boolean(es.dica), t.id).toBe(Boolean(t.pt.dica))
    }
    expect(Object.keys(AJUDA_ES).sort()).toEqual(TOPICOS_AJUDA.map((t) => t.id).sort())
  })

  it('a busca acha em espanhol e cai no portugues quando falta a traducao', () => {
    const comEs = TOPICOS_AJUDA.map((t) => ({ ...t, es: AJUDA_ES[t.id] }))
    expect(buscarAjuda(comEs, 'olvidé contraseña', 'es')[0].id).toBe('senha')
    const semEs = TOPICOS_AJUDA.map((t) => ({ ...t, es: undefined }))
    expect(buscarAjuda(semEs, 'esqueci senha', 'es')[0].id).toBe('senha')
  })

  it('toda acao, grupo e entidade da auditoria tem nome em espanhol', () => {
    for (const g of GRUPOS_ACOES) {
      expect(GRUPOS_ES[g.chave], g.chave).toBeTruthy()
      expect(rotuloGrupo(g, 'es')).toBe(GRUPOS_ES[g.chave])
      expect(rotuloGrupo(g, 'en')).toBe(g.en)
      expect(rotuloGrupo(g, 'pt')).toBe(g.pt)
      for (const i of g.itens) {
        expect(ACOES_ES[i.valor], i.valor).toBeTruthy()
        expect(rotuloItem(i, 'es')).toBe(ACOES_ES[i.valor])
      }
    }
    expect(rotuloAcao('login', 'es')).toBe('Inicio de sesión')
    expect(rotuloAcao('acao_desconhecida_x', 'es')).toBe('Acao desconhecida x')
    expect(rotuloEntidade('curation', 7, 'es')).toBe('Ficha n.º 7')
    expect(rotuloEntidade('user', null, 'es')).toBe(ENTIDADES_ES.user)
    expect(rotuloEntidade('curation', 7, 'pt')).toBe('Ficha nº 7')
    expect(ipLegivel('172.18.0.1', 'es')).toContain('red interna de Docker')
  })
})

// FRANCES (07/12/2026, DeCS F5b): as mesmas conferencias do espanhol.
describe('ajuda e auditoria em frances', () => {
  it('todo topico tem a versao em frances, com o mesmo numero de passos', () => {
    for (const t of TOPICOS_AJUDA) {
      const fr = AJUDA_FR[t.id]
      expect(fr, t.id).toBeTruthy()
      expect(fr.titulo && fr.resumo && fr.palavras && fr.passos.length > 0, t.id).toBeTruthy()
      expect(fr.passos.length, t.id).toBe(t.pt.passos.length)
      expect(Boolean(fr.dica), t.id).toBe(Boolean(t.pt.dica))
    }
    expect(Object.keys(AJUDA_FR).sort()).toEqual(TOPICOS_AJUDA.map((t) => t.id).sort())
  })

  it('a busca acha em frances', () => {
    const comFr = TOPICOS_AJUDA.map((t) => ({ ...t, fr: AJUDA_FR[t.id] }))
    expect(buscarAjuda(comFr, 'mot de passe oublié', 'fr')[0].id).toBe('senha')
    expect(buscarAjuda(comFr, 'supprimer une annotation', 'fr')[0].id).toBe('apagarAnotacao')
  })

  it('toda acao, grupo e entidade da auditoria tem nome em frances', () => {
    for (const g of GRUPOS_ACOES) {
      expect(GRUPOS_FR[g.chave], g.chave).toBeTruthy()
      expect(rotuloGrupo(g, 'fr')).toBe(GRUPOS_FR[g.chave])
      for (const i of g.itens) {
        expect(ACOES_FR[i.valor], i.valor).toBeTruthy()
        expect(rotuloItem(i, 'fr')).toBe(ACOES_FR[i.valor])
      }
    }
    expect(Object.keys(ENTIDADES_FR).sort()).toEqual(Object.keys(ENTIDADES_ES).sort())
    expect(rotuloAcao('login', 'fr')).toBe('Connexion')
    expect(rotuloEntidade('curation', 7, 'fr')).toBe('Fiche n° 7')
    expect(ipLegivel('172.18.0.1', 'fr')).toContain('réseau interne Docker')
  })
})
