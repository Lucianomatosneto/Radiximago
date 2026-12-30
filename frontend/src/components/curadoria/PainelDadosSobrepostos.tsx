'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import type { FormularioFicha } from './FichaCuradoriaForm'
import { regioesAoTrocarExame } from '../../lib/achadosFicha'
import { errosParaTipo } from '../../lib/errosTecnicos'
import type { EtapaFicha } from '../../lib/secoesCuradoria'
import { DECIDUOS_INFERIOR, DECIDUOS_SUPERIOR, DENTICOES, mostraDeciduos, trocarDenticao } from '../../lib/situacaoDentaria'
import { useFichaCompacta } from './FichaCompacta'

// DADOS DA IMAGEM (secao 1 da ficha), um ITEM por vez no holofote: so o
// item em destaque (`etapa`) aparece aceso, com a sua PALAVRA-CHAVE de voz
// (🎤); os outros ficam em cinza, legiveis. Com o item em destaque basta falar
// o valor ("35" na Idade); a palavra-guia continua valendo em qualquer item:
//   anonimização: "ok" / "anonimizada"   tipo: "pan", "in", "pe", "o", "tomografia"
//   idade: "idade 35"                     gênero: "m" / "f" (ou masculino/feminino)
//   dentes: "dentes 36 e 37"              qualidade: "qualidade boa"
// Dentes sem a etapa de quadrante: odontograma unico (notacao FDI), um
// clique liga/desliga o dente.

const OPCOES_TIPO_RADIOGRAFIA = ['periapical', 'interproximal', 'oclusal', 'panoramica', 'tomografia']
const ATALHO_TIPO: Record<string, string> = { periapical: 'pe', interproximal: 'in', oclusal: 'o', panoramica: 'pan', tomografia: 'tomo' }
const OPCOES_GENERO = ['masculino', 'feminino']
const OPCOES_QUALIDADE_TECNICA = ['otima', 'boa', 'regular', 'insatisfatoria']
const ARCADA_SUPERIOR = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]
const ARCADA_INFERIOR = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]

const campoLabel = 'flex items-center gap-2 text-sm font-medium text-slate-300'
const campoInput =
  'w-full rounded-lg border border-brand/40 bg-brand-50/70 dark:bg-brand/20 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand'
const botaoOpcao = 'rounded-full border px-3 py-1.5 text-sm transition-colors'

/** etiqueta da palavra-chave de voz de um campo */
export function PalavraChave({ texto, visivel }: { texto: string; visivel: boolean }) {
  if (!visivel) return null
  return (
    <span className="rounded-full border border-amber-300/60 bg-amber-300/15 px-2 py-px font-mono text-[11px] font-semibold text-amber-200">
      🎤 {texto}
    </span>
  )
}

/** o vermelho escuro, sem a cor (item que nao e a vez), viraria um cinza de 3,2:1 no tema escuro (RDX-259) */
const OBRIGATORIO = 'text-status-danger dark:text-rose-300'

/** Um item da secao "Dados": aceso quando esta no holofote, em cinza
 * quando nao. Clicar nele leva o holofote para ele. */
function Item({
  etapa,
  ativa,
  apagado,
  onAtivar,
  children,
}: {
  etapa: EtapaFicha
  ativa: boolean
  /** outro item da secao esta no holofote */
  apagado: boolean
  onAtivar?: (etapa: EtapaFicha) => void
  children: ReactNode
}) {
  const compacta = useFichaCompacta()
  return (
    <div
      data-etapa={etapa}
      aria-current={ativa ? 'step' : undefined}
      // 30/11/2026 (SonarCloud S6848): ativada pelo ponteiro e pelo teclado
      // (quando o foco entra num campo dela)
      onPointerDown={() => !ativa && onAtivar?.(etapa)}
      onFocus={() => !ativa && onAtivar?.(etapa)}
      className={`scroll-my-6 rounded-xl transition-[opacity,box-shadow,background-color] duration-200 ${compacta ? 'px-1.5 py-0.5' : 'px-2.5 py-2'} ${
        ativa
          ? `relative z-10 bg-base-surface shadow-[0_0_0_2px_rgba(45,212,191,.85),0_0_32px_-4px_rgba(45,212,191,.6)] ${compacta ? '' : 'zoom-[1.5]'}`
          : apagado
            ? 'saturate-0'
            : ''
      }`}
    >
      {/* item apagado: o primeiro clique so acende (nao muda o valor) */}
      {/* no cartao baixo (compacta) rotulo e opcoes ficam na MESMA linha */}
      <div
        className={`${ativa || !onAtivar ? '' : 'pointer-events-none'} ${
          compacta ? 'flex flex-wrap items-center gap-x-2 gap-y-0.5 [&>p]:mb-0! [&_button]:px-2! [&_button]:py-0.5! [&_button]:text-xs! [&_input]:py-0.5!' : ''
        }`}
      >
        {children}
      </div>
    </div>
  )
}

