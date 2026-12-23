// @vitest-environment jsdom
//
// RDX-082 (23/12/2026): os textos com data e hora saiam no fuso do servidor
// (UTC), 3 horas adiantados no Brasil. Aqui o HTML e montado "no servidor" em
// UTC e depois assumido pelo navegador em outro fuso, como na publicacao.
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { NextIntlClientProvider, useFormatter, useTranslations } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import mensagens from '../../../../frontend/messages/pt.json'
import FusoDoNavegador from '../../../../frontend/src/components/FusoDoNavegador'

const MEIO_DIA_E_ONZE = new Date('2026-12-23T15:11:00Z') // 12:11 em Brasilia
function Textos() {
  const t = useTranslations('Segmentacao')
  const f = useFormatter()
  return <p>{t('salvamento.salvoAs', { hora: MEIO_DIA_E_ONZE })} | {f.dateTime(MEIO_DIA_E_ONZE, { timeStyle: 'short' })}</p>
}
const pagina = () => (
  <NextIntlClientProvider locale="pt" messages={mensagens} timeZone="UTC">
    <FusoDoNavegador><Textos /></FusoDoNavegador>
  </NextIntlClientProvider>
)
// avisa o React de que aqui e teste (sem isto ele reclama do act)
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => vi.restoreAllMocks())

it.each([['America/Sao_Paulo', '12:11'], ['Asia/Tokyo', '00:11'], ['UTC', '15:11'], ['Etc/Unknown', '15:11'], ['', '15:11']])('navegador em %s: %s, sem erro de montagem', async (fuso, hora) => {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...original.call(this), timeZone: fuso }
  })
  const erros = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const raiz = document.createElement('div')
  raiz.innerHTML = renderToString(pagina())
  expect(raiz.textContent).toBe('Salvo às 15:11 | 15:11') // o servidor nao sabe o fuso
  const falhas: unknown[] = []
  let tela: ReturnType<typeof hydrateRoot>
  await act(async () => { tela = hydrateRoot(raiz, pagina(), { onRecoverableError: (e) => falhas.push(e) }) })
  expect(raiz.textContent).toBe(`Salvo às ${hora} | ${hora}`)
  expect(falhas).toEqual([])
  expect(erros).not.toHaveBeenCalled()
  await act(async () => tela.unmount())
})
