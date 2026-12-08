// "SALVAR COMO" DA TOMOGRAFIA / RM (item 12, 08/12/2026).
//
// Na tomografia e na ressonancia, o "Salvar como" abre uma lista com caixinhas
// dos tipos que a pessoa pode guardar/enviar (decisao 12.a do Luciano). Cada
// tipo marcado dispara a acao que ja existe na Estacao:
//  - volume_axial : a serie adquirida em DICOM (ZIP) - a "serie original"
//                   (decisao 12.b); so com ficha (curation_id) para baixar;
//  - reformatacoes: as reformatacoes salvas na pasta pessoal da serie;
//  - marcadas     : a imagem marcada (lesao) do quadro atual;
//  - momentos     : os "melhores momentos" (quadros guardados).
//
// Esta parte e PURA (sem React, sem rede) para poder ser testada sozinha; quem
// dispara as acoes de verdade e a Estacao (EstacaoTrabalho).

export type TipoSalvar = 'volume_axial' | 'reformatacoes' | 'marcadas' | 'momentos'

/** ordem fixa em que os tipos aparecem e sao disparados */
export const TIPOS_SALVAR: TipoSalvar[] = ['volume_axial', 'reformatacoes', 'marcadas', 'momentos']

export type SelecaoSalvar = Partial<Record<TipoSalvar, boolean>>

/** so a tomografia/RM tem esse "Salvar como" (modalidades de volume) */
export function ehVolume(modalidade: string | null | undefined): boolean {
  const m = (modalidade ?? '').toUpperCase()
  return m === 'CT' || m === 'MR' || m === 'TOMOGRAFIA' || m === 'RESSONANCIA'
}

/** "volume_axial" so pode ser baixado em DICOM quando ha ficha (curation_id) */
export function tipoDisponivel(tipo: TipoSalvar, curationId: number | null | undefined): boolean {
  if (tipo === 'volume_axial') return typeof curationId === 'number'
  return true
}

/** os tipos marcados, na ordem fixa - o que a Estacao vai disparar */
export function acoesSelecionadas(sel: SelecaoSalvar): TipoSalvar[] {
  return TIPOS_SALVAR.filter((t) => sel[t] === true)
}

/** da para confirmar? (ao menos um tipo marcado) */
export function podeSalvar(sel: SelecaoSalvar): boolean {
  return acoesSelecionadas(sel).length > 0
}
