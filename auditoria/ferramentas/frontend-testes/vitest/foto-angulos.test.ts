// Captura/aplicação pura das fotos das câmeras (11/12/2026): valida, clona,
// monta os 3 planos e aplica só onde há câmera.
import { describe, expect, it, vi } from 'vitest'
import {
  aplicarAngulos,
  capturarAngulos,
  fotoCamera,
  type CameraFoto,
  type PlanoFoto,
} from '../../../../frontend/src/lib/estacao/foto-angulos'

const cameraOk = {
  viewPlaneNormal: [0, 0, 1],
  viewUp: [0, 1, 0],
  focalPoint: [1, 2, 3],
  position: [4, 5, 6],
}

describe('fotoCamera (captura pura)', () => {
  it('devolve null quando a câmera é nula ou indefinida', () => {
    expect(fotoCamera(null)).toBeNull()
    expect(fotoCamera(undefined)).toBeNull()
  })

  it('devolve null quando falta qualquer um dos 4 vetores', () => {
    expect(fotoCamera({ viewUp: [0, 1, 0], focalPoint: [1, 2, 3], position: [4, 5, 6] })).toBeNull()
    expect(fotoCamera({ viewPlaneNormal: [0, 0, 1], focalPoint: [1, 2, 3], position: [4, 5, 6] })).toBeNull()
    expect(fotoCamera({ viewPlaneNormal: [0, 0, 1], viewUp: [0, 1, 0], position: [4, 5, 6] })).toBeNull()
    expect(fotoCamera({ viewPlaneNormal: [0, 0, 1], viewUp: [0, 1, 0], focalPoint: [1, 2, 3] })).toBeNull()
  })

  it('clona os 4 vetores numa cópia nova (sem referência viva)', () => {
    const foto = fotoCamera(cameraOk)
    expect(foto).toEqual(cameraOk)
    cameraOk.position[0] = 999
    expect(foto?.position[0]).toBe(4)
    cameraOk.position[0] = 4 // restaura
  })
})

describe('capturarAngulos (monta os 3 planos)', () => {
  it('captura câmera de cada plano; plano sem câmera fica null', () => {
    const foto = capturarAngulos((p) => (p === 'axial' ? cameraOk : null))
    expect(foto.axial).toEqual(cameraOk)
    expect(foto.sagital).toBeNull()
    expect(foto.coronal).toBeNull()
  })
})

describe('aplicarAngulos (aplica só onde há câmera)', () => {
  it('foto nula não aplica nada', () => {
    const aplicar = vi.fn()
    aplicarAngulos(null, aplicar)
    expect(aplicar).not.toHaveBeenCalled()
  })

  it('aplica apenas nos planos com câmera guardada', () => {
    const vistos: PlanoFoto[] = []
    const foto = { axial: cameraOk as CameraFoto, sagital: null, coronal: cameraOk as CameraFoto }
    aplicarAngulos(foto, (p) => vistos.push(p))
    expect(vistos).toEqual(['axial', 'coronal'])
  })
})
