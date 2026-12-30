'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { FormularioFicha } from './FichaCuradoriaForm'
import { REGIOES, TIPOS_ACHADO_FICHA, comAchados, regiaoDoAchado, termosDosAchados, tirarNomeDoTexto, type AchadoFicha } from '../../lib/achadosFicha'
import type { TermoVocabularioApi } from '../../lib/catalogoTermos'
import { normalizar } from '../../lib/vozCuradoria'
import { corMarcacao } from '../../lib/marcacoes'
import { PalavraChave } from './PainelDadosSobrepostos'
import { DECIDUOS_INFERIOR, DECIDUOS_SUPERIOR, mostraDeciduos } from '../../lib/situacaoDentaria'
import { InformacoesAdicionaisFicha } from '../anexos/AnexosCuradoria'
import { OutrosIdiomas, SetasDescritor, type EntradaIdioma } from '../vocabulario/NavegadorDescritores'
import {
  IDIOMAS_SITE,
  comparadorAlfabetico,
  idiomaSite,
  nomeNoIdioma,
  nomeSoNoIdioma,
  sinonimosNoIdioma,
  type SinonimoComIdioma,
} from '../../lib/termosPorIdioma'

// ACHADOS = AS MARCACOES DA IMAGEM (secao 2 da ficha).
// O curador desenha cada lesao na imagem de marcacao (que abre sozinha
// quando esta secao fica em destaque) e cada marcacao vira uma linha:
// M1, M2... -> ACHADO + DENTE(S) + REGIAO. O achado vem de UMA lista so
// (08/11/2026): os 26 padronizados + os termos do vocabulario; digitando as
// iniciais as opcoes aparecem. "Outros" acrescenta um termo novo, e o
// curador escolhe se ele aparece na Pesquisa avancada e nas proximas
// curadorias.
// Por voz: "um lesão periapical no dente 36", "dois cárie em dentina"...
// (ou so o achado: vai para a proxima marcacao ainda sem achado).
// Imagem normal: "Imagem sem alterações" (sem marcacoes).
// 07/12/2026 (pedido do Luciano): a lista mostra so o nome e os sinonimos no
// IDIOMA DO SITE, UM achado por vez (setas ‹ › ou ↑ ↓; o texto digitado acha
// um especifico); os outros idiomas ficam atras do icone de globo. A ficha
// continua guardando o termo do Radix (em portugues) - so a tela muda.
// O resumo usado pela Pesquisa (alteracoes_observadas) continua sendo
// montado sozinho (lib/achadosFicha.ts), so nao aparece mais na tela.

const TODOS_DENTES = [
  18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
  48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38,
]
// 23/11/2026: com denticao mista ou decidua, os deciduos (51-85) tambem
const dentesDaLista = (denticao: string) =>
  mostraDeciduos(denticao) ? [...TODOS_DENTES, ...DECIDUOS_SUPERIOR, ...DECIDUOS_INFERIOR] : TODOS_DENTES
const NUMEROS = ['um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez']

/** uma opcao da lista unica: achado padronizado OU termo do vocabulario */
interface OpcaoAchado {
  chave: string
  /** nome NO IDIOMA DO SITE (sem traducao: o nome em portugues) */
  rotulo: string
  /** nome do termo do Radix em portugues - e o que a ficha guarda */
  rotuloPt: string
  traduzido: boolean
  /** textos usados na procura (nomes e sinonimos em todos os idiomas, codigo), ja normalizados */
  chaves: string[]
  tipo: string
  termo_id?: number
  /** sinonimos no idioma do site */
  sinonimos: string[]
  /** nome e sinonimos nos outros idiomas (icone de globo) */
  outros: EntradaIdioma[]
  /** 07/12/2026: descritor oficial do DeCS ligado ao termo (so referencia) */
  decs?: { descritor: string; nome: string | null; situacao: string }
}

type DescritorLigado = { termo_id: number; termo: string; descritor: string; situacao: string; nomes: Record<string, string> }

