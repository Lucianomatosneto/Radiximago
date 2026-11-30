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
