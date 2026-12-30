// RDX-090: das 21h à meia-noite de Brasília, `toISOString()` já dá o dia seguinte.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { diaDeHoje } from '../../../../frontend/src/lib/diaDeHoje'

const FUSO = process.env.TZ
afterEach(() => {
  if (FUSO === undefined) delete process.env.TZ
  else process.env.TZ = FUSO
})

it.each([
  ['America/Sao_Paulo', '2026-12-30T01:30:00Z', '2026-12-29'], // 22h30 do dia 29
  ['America/Sao_Paulo', '2026-12-30T03:00:00Z', '2026-12-30'], // meia-noite
  ['UTC', '2026-01-05T12:00:00Z', '2026-01-05'],
])('em %s, %s é o dia %s', (fuso, instante, dia) => {
  process.env.TZ = fuso
  expect(diaDeHoje(new Date(instante))).toBe(dia)
})

it('o limite da data de nascimento usa o dia da pessoa', () => {
  const tela = readFileSync(join(__dirname, '../../../../frontend/src/components/envios/DadosPaciente.tsx'), 'utf-8')
  expect(tela).toContain('const hoje = diaDeHoje()')
  expect(tela).not.toContain('toISOString')
})