function FormOutros({
  textoInicial,
  onConfirmar,
  onCancelar,
}: {
  textoInicial: string
  onConfirmar: (termo: string, naBusca: boolean, nasCuradorias: boolean) => Promise<string | null>
  onCancelar: () => void
}) {
  const t = useTranslations('Curadoria.achadosFicha')
  const [nome, setNome] = useState(textoInicial)
  const [naBusca, setNaBusca] = useState(true)
  const [nasCuradorias, setNasCuradorias] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  async function confirmar() {
    if (nome.trim().length < 2 || salvando) return
    setSalvando(true)
    setErro('')
    const falha = await onConfirmar(nome.trim(), naBusca, nasCuradorias)
    setSalvando(false)
    if (falha) setErro(falha)
  }
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-brand/50 bg-brand/5 p-2.5" data-teste="form-outros">
      <p className="text-xs font-semibold text-ink">{t('outrosTitulo')}</p>
      <input
        autoFocus
        value={nome}
        maxLength={150}
        onChange={(e) => setNome(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void confirmar()
          }
          if (e.key === 'Escape') onCancelar()
        }}
        aria-label={t('outrosNome')}
        placeholder={t('outrosNome')}
        className="w-full rounded-lg border border-base-border bg-base-surface2 px-2.5 py-1 text-sm text-ink outline-hidden focus:border-brand"
      />
      <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
        <input type="checkbox" checked={naBusca} onChange={(e) => setNaBusca(e.target.checked)} className="h-3.5 w-3.5 accent-brand" />
        {t('outrosNaBusca')}
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
        <input type="checkbox" checked={nasCuradorias} onChange={(e) => setNasCuradorias(e.target.checked)} className="h-3.5 w-3.5 accent-brand" />
        {t('outrosNasCuradorias')}
      </label>
      <p className="text-[11px] text-ink-3">{t('outrosAjuda')}</p>
      {erro && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={confirmar} disabled={nome.trim().length < 2 || salvando}
                className="rounded-md bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
          {salvando ? '…' : t('outrosAcrescentar')}
        </button>
        <button type="button" onClick={onCancelar} className="rounded-md border border-base-border px-3 py-1 text-xs text-ink">
          {t('outrosCancelar')}
        </button>
      </div>
    </div>
  )
}

