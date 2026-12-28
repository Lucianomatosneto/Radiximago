// @vitest-environment jsdom
// Ponto 22 do relatorio de auditoria (29/11/2026): o identificador RADIX
// aparece inteiro no OHIF ("Patient") e tem botao de copiar o valor exato.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { soltarObservadores } from './apoio/ohif'

const SCRIPT = readFileSync(resolve(__dirname, '../../../../ohif/app-config.template.js'), 'utf8')
const ID = 'RADIX-0A1B2C3D4E5F60718293'

afterEach(() => {
  soltarObservadores()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

function montar() {
  document.body.innerHTML = `
    <div class="max-w-24 truncate" style="max-width:96px;overflow:hidden;text-overflow:ellipsis">
      <span class="truncate" style="max-width:60px;overflow:hidden;text-overflow:ellipsis">${ID}</span>
    </div>
    <p>RADIX-ate-aqui nao e um identificador</p>`
  const escrever = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: escrever }, configurable: true })
  vi.useFakeTimers()
  // eslint-disable-next-line no-new-func
  new Function(SCRIPT)()
  vi.advanceTimersByTime(2000)
  return { escrever }
}

describe('identificador Radix no OHIF', () => {
  it('mostra o identificador inteiro (sem reticencias) e com titulo', () => {
    montar()
    const el = screen.getByText(ID)
    expect(el.style.maxWidth).toBe('none')
    expect(el.style.textOverflow).toBe('clip')
    expect((el.parentElement as HTMLElement).style.maxWidth).toBe('none')
    expect(el.title).toBe(ID)
  })

  it('o botao copia exatamente o valor, prefixo incluido', async () => {
    const { escrever } = montar()
    const botao = screen.getByRole('button', { name: `Copiar o identificador ${ID}` })
    fireEvent.click(botao)
    expect(escrever).toHaveBeenCalledWith(ID)
    await Promise.resolve()
    expect(botao.textContent).toBe('Copiado ✓')
  })

  it('so um botao por identificador e nada em textos que nao sao o identificador', () => {
    montar()
    vi.advanceTimersByTime(2000)
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
