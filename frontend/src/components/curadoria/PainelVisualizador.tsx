'use client'

import { forwardRef } from 'react'
import { useTranslations } from 'next-intl'
import VisualizadorNativo2D, { type VisorNativoHandle } from '../visualizador/VisualizadorNativo2D'
import SegundaOpiniaoBanner, { ReviewInfo } from './SegundaOpiniaoBanner'
import StatusBadge from '../StatusBadge'
import PainelDadosSobrepostos from './PainelDadosSobrepostos'
import Logo from '../Logo'
import type { FormularioFicha } from './FichaCuradoriaForm'

export interface ViewerInfo {
  abrivel: boolean
  motivo?: string
  /** quanto a imagem ja foi girada na Curadoria (0, 90, 180, 270) */
  giro_graus?: number
  /** estudo e serie DICOM (tomografia: a Curadoria abre a Estacao com eles) */
  study_instance_uid?: string
  series_instance_uid?: string | null
}

// Painel central: a imagem no visor do Radix (Cornerstone), com os controles do quadro:
// - Tela cheia: Fullscreen API do navegador. A Curadoria entra nela sozinha ao clicar
//   no item do menu (ver Sidebar.tsx/aoClicarCuradoria), mas isso nem sempre engata; o
//   botao fica como garantia.
// - Ampliar imagem: recolhe a fila e a coluna da ficha, sem sair da pagina.
const PainelVisualizador = forwardRef<HTMLElement, {
  fichaAtiva: boolean
  carregandoViewer: boolean
  viewerInfo: ViewerInfo | null
  telaCheia: boolean
  onAlternarTelaCheia: () => void
  modoAjustado: boolean
  onAlternarAjustar: () => void
  statusFicha: string
  segundaOpiniaoReview: ReviewInfo | null
  form: FormularioFicha
  onChange: (form: FormularioFicha) => void
  /** A imagem apareceu ou a carga falhou: a Curadoria usa isto, junto com o onCarregou do
   * MarcadorAchado, para liberar as miniaturas da fila. */
  onImagemResolvida?: () => void
  /** Modo miniatura (tela cheia da Curadoria, com a imagem de marcacao em
   * destaque): esconde o cabecalho e a caixa de dados sobreposta, deixando
   * so a imagem. Nada e desmontado - ela nao recarrega. */
  miniatura?: boolean
  /** Botao "Marcar imagem" (no fim da caixa de dados): abre/fecha o painel
   * da imagem para marcacao. */
  marcacaoAtiva?: boolean
  onAlternarMarcacao?: () => void
  /** Layout em coluna da Curadoria: os dados da imagem ficam na coluna da
   * direita (secao "Dados da imagem"), entao a caixa sobreposta some. */
  dadosNaColuna?: boolean
  /** Sem o cabecalho de botoes (logo, status, Marcar imagem, Ampliar,
   * Tela cheia) acima da imagem - layout de curadoria com a ficha ao lado. */
  semCabecalho?: boolean
  /** acesso ao visor (girar na tela, na hora) */
  nativoRef?: React.Ref<VisorNativoHandle>
  /** de qual imagem e o visor nativo: outra imagem, outro visor (forma armada, giro e inversao nao passam de uma para a outra) */
  chaveImagem?: number
  /** soma dos giros ja gravados no arquivo (ver VisualizadorNativo2D) */
  giroGravado?: number
}>(function PainelVisualizador(
  {
    fichaAtiva,
    carregandoViewer,
    viewerInfo,
    telaCheia,
    onAlternarTelaCheia,
    modoAjustado,
    onAlternarAjustar,
    statusFicha,
    segundaOpiniaoReview,
    form,
    onChange,
    onImagemResolvida,
    miniatura = false,
    marcacaoAtiva = false,
    onAlternarMarcacao,
    dadosNaColuna = false,
    semCabecalho = false,
    nativoRef,
    chaveImagem,
    giroGravado,
  },
  ref
) {
  const t = useTranslations('Curadoria.visualizador')
  const estudo = viewerInfo?.abrivel ? viewerInfo.study_instance_uid ?? null : null

  return (
    <section
      ref={ref}
      className="relative flex h-full min-h-[160px] flex-2 flex-col overflow-hidden rounded-2xl border border-base-border bg-base-surface"
    >
      {fichaAtiva && (
        <>
          <SegundaOpiniaoBanner review={segundaOpiniaoReview} />
          <div className={`items-center justify-between border-b border-base-border px-4 py-3 ${miniatura || semCabecalho ? 'hidden' : 'flex'}`}>
            <div className="flex items-center gap-3">
              {/* A Curadoria esconde a Topbar da pagina (que normalmente
                  mostra a logo) quando telaCheia e true - ver
                  curadoria/page.tsx. Por isso a logo (so o icone, pra nao
                  brigar de espaco com o StatusBadge e os botoes) e
                  repetida aqui. */}
              <Logo variante="icone" />
              <StatusBadge status={statusFicha} />
            </div>

            {estudo && (
              <div className="flex items-center gap-2">
                {/* Atalho sempre visivel para a imagem de marcacao (tambem
                    pela tecla M e pelo botao no fim da caixa de dados). */}
                {onAlternarMarcacao && (
                  <button
                    type="button"
                    onClick={onAlternarMarcacao}
                    aria-pressed={marcacaoAtiva}
                    title={t('atalhoMarcar')}
                    className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      marcacaoAtiva
                        ? 'border-brand bg-brand text-white'
                        : 'border-brand/60 bg-brand/15 text-brand-300 hover:bg-brand-hover/25'
                    }`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true">
                      <ellipse cx="12" cy="12" rx="8" ry="6" strokeDasharray="3 2.5" />
                      <path d="M17.5 17.5 21 21" />
                    </svg>
                    {marcacaoAtiva ? t('fecharMarcacao') : t('marcarImagem')}
                    <kbd className="ml-0.5 rounded-sm border border-current/40 px-1 font-mono text-[10px] opacity-80">M</kbd>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAlternarAjustar}
                  aria-label={modoAjustado ? t('restaurarLayout') : t('ampliarImagem')}
                  title={modoAjustado ? t('restaurarLayout') : t('ampliarImagem')}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    modoAjustado
                      ? 'border-brand bg-brand/10 text-brand-300'
                      : 'border-base-border bg-base-surface2 text-slate-300 hover:border-brand hover:text-brand-300'
                  }`}
                >
                  <span aria-hidden="true">⤢</span> {t('ampliarImagem')}
                </button>
                <button
                  type="button"
                  onClick={onAlternarTelaCheia}
                  aria-label={telaCheia ? t('sairTelaCheia') : t('abrirTelaCheia')}
                  title={telaCheia ? t('sairTelaCheia') : t('abrirTelaCheia')}
                  className="flex items-center gap-1.5 rounded-full border border-base-border bg-base-surface2 px-3 py-1.5 text-xs text-slate-300 hover:border-brand hover:text-brand-300"
                >
                  {telaCheia ? (
                    <>
                      <span aria-hidden="true">⤡</span> {t('voltar')}
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">⛶</span> {t('telaCheia')}
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      <div className="relative min-h-0 flex-1">
        {!fichaAtiva ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-slate-500">
            {t('selecioneImagem')}
          </div>
        ) : carregandoViewer ? (
          <div className="flex h-full items-center justify-center text-slate-400">
            {t('carregandoVisualizador')}
          </div>
        ) : estudo ? (
          <VisualizadorNativo2D
            key={chaveImagem}
            ref={nativoRef}
            estudo={estudo}
            serie={viewerInfo?.series_instance_uid ?? null}
            imagemId={chaveImagem}
            marcacoes={form.marcacoes}
            giroGravado={giroGravado}
            permitirDesenho={!!onAlternarMarcacao}
            onCriarMarcacao={(m) => onChange({ ...form, marcacoes: [...(form.marcacoes ?? []), m] })}
            aoResolver={onImagemResolvida}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center text-slate-500">
            {viewerInfo?.motivo ?? t('naoDisponivel')}
          </div>
        )}

        {/* Dados da ficha sobre o canto superior esquerdo da imagem, quando nao ha a coluna da direita */}
        {fichaAtiva && !dadosNaColuna && (
          <div className={`absolute bottom-2 left-6 top-2 z-10 w-[280px] ${miniatura ? 'hidden' : ''}`}>
            <PainelDadosSobrepostos
              form={form}
              onChange={onChange}
              statusFicha={statusFicha}
              marcacaoAtiva={marcacaoAtiva}
              onAlternarMarcacao={onAlternarMarcacao}
            />
          </div>
        )}
      </div>
    </section>
  )
})

export default PainelVisualizador
