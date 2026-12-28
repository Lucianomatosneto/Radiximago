// IDIOMA DA PAGINA (Fase 3b): frontend/src/i18n/config.ts e request.ts.
// Ordem de escolha: 1) o idioma que a pessoa escolheu no seletor (cookie);
// 2) o idioma do navegador (cabecalho Accept-Language); 3) portugues.
// Cada caso confere o idioma escolhido e que as mensagens carregadas sao as
// desse idioma. Simulados: os cookies e cabecalhos da visita (next/headers).
import { afterEach, describe, expect, it, vi } from 'vitest'
import pt from '../../../../frontend/messages/pt.json'
import en from '../../../../frontend/messages/en.json'
import es from '../../../../frontend/messages/es.json'
import fr from '../../../../frontend/messages/fr.json'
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
  it('portugues, ingles, espanhol e frances; padrao portugues; nome do cookie', () => {
    expect([...IDIOMAS_SUPORTADOS]).toEqual(['pt', 'en', 'es', 'fr'])
    expect(IDIOMA_PADRAO).toBe('pt')
    expect(COOKIE_IDIOMA).toBe('idioma')
  })

  it.each([
    ['pt', true],
    ['en', true],
    ['es', true],
    ['fr', true],
    ['de', false],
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
    ['cookie com idioma que nao existe: segue o navegador', 'de', 'en-US,en;q=0.9', 'en'],
    ['escolha do frances no seletor', 'fr', 'pt-BR,pt;q=0.9', 'fr'],
    ['navegador em ingles', undefined, 'en-GB', 'en'],
    ['navegador em portugues do Brasil', undefined, 'pt-BR;q=1', 'pt'],
    ['navegador em espanhol', undefined, 'es-ES,es;q=0.9', 'es'],
    ['navegador em frances', undefined, 'fr-FR,fr;q=0.9', 'fr'],
    ['primeiro idioma do navegador nao existe: usa o seguinte', undefined, 'de-DE, EN;q=0.8', 'en'],
    ['nenhum idioma do navegador existe: portugues', undefined, 'de-DE,it;q=0.5', 'pt'],
    ['navegador sem preferencia: portugues', undefined, null, 'pt'],
  ])('%s', async (_caso, cookie, aceita, esperado) => {
    const config = await idiomaDaVisita(cookie, aceita)
    expect(config.locale).toBe(esperado)
    const esperadas = { pt, en, es, fr }[esperado as 'pt' | 'en' | 'es' | 'fr']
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
  // "{nome}" e variavel; "other {Envoyer}" e o texto de uma opcao do plural/select
  const simples = [...texto.matchAll(/(?<!(?:=\d+|zero|one|two|few|many|other|sim)\s*)\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g)].map((m) => m[1])
  const icu = [...texto.matchAll(VARIAVEL)].map((m) => m[1])
  return new Set([...simples, ...icu].filter((v) => v !== 'temporal' && v !== 'decíduo'))
}

// Espanhol e frances (DeCS F5b, 07/12/2026): as mesmas conferencias.
describe.each([
  ['espanhol', 'es', es],
  ['frances', 'fr', fr],
] as const)('traducao para o %s', (_nome, codigo, mensagens) => {
  const ptF = new Map(folhas(pt as Arvore))
  const trF = new Map(folhas(mensagens as unknown as Arvore))

  it('tem todas as chaves do portugues e nenhuma a mais', () => {
    expect([...ptF.keys()].filter((k) => !trF.has(k))).toEqual([])
    expect([...trF.keys()].filter((k) => !ptF.has(k))).toEqual([])
  })

  it('cada texto usa as mesmas variaveis do portugues', () => {
    const diferentes = [...trF].filter(([k, v]) => {
      const a = [...variaveis(ptF.get(k) ?? '')].sort().join()
      const b = [...variaveis(v)].sort().join()
      return a !== b
    })
    expect(diferentes.map(([k]) => k)).toEqual([])
  })

  it('o seletor oferece PT, EN, ES e FR', () => {
    expect(pt.SeletorIdioma).toMatchObject({ pt: 'PT', en: 'EN', es: 'ES', fr: 'FR' })
    expect(mensagens.SeletorIdioma).toMatchObject({ pt: 'PT', en: 'EN', es: 'ES', fr: 'FR' })
  })

  it('texto ainda sem traducao aparece em portugues', async () => {
    const config = await idiomaDaVisita(codigo, null)
    expect(config.locale).toBe(codigo)
    expect((config.messages as unknown as Arvore).Login).toMatchObject({ entrar: mensagens.Login.entrar })
    // mesclagem: todas as secoes do portugues existem na versao carregada
    expect(Object.keys(config.messages).sort()).toEqual(Object.keys(pt).sort())
  })
})

describe('etiqueta de data e numero por idioma', async () => {
  const { etiquetaIdioma, langHtml } = await import('../../../../frontend/src/lib/idioma')
  it.each([
    ['pt', 'pt-BR', 'pt-BR'],
    ['en', 'en-US', 'en'],
    ['es', 'es-ES', 'es'],
    ['fr', 'fr-FR', 'fr'],
    ['de', 'pt-BR', 'pt-BR'],
    [null, 'pt-BR', 'pt-BR'],
  ])('%s -> %s (lang %s)', (idioma, etiqueta, lang) => {
    expect(etiquetaIdioma(idioma)).toBe(etiqueta)
    expect(langHtml(idioma)).toBe(lang)
  })
})

// RDX-188: no formato das mensagens, apostrofo colado na chave desliga a variavel: "Publicar"
// respondia "{nome} publicada no acervo", com as chaves
it('nenhuma mensagem tem apostrofo colado numa variavel', () => {
  const achadas: string[] = []
  const olhar = (o: object, caminho: string) => Object.entries(o).forEach(([k, v]) => {
    if (typeof v === 'object' && v) olhar(v, `${caminho}.${k}`)
    else if (/'[{}]/.test(String(v))) achadas.push(`${caminho}.${k}`)
  })
  for (const [idioma, textos] of Object.entries({ pt, en, es, fr })) olhar(textos, idioma)
  expect(achadas).toEqual([])
})
