// Captura/aplicação PURA das "fotos" das câmeras dos 3 planos do Reformatar,
// sem depender do Cornerstone/VTK. Fica separada do cena.ts para ser testável
// (o cena.ts não roda nos testes porque depende do motor gráfico).
// Pedido do Luciano (11/12/2026): desfazer/refazer das angulações do Reformatar.

// Uma "foto" válida tem os 4 vetores da câmera (direção, topo, foco e posição).
export type CameraFoto = {
  viewPlaneNormal: number[]
  viewUp: number[]
  focalPoint: number[]
  position: number[]
}

// A câmera crua pode vir incompleta (ou nula) dependendo do estado do viewport.
type CameraCrua =
  | {
      viewPlaneNormal?: number[]
      viewUp?: number[]
      focalPoint?: number[]
      position?: number[]
    }
  | null
  | undefined

// Os 3 planos 2D que guardam angulação no Reformatar.
export const PLANOS_FOTO = ['axial', 'sagital', 'coronal'] as const
export type PlanoFoto = (typeof PLANOS_FOTO)[number]

// Uma foto do conjunto dos 3 planos (cada um pode não ter câmera -> null).
export type FotoAngulos = Record<PlanoFoto, CameraFoto | null>

// Clona os 4 vetores numa cópia nova (para o histórico não guardar referências
// vivas da câmera). Se faltar qualquer vetor, não há foto: devolve null.
export function fotoCamera(c: CameraCrua): CameraFoto | null {
  if (!c || !c.viewPlaneNormal || !c.viewUp || !c.focalPoint || !c.position) {
    return null
  }
  return {
    viewPlaneNormal: [...c.viewPlaneNormal],
    viewUp: [...c.viewUp],
    focalPoint: [...c.focalPoint],
    position: [...c.position],
  }
}

// Monta a foto dos 3 planos a partir de uma função que lê a câmera de cada um.
export function capturarAngulos(lerCamera: (p: PlanoFoto) => CameraCrua): FotoAngulos {
  return {
    axial: fotoCamera(lerCamera('axial')),
    sagital: fotoCamera(lerCamera('sagital')),
    coronal: fotoCamera(lerCamera('coronal')),
  }
}

// Aplica a foto chamando `aplicar` só nos planos que têm câmera guardada.
// Foto nula (nada a restaurar) não faz nada.
export function aplicarAngulos(
  foto: FotoAngulos | null,
  aplicar: (p: PlanoFoto, cam: CameraFoto) => void,
): void {
  if (!foto) return
  for (const p of PLANOS_FOTO) {
    const cam = foto[p]
    if (cam) aplicar(p, cam)
  }
}
