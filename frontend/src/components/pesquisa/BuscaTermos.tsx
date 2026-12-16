'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { normalizarBusca, procurarNoCatalogo, token, type ItemCatalogo, type TermoBusca } from '../../lib/catalogoTermos'
import { fetchOuNulo } from '../../lib/fetchSeguro'

/** Sugestao que veio pelo DeCS (fase F5, 07/12/2026): o texto do DeCS que
 *  bateu com o que foi digitado, em que idioma, e o codigo do descritor. */
type SugestaoDecs = ItemCatalogo & { decs: { descritor: string; texto: string; idioma: string; situacao: string } }
const MIN_LETRAS_DECS = 3

const LIMITE_SUGESTOES = 50

/**
 * Caixa de BUSCA POR TERMOS com sugestoes enquanto se digita (padrao dos
 * buscadores modernos - "autocomplete"):
 *   - digite as iniciais: aparecem os termos que combinam (sem acento,
 *     iniciais de qualquer palavra, sinonimos);
 *   - ↑/↓ escolhem, Enter adiciona, Esc fecha, Backspace no campo vazio
 *     tira o ultimo termo;
 *   - cada termo escolhido vira uma "etiqueta" (chip) com ✕.
 * Usada na Pesquisa avancada (catalogo completo) e na Curadoria (termos do
 * vocabulario ligados a ficha).
 */
