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

// --- Impressao do resumo da curadoria (item 12.3) --------------------------
// A descricao + as marcacoes vem do servidor (GET /search/{id}/ficha-resumo);
// as MEDICOES sao o estado ao vivo da Estacao. O HTML e montado aqui (parte
// pura, testavel) e a Estacao so abre a janela de impressao.

export interface ResumoFicha {
  tipo_radiografia?: string | null
  achado_principal?: string | null
  achados_detalhe?: string | null
  alteracoes_observadas?: string[] | null
  descricao_didatica?: string | null
  marcacoes?: Array<{ plano?: string | null; corte?: number | null }> | null
}

export interface MedidaImpressao { nome: string; texto: string }

export interface TextosImpressao {
  titulo: string
  descricao: string
  achados: string
  marcacoes: string
  medicoes: string
  marcacaoLinha: string // ex.: "{plano}, corte {corte}"
  semConteudo: string
  rodape: string // aviso de uso educacional
}

function escapar(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** HTML do resumo para imprimir; parte PURA (sem rede, sem window). */
export function montarResumoImpressao(resumo: ResumoFicha, medidas: MedidaImpressao[], textos: TextosImpressao): string {
  const partes: string[] = []
  const achados = [resumo.achado_principal, resumo.achados_detalhe, ...(resumo.alteracoes_observadas ?? [])]
    .filter((v): v is string => Boolean(v && String(v).trim()))
  const secao = (titulo: string, corpo: string) => `<section><h2>${escapar(titulo)}</h2>${corpo}</section>`

  if (resumo.descricao_didatica?.trim()) partes.push(secao(textos.descricao, `<p>${escapar(resumo.descricao_didatica)}</p>`))
  if (achados.length) partes.push(secao(textos.achados, `<ul>${achados.map((a) => `<li>${escapar(a)}</li>`).join('')}</ul>`))
  const marcs = (resumo.marcacoes ?? []).filter((m) => m && (Boolean(m.plano) || typeof m.corte === 'number'))
  if (marcs.length) {
    const linhas = marcs.map((m) => `<li>${escapar(textos.marcacaoLinha.replace('{plano}', String(m.plano ?? '—')).replace('{corte}', String(m.corte ?? '—')))}</li>`).join('')
    partes.push(secao(textos.marcacoes, `<ul>${linhas}</ul>`))
  }
  if (medidas.length) {
    const linhas = medidas.map((m) => `<li><strong>${escapar(m.nome)}:</strong> ${escapar(m.texto)}</li>`).join('')
    partes.push(secao(textos.medicoes, `<ul>${linhas}</ul>`))
  }
  const corpo = partes.length ? partes.join('\n') : `<p>${escapar(textos.semConteudo)}</p>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapar(textos.titulo)}</title>
<style>body{font-family:system-ui,Arial,sans-serif;color:#111;margin:2cm;line-height:1.4}
h1{font-size:18px;margin:0 0 .6cm}h2{font-size:13px;margin:.5cm 0 .15cm;color:#0f766e}
ul{margin:.1cm 0 .3cm;padding-left:1.1cm}p{margin:.1cm 0}.rodape{margin-top:1cm;font-size:10px;color:#666}</style>
</head><body><h1>${escapar(textos.titulo)}${resumo.tipo_radiografia ? ' — ' + escapar(resumo.tipo_radiografia) : ''}</h1>
${corpo}<p class="rodape">${escapar(textos.rodape)}</p></body></html>`
}