function SeletorTipo({
  valor,
  opcoes,
  onEscolher,
  onOutros,
  placeholder,
  idioma,
  abrirParaCima = false,
}: {
  /** texto do achado ja escolhido */
  valor: string
  opcoes: OpcaoAchado[]
  onEscolher: (opcao: OpcaoAchado) => void
  /** "Outros": acrescentar um termo novo (so curador/administrador) */
  onOutros?: (texto: string) => void
  placeholder: string
  idioma: string
  /** abre a lista PARA CIMA (layout com a ficha embaixo da tela, ex.: oclusal/
   *  panoramica) - senao a lista abriria para baixo e sairia da tela */
  abrirParaCima?: boolean
}) {
  const t = useTranslations('Curadoria.achadosFicha')
  const tNav = useTranslations('NavegadorDescritores')
  const [busca, setBusca] = useState<string | null>(null)
  const [sel, setSel] = useState(0)
  const filtro = normalizar((busca ?? '').trim())
  // sem texto: todos em ordem alfabetica; com texto: primeiro os que COMECAM
  // pelo texto, depois os que tem o texto no nome, depois sinonimos/outros idiomas
  const achadas = useMemo(() => {
    if (busca === null) return []
    if (!filtro) return opcoes
    const grupo = (op: OpcaoAchado) => {
      const nome = normalizar(op.rotulo)
      if (nome.startsWith(filtro)) return 0
      if (nome.includes(filtro)) return 1
      return op.chaves.some((c) => c.includes(filtro)) ? 2 : -1
    }
    return opcoes
      .map((op) => [grupo(op), op] as const)
      .filter(([g]) => g >= 0)
      .sort((a, b) => a[0] - b[0])
      .map(([, op]) => op)
  }, [busca, filtro, opcoes])
  // a ultima "posicao" e o "Outros"
  const total = achadas.length + (busca !== null && onOutros ? 1 : 0)
  const naOutros = sel >= achadas.length
  const atual = achadas[Math.min(sel, achadas.length - 1)]
  function escolher(i: number) {
    if (i < achadas.length) onEscolher(achadas[i])
    else onOutros?.((busca ?? '').trim())
    setBusca(null)
  }
  return (
    <div className="relative min-w-0 flex-1">
      <input
        value={busca ?? valor}
        onFocus={() => {
          setBusca('')
          setSel(0)
        }}
        onBlur={() => setTimeout(() => setBusca(null), 150)}
        onChange={(e) => {
          setBusca(e.target.value)
          setSel(0)
        }}
        onKeyDown={(e) => {
          if (!total) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + total) % total)
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            escolher(sel)
            ;(e.target as HTMLInputElement).blur()
          }
          if (e.key === 'Escape') setBusca(null)
        }}
        placeholder={placeholder}
        aria-autocomplete="list"
        className={`w-full rounded-lg border px-2.5 py-1 text-sm outline-hidden focus:border-brand ${
          valor ? 'border-brand/40 bg-brand/15 font-semibold text-ink' : 'border-dashed border-amber-300/60 bg-amber-300/5 text-amber-200'
        }`}
      />
      {busca !== null && (
        <div
          className={`absolute left-0 right-0 z-30 max-h-[60vh] overflow-y-auto rounded-lg border border-base-border bg-base-surface p-2 shadow-2xl ${
            abrirParaCima ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
          role="listbox"
          tabIndex={-1} // o foco fica na caixa de texto; as setas andam na lista
          data-teste="opcoes-achado"
          // clicar dentro da caixa (setas, globo) nao fecha a lista
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault()
          }}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <SetasDescritor compacto total={achadas.length} posicao={naOutros ? achadas.length - 1 : sel} onIr={(p) => setSel(p)} />
            <span className="text-[10px] text-ink-3">{tNav('dicaLista')}</span>
          </div>
          {atual ? (
            <div className={`rounded-md border px-2.5 py-1.5 ${naOutros ? 'border-base-border' : 'border-brand/50 bg-brand/10'}`}>
              <button
                type="button"
                aria-selected={!naOutros}
                onMouseDown={(e) => {
                  e.preventDefault()
                  escolher(Math.min(sel, achadas.length - 1))
                }}
                className="block w-full text-left"
                data-teste="opcao-atual"
              >
                <span className="block text-sm font-semibold text-ink" lang={atual.traduzido ? idioma : 'pt'}>
                  {atual.rotulo}
                </span>
                {!atual.traduzido && (
                  <span className="block text-[10px] text-amber-200">{tNav('semNomeNoIdioma', { idioma: tNav(`idiomasEmFrase.${idioma}`) })}</span>
                )}
                {atual.sinonimos.length > 0 && (
                  <span className="block text-[11px] text-ink-3" lang={idioma}>
                    {tNav('sinonimosLista', { lista: atual.sinonimos.join(', ') })}
                  </span>
                )}
                {atual.decs && (
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3" data-teste="descritor-oficial">
                    <span className="rounded border border-brand/40 px-1 font-mono text-[10px] text-brand-300">{atual.decs.descritor}</span>
                    {atual.decs.nome && <span>{t('descritorOficial', { nome: atual.decs.nome })}</span>}
                    {atual.decs.situacao === 'a_conferir' && <span className="text-amber-200">· {t('descritorAConferir')}</span>}
                  </span>
                )}
              </button>
              {atual.outros.length > 0 && <OutrosIdiomas compacto idiomaAtual={idioma} entradas={atual.outros} />}
            </div>
          ) : (
            <p className="px-1 py-1 text-xs text-ink-3">{t('nenhumaOpcao')}</p>
          )}
          {onOutros && (
            <button
              type="button"
              data-teste="opcao-outros"
              aria-selected={naOutros}
              onMouseDown={(e) => {
                e.preventDefault()
                escolher(achadas.length)
              }}
              className={`mt-1.5 w-full rounded-md border-t border-base-border px-2.5 py-1.5 text-left text-sm font-semibold text-brand ${naOutros ? 'bg-brand/15' : 'hover:bg-white/5'}`}
            >
              {filtro ? t('outrosComTexto', { texto: (busca ?? '').trim() }) : t('outrosOpcao')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function PainelAchadosFicha({
  form,
  onChange,
  palavrasChave = false,
  podeCriarTermo = true,
  curationId,
  abrirParaCima = false,
}: {
  form: FormularioFicha
  onChange: (form: FormularioFicha) => void
  palavrasChave?: boolean
  /** "Outros" (acrescentar termo ao vocabulario): curador e administrador */
  podeCriarTermo?: boolean
  /** ficha aberta: habilita "Informações adicionais" e anexos */
  curationId?: number
  /** layout com a ficha embaixo da tela: a lista de achados abre para cima */
  abrirParaCima?: boolean
}) {
  const t = useTranslations('Curadoria.achadosFicha')
  const tItens = useTranslations('AlteracoesObservadas.itens')
  const tRegioes = useTranslations('Curadoria.achadosEstruturados.regioes')
  const rotulo = (valor: string) => {
    try {
      return tItens(valor)
    } catch {
      return valor
    }
  }

  const idioma = idiomaSite(useLocale())
  // 08/11/2026: LISTA UNICA - os achados padronizados + os termos do
  // vocabulario que o curador deixou como opcao nas curadorias. O que se
  // escolhe aqui e o que a Pesquisa avancada encontra.
  const [vocabulario, setVocabulario] = useState<TermoVocabularioApi[]>([])
  const [outrosDe, setOutrosDe] = useState<{ marcacao: string; texto: string } | null>(null)
  useEffect(() => {
    // 07/12/2026: com o nome de cada termo em en/es/fr (so o idioma do site aparece)
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/vocabulario?com_nomes=true`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.termos && setVocabulario(d.termos))
      .catch(() => {
        // sem o vocabulario a lista fica so com os achados padronizados
      })
  }, [])
  // 07/12/2026 (pedido do Luciano): o descritor oficial do DeCS ao lado de
  // cada termo, e a procura tambem pelo nome oficial em pt/en/es/fr
  const [descritores, setDescritores] = useState<DescritorLigado[]>([])
  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/vocabulario/descritores-ligados`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => Array.isArray(d?.termos) && setDescritores(d.termos))
      .catch(() => {
        // sem o DeCS a lista continua igual
      })
  }, [])
  const opcoes: OpcaoAchado[] = useMemo(() => {
    const porId = new Map(descritores.map((d) => [d.termo_id, d]))
    const porNome = new Map(descritores.map((d) => [normalizar(d.termo), d]))
    // termo do vocabulario pelo nome em portugues (tambem os que repetem um achado padronizado)
    const vocabPorNome = new Map(vocabulario.map((v) => [normalizar(v.termo), v]))
    const comDecs = (op: OpcaoAchado): OpcaoAchado => {
      const d = (op.termo_id !== undefined ? porId.get(op.termo_id) : undefined) ?? porNome.get(normalizar(op.rotuloPt))
      if (!d) return op
      const oficiais = Object.values(d.nomes).map((x) => normalizar(x))
      return {
        ...op,
        chaves: [...op.chaves, ...oficiais, normalizar(d.descritor)],
        // nome oficial no idioma do site (sem ele, em portugues)
        decs: { descritor: d.descritor, nome: d.nomes[idioma] ?? d.nomes.pt ?? null, situacao: d.situacao },
      }
    }
    // nomes e sinonimos de um termo do vocabulario, separados por idioma
    const porIdioma = (v: TermoVocabularioApi | undefined, nomeTela: string, nomePt: string) => {
      const sinonimos = (v?.sinonimos ?? []) as SinonimoComIdioma[]
      const nomesTodos = v ? [v.termo, ...Object.values(v.nomes ?? {})] : [nomePt]
      return {
        sinonimos: sinonimosNoIdioma(sinonimos, idioma).map((x) => x.sinonimo),
        outros: IDIOMAS_SITE.filter((i) => i !== idioma).map((i) => ({
          idioma: i,
          nome: v ? nomeSoNoIdioma(v, i) : i === 'pt' ? nomePt : null,
          sinonimos: sinonimosNoIdioma(sinonimos, i).map((x) => x.sinonimo),
        })),
        chaves: [nomeTela, ...nomesTodos, ...sinonimos.map((x) => x.sinonimo)].map((x) => normalizar(x)),
      }
    }
    const fixas: OpcaoAchado[] = TIPOS_ACHADO_FICHA.map((tp) => {
      const nomeTela = rotulo(tp.valor)
      const v = vocabPorNome.get(normalizar(tp.label))
      return {
        chave: `achado:${tp.valor}`,
        rotulo: nomeTela,
        rotuloPt: tp.label,
        traduzido: true,
        tipo: tp.valor,
        ...porIdioma(v, nomeTela, tp.label),
      }
    })
    const nomesFixos = new Set(TIPOS_ACHADO_FICHA.map((tp) => normalizar(tp.label)))
    const termos: OpcaoAchado[] = vocabulario
      .filter((v) => v.ativo !== false && v.nas_curadorias !== false && !nomesFixos.has(normalizar(v.termo)))
      .map((v) => {
        const nome = nomeNoIdioma(v, idioma)
        return {
          chave: `vocab:${v.id}`,
          rotulo: nome.nome,
          rotuloPt: v.termo,
          traduzido: nome.traduzido,
          tipo: 'outro',
          termo_id: v.id,
          ...porIdioma(v, nome.nome, v.termo),
        }
      })
    const comparar = comparadorAlfabetico(idioma)
    return [...fixas, ...termos].map(comDecs).sort((a, b) => comparar(a.rotulo, b.rotulo))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocabulario, descritores, idioma])
  // nome NA TELA de um termo ja escolhido (a ficha guarda o nome em portugues)
  const nomeNaTela = (termoId: number | undefined, guardado: string | undefined) => {
    const v = termoId !== undefined ? vocabulario.find((x) => x.id === termoId) : undefined
    return v ? nomeNoIdioma(v, idioma).nome : guardado ?? ''
  }

  async function criarTermo(marcacao: string, termo: string, naBusca: boolean, nasCuradorias: boolean): Promise<string | null> {
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/vocabulario/termos`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termo, categoria: 'achado', na_busca: naBusca, nas_curadorias: nasCuradorias }),
      })
      const dados = await r.json().catch(() => null)
      if (!r.ok) return typeof dados?.detail === 'string' ? dados.detail : t('outrosErro')
      setVocabulario((lista) => [...lista, dados as TermoVocabularioApi])
      mudarDaMarcacao(marcacao, { tipo: 'outro', termo_id: dados.id, rotulo: dados.termo })
      setOutrosDe(null)
      return null
    } catch {
      return t('outrosErro')
    }
  }

  const achados = form.achados
  // achado de cada marcacao (indice -> achado)
  const daMarcacao = (id: string) => achados.find((a) => a.marcacoes.includes(id))
  // achados antigos sem marcacao (fichas anteriores) - continuam visiveis
  const idsMarcacoes = new Set(form.marcacoes.map((m) => m.id))
  const semMarcacao = achados.filter((a) => !a.marcacoes.some((id) => idsMarcacoes.has(id)))
  // termos ligados antes, fora de qualquer marcacao (a caixa "Outros termos" saiu)
  const termosDosAchadosAtuais = termosDosAchados(achados)
  const termosSemMarcacao = (form.termos ?? []).filter((id) => !termosDosAchadosAtuais.includes(id))

  function salvar(lista: AchadoFicha[]) {
    onChange(comAchados(form, lista))
  }
  function mudarDaMarcacao(id: string, parcial: Partial<AchadoFicha>) {
    const atual = daMarcacao(id)
    if (atual) salvar(achados.map((a) => (a === atual ? { ...a, ...parcial } : a)))
    else if (parcial.tipo)
      salvar([...achados, { tipo: parcial.tipo, dentes: parcial.dentes ?? [], regiao: parcial.regiao ?? '', marcacoes: [id], termo_id: parcial.termo_id, rotulo: parcial.rotulo }])
  }

  const camposOnde = (a: AchadoFicha | undefined, mudar: (p: Partial<AchadoFicha>) => void) => (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {(a?.dentes ?? []).map((d) => (
        <span key={d} className="flex items-center gap-1 rounded-md border border-base-border bg-white/5 px-1.5 py-0.5 text-xs text-slate-200">
          {t('dente')} {d}
          <button type="button" onClick={() => mudar({ dentes: (a?.dentes ?? []).filter((x) => x !== d) })} aria-label={t('removerDente', { dente: d })} className="text-slate-400 hover:text-red-300">
            ×
          </button>
        </span>
      ))}
      <select
        value=""
        disabled={!a}
        onChange={(e) => e.target.value && mudar({ dentes: Array.from(new Set([...(a?.dentes ?? []), Number(e.target.value)])).sort((x, y) => x - y) })}
        aria-label={t('adicionarDente')}
        className={`rounded-md border bg-transparent px-1 py-0.5 text-xs outline-hidden disabled:opacity-40 ${a?.dentes.length ? 'border-base-border text-slate-300' : 'border-dashed border-amber-300/60 text-amber-200'}`}
      >
        <option value="">{a?.dentes.length ? '+ dente' : t('denteQual')}</option>
        {[...form.dentes, ...dentesDaLista(form.denticao).filter((d) => !form.dentes.includes(d))]
          .filter((d) => !(a?.dentes ?? []).includes(d))
          .map((d) => (
            <option key={d} value={d}>
              {d}
              {form.dentes.includes(d) ? ' ★' : ''}
            </option>
          ))}
      </select>
      <select
        value={a ? regiaoDoAchado(a) : ''}
        disabled={!a}
        title={a && !a.regiao && regiaoDoAchado(a) ? t('regiaoPadrao') : undefined}
        onChange={(e) => mudar({ regiao: e.target.value })}
        aria-label={t('regiao')}
        className={`rounded-md border bg-transparent px-1 py-0.5 text-xs outline-hidden disabled:opacity-40 ${a && regiaoDoAchado(a) ? 'border-base-border text-slate-300' : 'border-dashed border-amber-300/60 text-amber-200'}`}
      >
        <option value="">{t('regiaoQual')}</option>
        {REGIOES.map((r) => (
          <option key={r} value={r}>
            {tRegioes(r)}
          </option>
        ))}
      </select>
      {/* 30/11/2026 (VTRI): regiao so SUGERIDA pelo sistema - aparece marcada
          e o curador confirma com um clique (passa a ser afirmacao dele) */}
      {a && !a.regiao && regiaoDoAchado(a) && (
        <button
          type="button"
          onClick={() => mudar({ regiao: regiaoDoAchado(a) })}
          title={t('regiaoSugeridaDica')}
          aria-label={t('confirmarRegiao', { regiao: tRegioes(regiaoDoAchado(a)) })}
          className="rounded-md border border-dashed border-sky-400/60 px-1.5 py-0.5 text-[11px] text-sky-300 hover:bg-sky-500/10"
        >
          {t('regiaoSugerida')} · {t('confirmar')}
        </button>
      )}
    </div>
  )

  return (
    <div className="space-y-3">
      {form.marcacoes.length === 0 ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onChange({ ...form, sem_alteracoes: !form.sem_alteracoes })}
            aria-pressed={form.sem_alteracoes}
            className={`w-full rounded-lg border px-3 py-2 text-sm transition ${
              form.sem_alteracoes ? 'border-emerald-400 bg-emerald-500/15 font-semibold text-emerald-300' : 'border-dashed border-slate-500 text-slate-200 hover:border-emerald-400'
            }`}
          >
            {form.sem_alteracoes ? `✓ ${t('normalMarcado')}` : t('normal')}
            <span className="ml-2">
              <PalavraChave texto={t('chaveNormal')} visivel={palavrasChave && !form.sem_alteracoes} />
            </span>
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {form.marcacoes.map((m, n) => {
            const a = daMarcacao(m.id)
            return (
              <li key={m.id} className={`rounded-lg border p-2 ${a ? 'border-base-border' : 'border-amber-300/50 bg-amber-300/5'}`}>
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-xs font-bold text-slate-900 ring-2 ring-black/40"
                    style={{ background: corMarcacao(m) }}
                    title={t('marcacaoN', { numero: n + 1 })}
                  >
                    {n + 1}
                  </span>
                  <SeletorTipo
                    valor={a ? (a.termo_id ? nomeNaTela(a.termo_id, a.rotulo) : rotulo(a.tipo)) : ''}
                    opcoes={opcoes}
                    idioma={idioma}
                    onEscolher={(op) => mudarDaMarcacao(m.id, { tipo: op.tipo, termo_id: op.termo_id, rotulo: op.termo_id ? op.rotuloPt : undefined })}
                    onOutros={podeCriarTermo ? (texto) => setOutrosDe({ marcacao: m.id, texto }) : undefined}
                    placeholder={t('qualAchado', { numero: n + 1 })}
                    abrirParaCima={abrirParaCima}
                  />
                  <PalavraChave texto={`${NUMEROS[n] ?? n + 1} …`} visivel={palavrasChave && !a} />
                </div>
                {outrosDe?.marcacao === m.id && (
                  <FormOutros
                    textoInicial={outrosDe.texto}
                    onConfirmar={(termo, naBusca, nasCuradorias) => criarTermo(m.id, termo, naBusca, nasCuradorias)}
                    onCancelar={() => setOutrosDe(null)}
                  />
                )}
                {camposOnde(a, (p) => mudarDaMarcacao(m.id, p))}
              </li>
            )
          })}
        </ul>
      )}

      {semMarcacao.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-slate-500">{t('semMarcacaoAntigos')}</p>
          {semMarcacao.map((a, i) => (
            <div key={`${a.tipo}-${i}`} className="rounded-lg border border-base-border p-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{a.termo_id ? nomeNaTela(a.termo_id, a.rotulo) : rotulo(a.tipo)}</span>
                <button type="button" onClick={() => salvar(achados.filter((x) => x !== a))} aria-label={t('remover')} className="rounded-sm px-1.5 text-base text-slate-400 hover:text-red-300">
                  ×
                </button>
              </div>
              {camposOnde(a, (p) => salvar(achados.map((x) => (x === a ? { ...x, ...p } : x))))}
            </div>
          ))}
        </div>
      )}

      {termosSemMarcacao.length > 0 && (
        <div className="space-y-1.5" data-teste="termos-sem-marcacao">
          <p className="text-[11px] text-slate-500">{t('termosSemMarcacao')}</p>
          <div className="flex flex-wrap gap-1.5">
            {termosSemMarcacao.map((id) => {
              const v = vocabulario.find((x) => x.id === id)
              const nome = v ? nomeNoIdioma(v, idioma).nome : `#${id}`
              return (
                <span key={id} className="inline-flex items-center gap-1 rounded-full border border-base-border bg-white/5 px-2 py-0.5 text-xs text-ink">
                  {nome}
                  <button type="button" onClick={() => onChange({ ...form, termos: form.termos.filter((x) => x !== id), achados_detalhe: v ? tirarNomeDoTexto(form.achados_detalhe, v.termo) : form.achados_detalhe })}
                          aria-label={t('removerTermo', { nome })} className="text-slate-400 hover:text-red-300">×</button>
                </span>
              )
            })}
          </div>
        </div>
      )}

      {/* texto livre antigo (a secao "Achados detalhados" saiu): so aparece
          se a ficha ja tinha conteudo, para nada se perder */}
      {form.achados_detalhe.trim() && (
        <div>
          <p className="mb-1 text-[11px] text-slate-500">{t('textoAntigo')}</p>
          <textarea
            maxLength={8000}
            value={form.achados_detalhe}
            onChange={(e) => onChange({ ...form, achados_detalhe: e.target.value })}
            rows={2}
            className="w-full rounded-lg border border-base-border bg-white/5 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand"
          />
        </div>
      )}

      {curationId !== undefined && (
        <InformacoesAdicionaisFicha
          key={curationId}
          curationId={curationId}
          texto={form.informacoes_adicionais ?? ''}
          onTexto={(texto) => onChange({ ...form, informacoes_adicionais: texto })}
        />
      )}
    </div>
  )
}