export default function PainelDadosSobrepostos({
  form,
  onChange,
  etapa,
  onEtapa,
  onEscolhido,
  cursorDente,
  itens,
  semDeciduos = false,
}: {
  form: FormularioFicha
  onChange: (form: FormularioFicha) => void
  /** item no holofote (undefined = todos acesos, sem palavras-chave) */
  etapa?: EtapaFicha
  /** clique num item leva o holofote para ele */
  onEtapa?: (etapa: EtapaFicha) => void
  /** opcao escolhida no item aceso (clique): o holofote passa adiante */
  onEscolhido?: (etapa: EtapaFicha) => void
  /** posicao do cursor das setas ←/→ no odontograma (0..31) */
  cursorDente?: number
  /** so estes itens (ficha em cartoes da panoramica); sem a lista, todos */
  itens?: EtapaFicha[]
  /** cartoes baixos: os deciduos vao para um cartao proprio (LinhasDeciduos) */
  semDeciduos?: boolean
  // compatibilidade com usos antigos (ignorados)
  statusFicha?: string
  palavrasChave?: boolean
  embutido?: boolean
  marcacaoAtiva?: boolean
  onAlternarMarcacao?: () => void
}) {
  const t = useTranslations('Curadoria.dadosSobrepostos')
  const tOpcoes = useTranslations('Pesquisa.opcoes')
  const tSit = useTranslations('SituacaoDentaria')
  const pk = (e: EtapaFicha) => etapa === e
  // so avanca se o clique foi no item que esta com o holofote
  const escolhido = (e: EtapaFicha) => {
    if (etapa === e) onEscolhido?.(e)
  }

  function alternarDente(d: number) {
    const dentes = form.dentes.includes(d) ? form.dentes.filter((x) => x !== d) : [...form.dentes, d].sort((a, b) => a - b)
    onChange({ ...form, dentes })
  }

  const denteNoCursor = cursorDente !== undefined ? [...ARCADA_SUPERIOR, ...ARCADA_INFERIOR][cursorDente] : undefined
  const linhaDentes = (lista: number[]) => (
    <div className="grid grid-cols-16 gap-0.5">
      {lista.map((d, i) => {
        const marcado = form.dentes.includes(d)
        return (
          <button
            key={d}
            type="button"
            onClick={() => alternarDente(d)}
            aria-pressed={marcado}
            className={`rounded py-1 text-[11px] font-semibold transition-colors ${i === 8 ? 'ml-1' : ''} ${d === denteNoCursor ? 'ring-2 ring-amber-300' : ''} ${
              marcado ? 'bg-brand text-white' : 'bg-white/5 text-slate-300 hover:bg-white/15'
            }`}
          >
            {d}
          </button>
        )
      })}
    </div>
  )

  // deciduos: 10 por arcada, centralizados sob os permanentes
  const linhaDeciduos = (lista: number[]) => (
    <div className="mx-auto grid w-[62.5%] grid-cols-10 gap-0.5">
      {lista.map((d, i) => {
        const marcado = form.dentes.includes(d)
        return (
          <button
            key={d}
            type="button"
            onClick={() => alternarDente(d)}
            aria-pressed={marcado}
            className={`rounded py-0.5 text-[10px] font-semibold transition-colors ${i === 5 ? 'ml-1' : ''} ${
              marcado ? 'bg-brand text-white' : 'bg-amber-200/10 text-amber-200 hover:bg-amber-200/20'
            }`}
          >
            {d}
          </button>
        )
      })}
    </div>
  )

  const item = (e: EtapaFicha, filhos: ReactNode) => itens && !itens.includes(e) ? null : (
    <Item etapa={e} ativa={!!etapa && etapa === e} apagado={!!etapa && etapa !== e} onAtivar={onEtapa}>
      {filhos}
    </Item>
  )

  return (
    <div className="flex w-full flex-col gap-1.5">
      {item(
        'anonimizacao',
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={form.anonimizacao_validada}
            onChange={(e) => {
              onChange({ ...form, anonimizacao_validada: e.target.checked })
              if (e.target.checked) escolhido('anonimizacao')
            }}
            className="h-5 w-5 rounded-sm border-base-border bg-base-surface2 text-brand"
          />
          {t('anonimizacaoValidada')} <span className={OBRIGATORIO}>*</span>
          <PalavraChave texto={t('chaveAnonimizacao')} visivel={pk('anonimizacao')} />
        </label>
      )}

      {item(
        'tipo',
        <>
          <p className={`${campoLabel} mb-1.5`}>
            {t('tipoRadiografia')} <span className={OBRIGATORIO}>*</span>
            <PalavraChave texto={t('chaveTipo')} visivel={pk('tipo')} />
          </p>
          <div className="flex flex-wrap gap-1.5">
            {OPCOES_TIPO_RADIOGRAFIA.map((valor) => (
              <button
                key={valor}
                type="button"
                onClick={() => {
                  onChange({
                    ...form,
                    tipo_radiografia: valor,
                    regioes_imagem: regioesAoTrocarExame(form.regioes_imagem, form.tipo_radiografia, valor),
                    // erros tecnicos que nao valem para o novo tipo saem (a API
                    // recusa com 422 - QA item 4)
                    erros_tecnicos: form.erros_tecnicos.filter((e) => errosParaTipo(valor).some((x) => x.valor === e)),
                  })
                  escolhido('tipo')
                }}
                className={`${botaoOpcao} ${
                  form.tipo_radiografia === valor ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'
                }`}
              >
                {tOpcoes(`tipoRadiografia.${valor}`)}
                {pk('tipo') && <span className="ml-1.5 font-mono text-[10px]">“{ATALHO_TIPO[valor]}”</span>}
              </button>
            ))}
          </div>
        </>
      )}

      {/* 22/11/2026 - "Regioes que a imagem mostra" saiu da tela (decisao do
          Luciano). O campo continua no servidor: panoramica e tomografia
          recebem as regioes padrao do exame sozinhas (regioesAoTrocarExame),
          e o filtro de regiao da Pesquisa segue pelos achados marcados */}

      {item(
        'idade',
        <>
          <p className={`${campoLabel} mb-1.5`}>
            {t('idade')}
            <PalavraChave texto={t('chaveIdade')} visivel={pk('idade')} />
          </p>
          {/* caixa unica: a idade vale como idade exata (min = max) */}
          <input
            type="number"
            min={0}
            max={120}
            value={form.idade_min}
            onChange={(e) => onChange({ ...form, idade_min: e.target.value, idade_max: e.target.value })}
            aria-label={t('idade')}
            data-campo-idade
            className={`${campoInput} max-w-32`}
          />
        </>
      )}

      {item(
        'genero',
        <>
          <p className={`${campoLabel} mb-1.5`}>
            {t('sexo')} <span className={OBRIGATORIO}>*</span>
            <PalavraChave texto={t('chaveSexo')} visivel={pk('genero')} />
          </p>
          <div className="flex flex-wrap gap-1.5">
            {OPCOES_GENERO.map((valor) => (
              <button
                key={valor}
                type="button"
                onClick={() => {
                  onChange({ ...form, genero: valor })
                  escolhido('genero')
                }}
                className={`${botaoOpcao} ${form.genero === valor ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'}`}
              >
                {tOpcoes(`genero.${valor}`)}
                {pk('genero') && <span className="ml-1.5 font-mono text-[10px]">“{valor === 'masculino' ? 'm' : 'f'}”</span>}
              </button>
            ))}
          </div>
        </>
      )}

      {item(
        'dentes',
        <>
          <p className={`${campoLabel} mb-1.5`}>
            {t('dentes')}
            <PalavraChave texto={t('chaveDentes')} visivel={pk('dentes')} />
            {form.dentes.length > 0 && <span className="ml-auto text-xs text-brand-300">{form.dentes.join(', ')}</span>}
          </p>
          {/* DENTICAO (23/11/2026): mista ou decidua mostra os deciduos 51-85 */}
          <div role="group" aria-label={tSit('denticao')} className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">{tSit('denticao')}:</span>
            {DENTICOES.map((valor) => (
              <button
                key={valor}
                type="button"
                aria-pressed={form.denticao === valor}
                onClick={() => onChange(trocarDenticao(form, valor))}
                className={`${botaoOpcao} px-2 py-0.5 text-xs ${
                  form.denticao === valor ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'
                }`}
              >
                {tSit(`denticoes.${valor}`)}
              </button>
            ))}
          </div>
          {/* 15/12/2026 (pedido do Luciano): na OCLUSAL basta a arcada
              (superior=maxila / inferior=mandibula) - atalho que grava a regiao
              da imagem, sem precisar marcar dente a dente. */}
          {form.tipo_radiografia === 'oclusal' && (
            <div role="group" aria-label={t('arcadaOclusal')} className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-400">{t('arcadaOclusal')}:</span>
              {([['maxila', 'arcadaSuperior'], ['mandibula', 'arcadaInferior']] as const).map(([regiao, chave]) => {
                const ativo = (form.regioes_imagem ?? []).includes(regiao)
                return (
                  <button
                    key={regiao}
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => onChange({ ...form, regioes_imagem: ativo ? [] : [regiao] })}
                    className={`${botaoOpcao} px-2 py-0.5 text-xs ${
                      ativo ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'
                    }`}
                  >
                    {t(chave)}
                  </button>
                )
              })}
            </div>
          )}
          <div className="space-y-1 rounded-lg border border-brand/30 bg-brand/10 p-1.5">
            {linhaDentes(ARCADA_SUPERIOR)}
            {!semDeciduos && mostraDeciduos(form.denticao) && linhaDeciduos(DECIDUOS_SUPERIOR)}
            <div className="border-t border-white/10" />
            {!semDeciduos && mostraDeciduos(form.denticao) && linhaDeciduos(DECIDUOS_INFERIOR)}
            {linhaDentes(ARCADA_INFERIOR)}
          </div>
        </>
      )}

      {item(
        'qualidade',
        <>
          <p className={`${campoLabel} mb-1.5`}>
            {t('qualidadeTecnica')}
            <PalavraChave texto={t('chaveQualidade')} visivel={pk('qualidade')} />
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {OPCOES_QUALIDADE_TECNICA.map((valor) => (
              <button
                key={valor}
                type="button"
                onClick={() => {
                  onChange({ ...form, qualidade_tecnica: valor })
                  escolhido('qualidade')
                }}
                className={`${botaoOpcao} px-1 ${
                  form.qualidade_tecnica === valor ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'
                }`}
              >
                {tOpcoes(`qualidadeTecnica.${valor}`)}
              </button>
            ))}
          </div>
        </>
      )}

      {/* ORIGEM da imagem (26/10/2026): e filtro da Pesquisa avancada; o
          sistema sugere sozinho (por onde a imagem chegou) e o curador
          confere/corrige aqui. Desde 27/10/2026 e um item do holofote
          (Tab/↓ chegam nele; ←/→ trocam; Enter confirma). */}
      {item(
        'origem',
        <>
          <p className={`${campoLabel} mb-1.5`}>{tOpcoes('origemRotulo')}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {(['aparelho', 'externa'] as const).map((valor) => (
              <button
                key={valor}
                type="button"
                onClick={() => {
                  onChange({ ...form, origem: valor })
                  escolhido('origem')
                }}
                className={`${botaoOpcao} px-1 ${
                  form.origem === valor ? 'border-brand bg-brand text-white' : 'border-base-border text-slate-300 hover:border-brand/50'
                }`}
              >
                {tOpcoes(`origem.${valor}`)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** CARTAO "DENTES DECIDUOS" (ficha em cartoes baixos, 23/11/2026): as duas
 * fileiras de deciduos (51-85), fora do item "Dentes" para caberem sem rolar. */
export function LinhasDeciduos({ form, onChange }: { form: FormularioFicha; onChange: (form: FormularioFicha) => void }) {
  const t = useTranslations('SituacaoDentaria')
  function alternarDente(d: number) {
    const dentes = form.dentes.includes(d) ? form.dentes.filter((x) => x !== d) : [...form.dentes, d].sort((a, b) => a - b)
    onChange({ ...form, dentes })
  }
  const linha = (lista: number[]) => (
    <div className="grid grid-cols-10 gap-0.5">
      {lista.map((d, i) => {
        const marcado = form.dentes.includes(d)
        return (
          <button
            key={d}
            type="button"
            onClick={() => alternarDente(d)}
            aria-pressed={marcado}
            className={`rounded py-0.5 text-[11px] font-semibold transition-colors ${i === 5 ? 'ml-1' : ''} ${
              marcado ? 'bg-brand text-white' : 'bg-amber-200/10 text-amber-200 hover:bg-amber-200/20'
            }`}
          >
            {d}
          </button>
        )
      })}
    </div>
  )
  return (
    <div className="flex h-full flex-col gap-1 rounded-xl border border-base-border bg-base-surface/70 p-1.5">
      <p className="text-xs font-medium text-slate-300">{t('deciduosTitulo')}</p>
      <div className="space-y-0.5 rounded-lg border border-brand/30 bg-brand/10 p-1">
        {linha(DECIDUOS_SUPERIOR)}
        <div className="border-t border-white/10" />
        {linha(DECIDUOS_INFERIOR)}
      </div>
    </div>
  )
}
