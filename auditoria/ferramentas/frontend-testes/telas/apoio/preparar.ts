// O jsdom (navegador simulado) nao tem algumas pecas que as telas usam so
// para EFEITO VISUAL (rolar ate um item, saber se a miniatura esta visivel,
// tema claro/escuro, tela cheia). Aqui elas viram versoes "que nao fazem nada",
// iguais em todos os testes de telas. Nada disso muda regra de negocio.
// Roda antes de cada arquivo de teste (setupFiles do vitest.config.ts);
// nos testes que nao sao de tela (ambiente node) nao faz nada.
import { afterEach, expect, vi } from 'vitest'
import { configure } from '@testing-library/react'
import { textosFaltando } from './textosFaltando'
import { esquecerSessao } from '../../../../../frontend/src/lib/sessao'

// No CI (2 nucleos rodando a suite inteira) o padrao de 1000ms do
// findBy*/waitFor* estourava sob carga e derrubava testes corretos "de vez em
// quando" (ex.: grupos/link de convite). 4000ms da folga; o caso que passa
// resolve em poucos ms, entao nao deixa a suite mais lenta.
configure({ asyncUtilTimeout: 4000 })

// cada teste e "uma pagina nova": a resposta de sessao que as telas guardam por
// 2 segundos (D-8, 07/12/2026) nao pode passar de um teste para o seguinte
afterEach(() => esquecerSessao())

// toda tela montada com montarTela: nenhuma chave de traducao pode faltar
afterEach(() => {
  const faltando = textosFaltando.splice(0)
  expect(faltando, 'chaves que faltam em frontend/messages/pt.json').toEqual([])
})

if (typeof window !== 'undefined') {
  // rolar a pagina / ate um elemento
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo // rolar dentro de uma caixa

  // tema do sistema (ThemeToggle): sempre "escuro", sem mudar
  window.matchMedia = vi.fn((consulta: string) => ({
    matches: false,
    media: consulta,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia

  // "esta visivel?" (miniaturas carregam so quando aparecem): nunca dispara,
  // entao as miniaturas NAO pedem imagens ao servidor nos testes de telas
  class ObservadorParado {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  window.IntersectionObserver = ObservadorParado as unknown as typeof IntersectionObserver
  window.ResizeObserver = ObservadorParado as unknown as typeof ResizeObserver

  // tela cheia: o navegador simulado "recusa" (as telas ja tratam isso)
  document.documentElement.requestFullscreen = vi.fn(() => Promise.reject(new Error('sem tela cheia no teste')))
}
