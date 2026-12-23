// RDX-083: a versao mostrada na Estacao vem da publicacao, e nao de um texto fixo.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { lerVersao } from '../../../../frontend/src/lib/versao'

const raiz = path.resolve(__dirname, '../../../..')
const ler = (arquivo: string) => readFileSync(path.join(raiz, arquivo), 'utf8')

it.each([
  ['producao194@096e7a78', 'v194 · 096e7a78'],
  ['producao194@096e7a78+', 'v194 · 096e7a78+'], // codigo alterado a mao
  ['redesign-ui@096e7a78', 'redesign-ui · 096e7a78'],
  ['HEAD@096e7a78', 'HEAD · 096e7a78'],
  ['', null],
  [undefined, null],
  ['producao194', null], // sem o codigo nao da para confirmar
  ['@', null],
])('%s: %s', (bruta, esperado) => expect(lerVersao(bruta)).toBe(esperado))

// o caminho inteiro: se uma ponta mudar de nome, a tela deixa de saber a versao
it('o script passa a versão ao Docker, e o Docker à compilação das telas', () => {
  expect(ler('scripts/tunel-ligar.ps1')).toMatch(/\$env:RADIX_VERSAO = "\$ramo@\$codigo"[\s\S]*docker compose/)
  for (const arquivo of ['docker-compose.tunel.yml', 'docker-compose.prod.yml']) expect(ler(arquivo)).toContain('NEXT_PUBLIC_RADIX_VERSAO: ${RADIX_VERSAO:-}')
  const docker = ler('frontend/Dockerfile.prod')
  expect(docker).toMatch(/ARG NEXT_PUBLIC_RADIX_VERSAO[\s\S]*ENV NEXT_PUBLIC_RADIX_VERSAO=\$NEXT_PUBLIC_RADIX_VERSAO[\s\S]*npm run build/)
  expect(ler('scripts/atualizar.ps1')).toContain('tunel-ligar.ps1')
})
