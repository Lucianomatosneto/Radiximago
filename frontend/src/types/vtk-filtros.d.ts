// Filtros do vtk.js que vem sem declaracao de tipos no pacote (36.x).
// Usados na reconstrucao 3D da estrutura pintada (components/segmentacao/cena3dEstrutura.ts).
declare module '@kitware/vtk.js/Filters/General/ImageMarchingCubes' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vtkImageMarchingCubes: { newInstance(opcoes?: Record<string, unknown>): any }
  export default vtkImageMarchingCubes
}
declare module '@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vtkWindowedSincPolyDataFilter: { newInstance(opcoes?: Record<string, unknown>): any }
  export default vtkWindowedSincPolyDataFilter
}
declare module '@kitware/vtk.js/Filters/Core/PolyDataNormals' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vtkPolyDataNormals: { newInstance(opcoes?: Record<string, unknown>): any }
  export default vtkPolyDataNormals
}