export default function BuscaTermos({
  catalogo,
  selecionados,
  onChange,
  permitirTexto = false,
  onCriar,
  placeholder,
  rotuloCampo,
  estilo,
  multilingue = false,
  autoFoco = false,
}: {
  catalogo: ItemCatalogo[]
  selecionados: TermoBusca[]
  onChange: (termos: TermoBusca[]) => void
  /** oferece "procurar as palavras nos textos" quando nada combina exatamente */
  permitirTexto?: boolean
  /**
   * Curadoria (27/10/2026): quando o termo nao existe, oferece "Acrescentar
   * '...' ao vocabulario". Devolve o termo criado (ou uma mensagem de erro).
   */
  onCriar?: (texto: string) => Promise<TermoBusca | string>
  placeholder: string
  rotuloCampo: string
  estilo?: React.CSSProperties
  /**
   * Busca do estudante (DeCS F5, 07/12/2026): tambem sugere termos do Radix
   * achados pelo DeCS em pt, en, es ou fr (GET /vocabulario/sugestoes-multilingue,
   * no maximo 10). Cada sugestao diz por qual texto do DeCS foi achada.
   */
  multilingue?: boolean
  /**
   * Pesquisa avancada (15/12/2026): foca o campo ao montar, para a pessoa ja
   * poder digitar assim que a tela abre. Nos outros usos fica desligado.
   */
  autoFoco?: boolean
}) {
  const t = useTranslations('BuscaTermos')
  // idioma da interface (pt/en/es/fr): a Pesquisa avancada so sugere termos do
  // DeCS no idioma do site (08/12/2026). Nao reduz quais imagens sao achadas -
  // a ligacao com as imagens e sempre pelo codigo do descritor, nao pelo termo.
  const idiomaDaTela = useLocale()
  const id = useId()
  const [consulta, setConsulta] = useState('')
  const [aberto, setAberto] = useState(false)
  const [cursor, setCursor] = useState(0)
  const campoRef = useRef<HTMLInputElement>(null)
  const [criando, setCriando] = useState(false)
  const [erroCriar, setErroCriar] = useState('')
  const [pelaDecs, setPelaDecs] = useState<SugestaoDecs[]>([])

  // pede ao servidor so depois de uma pausa na digitacao (250 ms)
  useEffect(() => {
    const texto = consulta.trim()
    if (!multilingue || texto.length < MIN_LETRAS_DECS) {
      setPelaDecs([])
      return
    }
    let valido = true
    const espera = setTimeout(async () => {
      const r = await fetchOuNulo(
        `${process.env.NEXT_PUBLIC_API_URL}/vocabulario/sugestoes-multilingue?q=${encodeURIComponent(texto)}&idioma=${idiomaDaTela}`,
        { credentials: 'include' },
      )
      if (!valido || !r?.ok) return
      const d = await r.json().catch(() => null)
      const lista: SugestaoDecs[] = (Array.isArray(d?.sugestoes) ? d.sugestoes : []).map(
        (x: { termo_id: number; termo: string; descritor: string; texto_digitado_bateu_com: string; idioma: string; situacao_ligacao: string }) => ({
          tipo: 'vocab' as const,
          valor: String(x.termo_id),
          rotulo: x.termo,
          chaves: [],
          decs: { descritor: x.descritor, texto: x.texto_digitado_bateu_com, idioma: x.idioma, situacao: x.situacao_ligacao },
        }),
      )
      if (valido) setPelaDecs(lista)
    }, 250)
    return () => {
      valido = false
      clearTimeout(espera)
    }
  }, [consulta, multilingue, idiomaDaTela])

  const escolhidos = new Set(selecionados.map(token))
  // 01/11/2026: ate LIMITE_SUGESTOES (antes 12) com rolagem; se houver mais,
  // aviso "continue digitando para refinar"
  const totalNoCatalogo = useMemo(
    () => procurarNoCatalogo(catalogo, consulta, Number.MAX_SAFE_INTEGER).filter((i) => !escolhidos.has(token(i))).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogo, consulta, selecionados],
  )
  const listaRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    listaRef.current?.querySelector<HTMLElement>(`[data-indice="${cursor}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])
  // 15/12/2026: ao abrir a tela (autoFoco), o campo ja fica selecionado e pronto
  // para digitar. Roda so na montagem e SO se nada ainda estiver focado, para
  // nao roubar o foco de quem ja clicou em outro campo enquanto a tela carrega.
  useEffect(() => {
    const nadaFocado = !document.activeElement || document.activeElement === document.body
    if (autoFoco && nadaFocado) campoRef.current?.focus()
  }, [autoFoco])
  const sugestoes = useMemo(() => {
    const achados: (ItemCatalogo | SugestaoDecs)[] = procurarNoCatalogo(catalogo, consulta, LIMITE_SUGESTOES).filter(
      (i) => !escolhidos.has(token(i)),
    )
    const texto = consulta.trim()
    // termos achados pelo DeCS que a procura local nao trouxe (outro idioma)
    const jaListados = new Set(achados.map(token))
    for (const d of pelaDecs) {
      if (!escolhidos.has(token(d)) && !jaListados.has(token(d))) {
        achados.push(d)
        jaListados.add(token(d))
      }
    }
    if (permitirTexto && texto.length >= 2) {
      achados.push({ tipo: 'texto', valor: texto, rotulo: texto, chaves: [] })
    }
    const igual = catalogo.some((i) => i.chaves.includes(normalizarBusca(texto)))
    if (onCriar && texto.length >= 2 && !igual) {
      achados.push({ tipo: 'novo', valor: texto, rotulo: texto, chaves: [] })
    }
    return achados
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogo, consulta, permitirTexto, selecionados, onCriar, pelaDecs])

  async function adicionar(item: TermoBusca) {
    if (item.tipo === 'novo') {
      if (!onCriar || criando) return
      setCriando(true)
      setErroCriar('')
      const criado = await onCriar(item.valor)
      setCriando(false)
      if (typeof criado === 'string') {
        setErroCriar(criado)
        return
      }
      item = criado
    }
    onChange([...selecionados, { tipo: item.tipo, valor: item.valor, rotulo: item.rotulo }])
    setConsulta('')
    setCursor(0)
    campoRef.current?.focus()
  }

  function tirar(alvo: TermoBusca) {
    onChange(selecionados.filter((s) => token(s) !== token(alvo)))
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && sugestoes.length) {
      e.preventDefault()
      setAberto(true)
      setCursor((c) => (c + 1) % sugestoes.length)
    } else if (e.key === 'ArrowUp' && sugestoes.length) {
      e.preventDefault()
      setCursor((c) => (c - 1 + sugestoes.length) % sugestoes.length)
    } else if (e.key === 'Enter' && aberto && sugestoes[cursor]) {
      e.preventDefault()
      e.stopPropagation()
      void adicionar(sugestoes[cursor])
    } else if (e.key === 'Escape') {
      setAberto(false)
    } else if (e.key === 'Backspace' && !consulta && selecionados.length) {
      tirar(selecionados[selecionados.length - 1])
    }
  }

  const corTipo: Record<string, string> = {
    grupo: 'border-rose-400/60 bg-rose-500/15 text-rose-800 dark:text-rose-100',
    achado: 'border-amber-400/60 bg-amber-500/15 text-amber-800 dark:text-amber-100',
    regiao: 'border-sky-400/60 bg-sky-500/15 text-sky-800 dark:text-sky-100',
    vocab: 'border-teal-400/60 bg-teal-500/15 text-teal-800 dark:text-teal-100',
    dentes: 'border-violet-400/60 bg-violet-500/15 text-violet-800 dark:text-violet-100',
    dente: 'border-violet-400/60 bg-violet-500/15 text-violet-800 dark:text-violet-100',
    novo: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-100',
    texto: 'border-slate-400/60 bg-slate-500/15 text-slate-800 dark:text-slate-100',
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-400">
        {rotuloCampo}
      </label>
      <div
        className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-base-border bg-base-surface2 px-2 py-1.5 focus-within:border-brand"
        style={estilo}
        // clicar em qualquer ponto da caixa poe o cursor no campo (atalho de
        // mouse; no teclado o proprio campo recebe o foco pelo Tab)
        role="presentation"
        onClick={() => campoRef.current?.focus()}
      >
        {selecionados.map((s) => (
          <span key={token(s)} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${corTipo[s.tipo]}`}>
            <span className="opacity-70">{t(`tipo.${s.tipo}`)}:</span> {s.rotulo}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                tirar(s)
              }}
              aria-label={t('tirar', { termo: s.rotulo })}
              className="ml-0.5 rounded-full px-1 hover:bg-black/10"
            >
              ✕
            </button>
          </span>
        ))}
        <input
          ref={campoRef}
          id={id}
          type="search"
          role="combobox"
          aria-expanded={aberto && sugestoes.length > 0}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          autoComplete="off"
          value={consulta}
          maxLength={150}
          onChange={(e) => {
            setConsulta(e.target.value)
            setErroCriar('')
            setAberto(true)
            setCursor(0)
          }}
          onFocus={() => setAberto(true)}
          onBlur={() => window.setTimeout(() => setAberto(false), 150)}
          onKeyDown={aoTeclar}
          placeholder={selecionados.length ? t('maisUm') : placeholder}
          className="min-w-[160px] flex-1 bg-transparent px-1 py-0.5 text-sm text-ink outline-hidden placeholder:text-slate-500"
        />
      </div>
      {erroCriar && (
        <p role="alert" className="mt-1 text-xs text-red-500">
          {erroCriar}
        </p>
      )}
      {aberto && consulta.trim() && (
        <ul
          ref={listaRef}
          id={`${id}-lista`}
          role="listbox"
          className="absolute z-40 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-base-border bg-base-surface p-1 shadow-2xl"
        >
          {sugestoes.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">{t('nada')}</li>}
          {sugestoes.map((s, i) => (
            <li
              key={token(s)}
              data-indice={i}
              role="option"
              aria-selected={i === cursor}
              onMouseDown={(e) => {
                e.preventDefault()
                void adicionar(s)
              }}
              onMouseEnter={() => setCursor(i)}
              className={`flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-1.5 text-sm ${i === cursor ? 'bg-brand/15' : ''}`}
            >
              <span className={`mt-0.5 shrink-0 rounded-full border px-1.5 text-[10px] font-semibold ${corTipo[s.tipo]}`}>{t(`tipo.${s.tipo}`)}</span>
              <span className="min-w-0">
                <span className="block text-ink">
                  {s.tipo === 'texto'
                    ? t('procurarTexto', { texto: s.rotulo })
                    : s.tipo === 'novo'
                      ? criando
                        ? t('criando')
                        : t('acrescentar', { texto: s.rotulo })
                      : s.rotulo}
                </span>
                {'decs' in s ? (
                  <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500" data-teste="sugestao-decs">
                    <span>{t('decs.encontradoPor', { texto: s.decs.texto, idioma: t(`decs.idiomas.${s.decs.idioma}`) })}</span>
                    <span className="rounded border border-teal-400/40 px-1 font-mono text-[10px] text-teal-700 dark:text-teal-200">
                      {s.decs.descritor}
                    </span>
                  </span>
                ) : (
                  'detalhe' in s && s.detalhe && <span className="block truncate text-[11px] text-slate-500">{s.detalhe}</span>
                )}
              </span>
            </li>
          ))}
          {pelaDecs.length > 0 && (
            <li role="presentation" className="px-3 py-1.5 text-[10px] text-slate-500">
              {t('decs.rodape')}
            </li>
          )}
          {totalNoCatalogo > LIMITE_SUGESTOES && (
            <li role="presentation" className="px-3 py-2 text-[11px] text-slate-500">
              {t('maisSugestoes', { mostrando: LIMITE_SUGESTOES, total: totalNoCatalogo })}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
