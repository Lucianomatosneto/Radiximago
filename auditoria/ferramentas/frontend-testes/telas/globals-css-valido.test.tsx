// 30/11/2026: a fusao dos PRs deixou o globals.css com um bloco sem fechar
// (".rotulo-passo {" sem "}") e o Next.js parou de compilar. Os testes de
// tela nao leem o CSS, entao este confere que o arquivo e CSS valido.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import { expect, it } from 'vitest'

it('globals.css e CSS valido (todo bloco aberto e fechado)', () => {
  const css = readFileSync(resolve(__dirname, '../../../../frontend/src/app/globals.css'), 'utf8')
  expect(() => postcss.parse(css)).not.toThrow()
})

// 30/11/2026: a capsula de vidro dos botoes azuis (#195) dava
// "position: relative" ao link escondido "Pular para o conteudo" (sr-only,
// azul), que passava a ocupar ~26 px no topo de TODAS as telas
it('o vidro dos botoes azuis nao vale para elementos so de leitor de tela', () => {
  const css = readFileSync(resolve(__dirname, '../../../../frontend/src/app/globals.css'), 'utf8')
  const regra = postcss.parse(css).nodes.find(
    (n) => n.type === 'rule' && (n as postcss.Rule).selector.includes('a.bg-brand') && (n as postcss.Rule).toString().includes('position: relative'),
  ) as postcss.Rule
  expect(regra).toBeTruthy()
  for (const sel of regra.selectors.filter((s) => s.includes('bg-brand'))) expect(sel).toContain(':not(.sr-only)')
})
