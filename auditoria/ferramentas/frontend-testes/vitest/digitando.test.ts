// @vitest-environment jsdom
// RDX-112 e RDX-113: quando os atalhos calam, e o contorno de uma imagem colorida.
import { expect, it } from 'vitest'
import { devolverSetas, digitando, janelaPorCima } from '../../../../frontend/src/lib/digitando'
import { soABorda } from '../../../../frontend/src/lib/pinturaAlgoritmos'

const campo = (tipo: string) => Object.assign(document.createElement('input'), { type: tipo })

it('só campo de texto cala os atalhos', () => {
  for (const tipo of ['text', 'number', 'search', 'email']) expect(digitando(campo(tipo)), tipo).toBe(true)
  for (const tipo of ['range', 'checkbox', 'radio', 'color']) expect(digitando(campo(tipo)), tipo).toBe(false)
  expect(digitando(document.createElement('textarea'))).toBe(true)
  expect(digitando(document.createElement('select'))).toBe(true)
  expect(digitando(document.createElement('button'))).toBe(false)
  expect(digitando(null)).toBe(false)
  expect(digitando(window)).toBe(false)
})

it('o controle deslizante devolve o foco depois do mouse; o campo de texto, não', () => {
  const [barra, texto] = [campo('range'), campo('text')]
  document.body.append(barra, texto)
  barra.focus()
  devolverSetas(barra)
  expect(document.activeElement).toBe(document.body)
  texto.focus()
  devolverSetas(texto)
  expect(document.activeElement).toBe(texto)
})

it('só a borda: o miolo some e a borda fica opaca, com a cor', () => {
  const [w, h] = [6, 6]
  const p = new Uint8ClampedArray(w * h * 4)
  for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) p.set([200, 10, 20, 110], (y * w + x) * 4)
  soABorda(p, w, h)
  const alfa = (x: number, y: number) => p[(y * w + x) * 4 + 3]
  expect([alfa(1, 1), alfa(4, 2), alfa(2, 2), alfa(3, 3), alfa(0, 0)]).toEqual([255, 255, 0, 0, 0])
  expect(p[(1 * w + 1) * 4]).toBe(200)
})

it('janela por cima: a não modal (aula guiada) e a que contém a tela não contam', () => {
  const tela = document.createElement('div')
  const janela = document.body.appendChild(document.createElement('div'))
  janela.setAttribute('role', 'dialog')
  expect(janelaPorCima(tela)).toBe(true)
  janela.setAttribute('aria-modal', 'false')
  expect(janelaPorCima(tela)).toBe(false)
  janela.setAttribute('aria-modal', 'true')
  janela.append(tela)
  expect(janelaPorCima(tela)).toBe(false)
  janela.remove()
})
