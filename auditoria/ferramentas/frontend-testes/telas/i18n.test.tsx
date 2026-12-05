// IDIOMA DA PAGINA (Fase 3b): frontend/src/i18n/config.ts e request.ts.
// Ordem de escolha: 1) o idioma que a pessoa escolheu no seletor (cookie);
// 2) o idioma do navegador (cabecalho Accept-Language); 3) portugues.
// Cada caso confere o idioma escolhido e que as mensagens carregadas sao as
// desse idioma. Simulados: os cookies e cabecalhos da visita (next/headers).
import { afterEach, describe, expect, it, vi } from 'vitest'
import pt from '../../../../frontend/messages/pt.json'
import en from '../../../../frontend/messages/en.json'
import es from '../../../../frontend/messages/es.json'
import { COOKIE_IDIOMA, IDIOMAS_SUPORTADOS, IDIOMA_PADRAO, ehIdiomaSuportado } from '../../../../frontend/src/i18n/config'

const visita = vi.hoisted(() => ({ cookie: undefined as string | undefined, aceita: null as string | null }))
// getRequestConfig so embrulha a funcao para o Next; aqui devolve a propria funcao.
// (caminhos do pacote do frontend: e de la que request.ts os importa)
vi.mock('../../../../frontend/node_modules/next-intl/dist/esm/development/server.react-client.js', () => ({ getRequestConfig: (f: unknown) => f }))
vi.mock('../../../../frontend/node_modules/next-intl/dist/esm/production/server.react-client.js', () => ({ getRequestConfig: (f: unknown) => f }))
vi.mock('../../../../frontend/node_modules/next/headers.js', () => ({
  cookies: async () => ({ get: (nome: string) => (nome === 'idioma' && visita.cookie !== undefined ? { value: visita.cookie } : undefined) }),
  headers: async () => ({ get: (nome: string) => (nome === 'accept-language' ? visita.aceita : null) }),
}))

async function idiomaDaVisita(cookie: string | undefined, aceita: string | null) {
  visita.cookie = cookie
  visita.aceita = aceita
  const { default: configurar } = await import('../../../../frontend/src/i18n/request')
  return (configurar as unknown as () => Promise<{ locale: string; messages: { Login: { entrar: string } } }>)()
}

afterEach(() => vi.resetModules())

describe('idiomas oferecidos', () => {
  it('portugues, ingles e espanhol; padrao portugues; nome do cookie', () => {
    expect([...IDIOMAS_SUPORTADOS]).toEqual(['pt', 'en', 'es'])
    expect(IDIOMA_PADRAO).toBe('pt')
    expect(COOKIE_IDIOMA).toBe('idioma')
  })

  it.each([
    ['pt', true],
    ['en', true],
    ['es', true],
    ['fr', false],
    ['', false],
    [undefined, false],
    [null, false],
  ])('"%s" e suportado? %s', (valor, esperado) => {
    expect(ehIdiomaSuportado(valor as string)).toBe(esperado)
  })
})

describe('qual idioma a pagina usa', () => {
  it.each([
    ['escolha no seletor vale mais que o navegador', 'en', 'pt-BR,pt;q=0.9', 'en'],
    ['cookie com idioma que nao existe: segue o navegador', 'fr', 'en-US,en;q=0.9', 'en'],
    ['navegador em ingles', undefined, 'en-GB', 'en'],
    ['navegador em portugues do Brasil', undefined, 'pt-BR;q=1', 'pt'],
    ['navegador em espanhol', undefined, 'es-ES,es;q=0.9', 'es'],
    ['primeiro idioma do navegador nao existe: usa o seguinte', undefined, 'fr-FR, EN;q=0.8', 'en'],
    ['nenhum idioma do navegador existe: portugues', undefined, 'de-DE,fr;q=0.5', 'pt'],
    ['navegador sem preferencia: portugues', undefined, null, 'pt'],
  ])('%s', async (_caso, cookie, aceita, esperado) => {
    const config = await idiomaDaVisita(cookie, aceita)
    expect(config.locale).toBe(esperado)
    const esperadas = { pt, en, es }[esperado as 'pt' | 'en' | 'es']
    expect(config.messages.Login.entrar).toBe(esperadas.Login.entrar)
  })
})

// Espanhol (Documento Mestre, Parte 9): mesmas chaves do portugues, mesmas
// variaveis em cada texto e, se faltar alguma traducao no futuro, o texto
// em portugues aparece no lugar (a tela nao quebra).
type Arvore = { [k: string]: string | Arvore }
function folhas(o: Arvore, p = ''): [string, string][] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v] as [string, string]] : folhas(v, p + k + '.')))
}
const VARIAVEL = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*,/g
function variaveis(texto: string) {
  const simples = [...texto.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g)].map((m) => m[1])
  const icu = [...texto.matchAll(VARIAVEL)].map((m) => m[1])
  return new Set([...simples, ...icu].filter((v) => v !== 'temporal' && v !== 'decíduo'))
}

describe('traducao para o espanhol', () => {
  const ptF = new Map(folhas(pt as Arvore))
  const esF = new Map(folhas(es as Arvore))

  it('tem todas as chaves do portugues e nenhuma a mais', () => {
    expect([...ptF.keys()].filter((k) => !esF.has(k))).toEqual([])
    expect([...esF.keys()].filter((k) => !ptF.has(k))).toEqual([])
  })

  it('cada texto usa as mesmas variaveis do portugues', () => {
    const diferentes = [...esF].filter(([k, v]) => {
      const a = [...variaveis(ptF.get(k) ?? '')].sort().join()
      const b = [...variaveis(v)].sort().join()
      return a !== b
    })
    expect(diferentes.map(([k]) => k)).toEqual([])
  })

  it('o seletor oferece PT, EN e ES', () => {
    expect(pt.SeletorIdioma).toMatchObject({ pt: 'PT', en: 'EN', es: 'ES' })
    expect(es.SeletorIdioma).toMatchObject({ pt: 'PT', en: 'EN', es: 'ES' })
  })

  it('texto ainda sem traducao aparece em portugues', async () => {
    const config = await idiomaDaVisita('es', null)
    expect(config.locale).toBe('es')
    expect((config.messages as unknown as Arvore).Login).toMatchObject({ entrar: es.Login.entrar })
    // mesclagem: todas as secoes do portugues existem na versao em espanhol carregada
    expect(Object.keys(config.messages).sort()).toEqual(Object.keys(pt).sort())
  })
})

describe('etiqueta de data e numero por idioma', async () => {
  const { etiquetaIdioma, langHtml } = await import('../../../../frontend/src/lib/idioma')
  it.each([
    ['pt', 'pt-BR', 'pt-BR'],
    ['en', 'en-US', 'en'],
    ['es', 'es-ES', 'es'],
    ['fr', 'pt-BR', 'pt-BR'],
    [null, 'pt-BR', 'pt-BR'],
  ])('%s -> %s (lang %s)', (idioma, etiqueta, lang) => {
    expect(etiquetaIdioma(idioma)).toBe(etiqueta)
    expect(langHtml(idioma)).toBe(lang)
  })
})
