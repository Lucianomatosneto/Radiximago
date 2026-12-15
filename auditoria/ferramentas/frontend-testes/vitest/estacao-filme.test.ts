// @vitest-environment jsdom
//
// FILME DE IMPRESSAO (Grupo E, Fase 3): monta a grade escolhida num PNG.
// O canvas do navegador e trocado por um falso (jsdom nao desenha).
import { afterEach, expect, it, vi } from 'vitest'
import { comporFilmePng } from '../../../../frontend/src/lib/estacao/filme'

type Ctx = { fillStyle: string; fillRect: ReturnType<typeof vi.fn>; drawImage: ReturnType<typeof vi.fn> }

function canvasFalso(comCtx = true, comBlob = true): Ctx {
  const ctx: Ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
  // garante que os metodos existem no prototipo antes de espiona-los
  if (!HTMLCanvasElement.prototype.getContext) HTMLCanvasElement.prototype.getContext = (() => null) as never
  if (!HTMLCanvasElement.prototype.toBlob) HTMLCanvasElement.prototype.toBlob = (() => undefined) as never
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(comCtx ? (ctx as unknown as CanvasRenderingContext2D) : null)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
    cb(comBlob ? new Blob(['png'], { type: 'image/png' }) : null)
  })
  return ctx
}

function imagem(w = 100, h = 50) {
  const i = document.createElement('img')
  i.width = w
  i.height = h
  return i
}

afterEach(() => vi.restoreAllMocks())

it('compõe a grade do filme num PNG, uma imagem por quadro', async () => {
  const ctx = canvasFalso()
  const blob = await comporFilmePng([imagem(), imagem(), imagem()], 2, 2, 40)
  expect(blob.type).toBe('image/png')
  expect(ctx.fillRect).toHaveBeenCalled() // fundo preto
  expect(ctx.drawImage).toHaveBeenCalledTimes(3) // 3 imagens em 4 quadros
})

it('nunca desenha mais imagens que os quadros do layout', async () => {
  const ctx = canvasFalso()
  await comporFilmePng([imagem(), imagem(), imagem()], 1, 2, 40) // 2 quadros
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
})

it('sem contexto 2d: explica o erro', async () => {
  canvasFalso(false)
  await expect(comporFilmePng([imagem()], 1, 1)).rejects.toThrow()
})

it('sem blob do navegador: rejeita', async () => {
  canvasFalso(true, false)
  await expect(comporFilmePng([imagem()], 1, 1)).rejects.toThrow()
})
