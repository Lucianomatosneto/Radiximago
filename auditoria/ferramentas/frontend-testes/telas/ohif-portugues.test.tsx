// @vitest-environment jsdom
// BUG-22 e BUG-31 (relatorio de 06/12/2026): textos do OHIF em portugues,
// "W/L" com o mesmo nome da Estacao, sem o dialogo "Track measurements" e
// a tecla Delete apagando a medida selecionada.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const SCRIPT = readFileSync(resolve(__dirname, '../../../../ohif/app-config.template.js'), 'utf8')

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  localStorage.clear()
  delete (window as unknown as { commandsManager?: unknown }).commandsManager
})

function montar(html: string) {
  document.body.innerHTML = html
  vi.useFakeTimers()
  // eslint-disable-next-line no-new-func
  new Function(SCRIPT)()
  vi.advanceTimersByTime(2000)
}

describe('OHIF em portugues', () => {
  it('idioma pt-BR, dialogo de acompanhar medidas desligado', () => {
    montar('<p>x</p>')
    expect(localStorage.getItem('i18nextLng')).toBe('pt-BR')
    expect((window as unknown as { config: { disableConfirmationPrompts: boolean } }).config.disableConfirmationPrompts).toBe(true)
  })

  it('nao troca o idioma que a pessoa ja escolheu', () => {
    localStorage.setItem('i18nextLng', 'es')
    montar('<p>x</p>')
    expect(localStorage.getItem('i18nextLng')).toBe('es')
  })

  it('troca os textos em ingles e o W/L; "No" e "Yes" so dentro de dialogo', () => {
    montar(`
      <span id="a">Delete measurement</span><span id="b">Add Label</span><span id="c">Patient</span>
      <span id="d">W: 255 L: 128</span><span id="e">No</span>
      <div role="dialog"><button id="f">No</button><button id="g">Yes</button><p id="h">Track measurements for this series?</p></div>`)
    const txt = (id: string) => document.getElementById(id)!.textContent
    expect([txt('a'), txt('b'), txt('c')]).toEqual(['Apagar medida', 'Adicionar rótulo', 'Paciente'])
    expect(txt('d')).toBe('Larg. 255 · Nív. 128')
    expect(txt('e')).toBe('No') // fora de dialogo: nao mexe
    expect([txt('f'), txt('g'), txt('h')]).toEqual(['Não', 'Sim', 'Acompanhar as medidas desta série?'])
  })

  it('Delete apaga a medida selecionada; digitando num campo, nao', () => {
    montar('<input id="campo" />')
    const rodar = vi.fn()
    ;(window as unknown as { commandsManager: unknown }).commandsManager = { runCommand: rodar }
    fireEvent.keyDown(document.body, { key: 'Delete' })
    expect(rodar).toHaveBeenCalledWith('deleteActiveAnnotation')
    // (o script e carregado de novo a cada teste deste arquivo: conta a partir daqui)
    const antes = rodar.mock.calls.length
    fireEvent.keyDown(document.getElementById('campo')!, { key: 'Delete' })
    expect(rodar.mock.calls.length).toBe(antes)
  })
})
