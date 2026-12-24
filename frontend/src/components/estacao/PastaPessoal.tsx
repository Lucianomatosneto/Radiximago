'use client'

/**
 * PASTA PESSOAL NA ESTACAO (01/12/2026, pedido do Luciano: "aquisicoes gerando
 * diversas imagens em rotacao superior, inferior, direita, esquerda ...
 * escolher quantas imagens ... estas devem ficar salvas na pasta daquele
 * estudo do usuario que fez").
 *
 * Duas partes do painel da direita:
 *  1. AQUISICAO EM ROTACAO: quantas fotos do 3D para cada lado e o passo em
 *     graus; a Estacao gira, fotografa e manda para a pasta;
 *  2. MINHA PASTA DESTE ESTUDO: o que a pessoa ja gerou (reformatacoes e
 *     rotacoes), com o espaco usado; ver (passador de imagens), abrir na
 *     Estacao, baixar ZIP e apagar.
 * So quem gerou ve (o servidor confere em cada pedido). Qualquer perfil que
 * pode abrir a tomografia pode gerar.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, Download, Eye, FileText, FolderOpen, Play, Pause, RotateCw, Trash, X } from 'lucide-react'
import { useConfirmacao } from '../useConfirmacao'
import { useLugarDaJanela } from '../useLugarDaJanela'
import { janelaPorCima } from '../../lib/digitando'
import { comporFilmePng } from '../../lib/estacao/filme'
import { Secao } from './partes'
import {
  DIRECOES, MAX_POR_DIRECAO, PASSO_MAX, limparPasso, limparQuantidades, planoDeTomadas, rotuloDaTomada, totalTomadas,
  type Quantidades, type Tomada,
} from '../../lib/estacao/rotacao'
import { BOTAO_PRINCIPAL, CAMPO, SUCESSO } from './estilo'
import { etiquetaIdioma } from '../../lib/idioma'

const API = process.env.NEXT_PUBLIC_API_URL

export interface ItemPasta {
  id: number
  tipo: 'reformatacao' | 'rotacao3d' | 'panoramica' | 'recorte' | 'angulo3d' | 'filme'
  nome: string
  estudo_uid: string
  serie_uid: string
  numero_serie: number
  total_imagens: number
  bytes: number
  criado_em: string | null
  /** quando sai da pasta (prazo de guarda, LGPD - 04/12/2026) */
  expira_em?: string | null
  parametros: { rotulos?: string[]; passo_graus?: number; intervalo_mm?: number }
}

interface Uso {
  itens: ItemPasta[]
  bytes_usados: number
  limite_bytes: number
  dias_guarda?: number
  /** nome que a pessoa deu a esta Pasta do exame (11/12/2026) */
  nome_pasta?: string
}

/** C2 (11/12/2026, pedido do Luciano): os itens salvos ficam organizados em
 *  subpastas por tipo dentro da "Pasta do exame". As de 3D juntam rotação e
 *  ângulos 3D. A ordem aqui e a ordem mostrada na tela. */
const SUBPASTAS: { chave: string; tipos: ItemPasta['tipo'][] }[] = [
  { chave: 'reformatacoes', tipos: ['reformatacao'] },
  { chave: 'recortes', tipos: ['recorte'] },
  { chave: 'panoramicas', tipos: ['panoramica'] },
  { chave: 'tresD', tipos: ['rotacao3d', 'angulo3d'] },
  { chave: 'filmes', tipos: ['filme'] },
]

// Grupo E (13/12/2026): layouts do filme (colunas x linhas) — os MESMOS do
// servidor (prancha_cortes.LAYOUTS_FILME).
const LAYOUTS_FILME: [number, number][] = [[1, 1], [1, 2], [2, 1], [2, 2], [2, 3], [3, 3], [3, 4], [4, 5]]

/** "04/12/2027" (data em que o item sai da pasta) */
export function dataCurta(iso: string | null | undefined, idioma: 'pt' | 'en' = 'pt'): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(idioma === 'en' ? 'en-GB' : etiquetaIdioma(idioma))
}

export interface PropsPasta {
  estudo: string
  /** serie de origem (a tomografia aberta) */
  serie: string | null
  /** volume pronto: libera a aquisicao */
  pronto: boolean
  /** gira o 3D e devolve as fotos PNG (lib/estacao/cena.ts) */
  capturar: (tomadas: Tomada[], aoProgresso: (n: number) => void) => Promise<Blob[]>
  /** muda quando outra parte da tela salvou algo na pasta (recarrega a lista) */
  versao: number
  /** abre uma serie da pasta na Estacao */
  onAbrirSerie: (estudo: string, serie: string) => void
}

/** "12,5 MB" */
export function tamanhoLegivel(bytes: number, idioma: 'pt' | 'en' = 'pt'): string {
  const unidades = ['B', 'KB', 'MB', 'GB']
  let v = Math.max(0, bytes)
  let u = 0
  while (v >= 1024 && u < unidades.length - 1) {
    v /= 1024
    u += 1
  }
  const casas = u === 0 || v >= 100 ? 0 : 1
  return `${v.toLocaleString(etiquetaIdioma(idioma), { maximumFractionDigits: casas })} ${unidades[u]}`
}

const campo = CAMPO

export default function PastaPessoal({ estudo, serie, pronto, capturar, versao, onAbrirSerie }: PropsPasta) {
  const t = useTranslations('Estacao.pasta')
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao({ classe: 'tela-estacao' }) // pergunta com o tema escuro da Estacao
  const [qtd, setQtd] = useState<Quantidades>({ esquerda: 3, direita: 3, cima: 0, baixo: 0 })
  const [passo, setPasso] = useState(10)
  const [nome, setNome] = useState('')
  const [progresso, setProgresso] = useState<{ feitas: number; total: number; enviando: boolean } | null>(null)
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  const [uso, setUso] = useState<Uso | null>(null)
  const [erroLista, setErroLista] = useState(false)
  const [vendo, setVendo] = useState<ItemPasta | null>(null)
  // Grupo E (13/12/2026): montador de FILME de impressão — escolher imagens
  // dos itens da pasta + um layout, e gerar o PDF (GET /pasta/filme).
  const [filmeAberto, setFilmeAberto] = useState(false)
  const [filmeSel, setFilmeSel] = useState<Set<number>>(new Set())
  const [filmeLayout, setFilmeLayout] = useState<[number, number]>([2, 2])
  const [filmeNome, setFilmeNome] = useState('')
  const [gerandoFilme, setGerandoFilme] = useState(false)
  // Fase 2b (13/12/2026): prévia das imagens já arrumadas na grade escolhida,
  // antes de gerar o PDF. previa=null → ainda não pré-visualizou.
  const [previa, setPrevia] = useState<string[] | null>(null)
  const [carregandoPrevia, setCarregandoPrevia] = useState(false)
  const [salvandoFilme, setSalvandoFilme] = useState(false)
  const previaUrls = useRef<string[]>([])
  const gradePrevia = useRef<HTMLDivElement>(null)
  // C part 2 (11/12/2026): nome que a pessoa deu a esta Pasta do exame.
  const [nomePasta, setNomePasta] = useState('')

  const carregar = useCallback(async () => {
    try {
      const r = await fetch(`${API}/pasta?estudo=${encodeURIComponent(estudo)}`, { credentials: 'include' })
      if (!r.ok) throw new Error(String(r.status))
      setUso(await r.json())
      setErroLista(false)
    } catch {
      setErroLista(true)
    }
  }, [estudo])

  useEffect(() => {
    void carregar()
  }, [carregar, versao])

  // Fase 2b: libera as miniaturas da prévia quando o componente sai de cena.
  useEffect(() => () => { previaUrls.current.forEach((u) => URL.revokeObjectURL(u)) }, [])

  // mantem o campo em sincronia com o servidor (so quando o valor salvo muda,
  // nao atrapalha quem esta digitando)
  useEffect(() => {
    setNomePasta(uso?.nome_pasta ?? '')
  }, [uso?.nome_pasta])

  async function salvarNomePasta() {
    const valor = nomePasta.trim()
    if (valor === (uso?.nome_pasta ?? '')) return
    try {
      await fetch(`${API}/pasta/nome`, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estudo, nome: valor }),
      })
      void carregar()
    } catch {
      /* silencioso: o nome e so um rotulo pessoal */
    }
  }

  const limpas = limparQuantidades(qtd)
  const total = totalTomadas(limpas)

  async function adquirir() {
    setMensagem('')
    setErro('')
    if (!serie) return
    const tomadas = planoDeTomadas(limpas, limparPasso(passo))
    const ok = await pedirConfirmacao({
      titulo: t('rotacao.confirmarTitulo'),
      texto: t('rotacao.confirmarTexto', { total: tomadas.length, passo: limparPasso(passo) }),
      botao: t('rotacao.confirmarBotao'),
      cancelar: t('cancelar'),
    })
    if (!ok) return
    setProgresso({ feitas: 0, total: tomadas.length, enviando: false })
    try {
      const fotos = await capturar(tomadas, (feitas) => setProgresso({ feitas, total: tomadas.length, enviando: false }))
      setProgresso({ feitas: tomadas.length, total: tomadas.length, enviando: true })
      const nomes = { frente: t('direcao.frente'), esquerda: t('direcao.esquerda'), direita: t('direcao.direita'), cima: t('direcao.cima'), baixo: t('direcao.baixo') }
      const corpo = new FormData()
      corpo.append('dados', JSON.stringify({
        serie_uid: serie,
        nome: nome.trim(),
        passo_graus: limparPasso(passo),
        ...limpas,
        rotulos: tomadas.map((tm) => rotuloDaTomada(tm, nomes)),
      }))
      fotos.forEach((f, i) => corpo.append('imagens', f, `rotacao-${String(i + 1).padStart(3, '0')}.png`))
      const r = await fetch(`${API}/pasta/rotacao`, { method: 'POST', credentials: 'include', body: corpo })
      const dados = await r.json().catch(() => ({}))
      if (!r.ok) {
        setErro(typeof dados?.detail === 'string' ? dados.detail : t('erro'))
        return
      }
      setMensagem(t('rotacao.pronta', { total: dados.total_imagens }))
      void carregar()
    } catch {
      setErro(t('erro'))
    } finally {
      setProgresso(null)
    }
  }

  // ZIP das imagens ou PRANCHA DE CORTES em PDF (05/12/2026: numerados, com regua)
  async function baixar(item: ItemPasta, formato: 'zip' | 'prancha' = 'zip') {
    setErro('')
    try {
      const caminho = formato === 'zip' ? `${API}/pasta/${item.id}/zip` : `${API}/pasta/${item.id}/prancha?por_folha=12`
      const r = await fetch(caminho, { credentials: 'include' })
      if (!r.ok) throw new Error(String(r.status))
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = formato === 'zip' ? `radix-pasta-${item.id}.zip` : `radix-prancha-cortes-${item.id}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      setErro(t('erroBaixar'))
    }
  }

  function limparPrevia() {
    previaUrls.current.forEach((u) => URL.revokeObjectURL(u))
    previaUrls.current = []
    setPrevia(null)
  }

  function alternarFilme(id: number) {
    limparPrevia() // mudou a escolha: a prévia antiga não vale mais
    setFilmeSel((atual) => {
      const novo = new Set(atual)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })
  }

  function escolherLayout(c: number, l: number) {
    limparPrevia() // mudou o formato: refaz a prévia
    setFilmeLayout([c, l])
  }

  const lugar = useLugarDaJanela()
  const filmeRef = useRef<HTMLDivElement>(null)
  const fecharFilmeRef = useRef(() => {})
  fecharFilmeRef.current = fecharFilme
  // RDX-122: o Esc vale com o foco em qualquer lugar, e e so desta janela
  useEffect(() => {
    if (!filmeAberto) return
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || janelaPorCima(filmeRef.current)) return
      e.preventDefault()
      e.stopPropagation()
      fecharFilmeRef.current()
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
  }, [filmeAberto])

  function fecharFilme() {
    limparPrevia()
    setFilmeAberto(false)
  }

  async function montarPrevia() {
    if (!uso) return
    const ids = [...filmeSel]
    if (!ids.length) { setErro(t('filme.semSelecao')); return }
    setCarregandoPrevia(true)
    setErro('')
    const quadros = filmeLayout[0] * filmeLayout[1]
    const itensSel = ids
      .map((id) => uso.itens.find((it) => it.id === id))
      .filter((it): it is ItemPasta => Boolean(it))
    const novas: string[] = []
    try {
      for (const it of itensSel) {
        for (let k = 1; k <= it.total_imagens && novas.length < quadros; k++) {
          const r = await fetch(`${API}/pasta/${it.id}/imagem/${k}`, { credentials: 'include' })
          if (!r.ok) continue
          novas.push(URL.createObjectURL(await r.blob()))
        }
        if (novas.length >= quadros) break
      }
      if (!novas.length) throw new Error('vazio')
      limparPrevia()
      previaUrls.current = novas
      setPrevia(novas)
    } catch {
      novas.forEach((u) => URL.revokeObjectURL(u))
      setErro(t('filme.erroPrevia'))
    } finally {
      setCarregandoPrevia(false)
    }
  }

  async function gerarFilme() {
    const ids = [...filmeSel]
    if (!ids.length) { setErro(t('filme.semSelecao')); return }
    setGerandoFilme(true)
    setErro('')
    try {
      const qs = new URLSearchParams()
      ids.forEach((id) => qs.append('item', String(id)))
      qs.set('colunas', String(filmeLayout[0]))
      qs.set('linhas', String(filmeLayout[1]))
      if (filmeNome.trim()) qs.set('titulo', filmeNome.trim())
      const r = await fetch(`${API}/pasta/filme?${qs.toString()}`, { credentials: 'include' })
      if (!r.ok) throw new Error(String(r.status))
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = 'radix-filme.pdf'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      fecharFilme()
    } catch {
      setErro(t('filme.erro'))
    } finally {
      setGerandoFilme(false)
    }
  }

  async function salvarFilme() {
    const ids = [...filmeSel]
    if (!ids.length || !previa) { setErro(t('filme.precisaPrevia')); return }
    if (!serie) { setErro(t('filme.erroSalvar')); return }
    const imgs = gradePrevia.current ? Array.from(gradePrevia.current.querySelectorAll('img')) : []
    if (!imgs.length) { setErro(t('filme.precisaPrevia')); return }
    setSalvandoFilme(true)
    setErro('')
    try {
      const png = await comporFilmePng(imgs, filmeLayout[0], filmeLayout[1])
      const corpo = new FormData()
      corpo.append('dados', JSON.stringify({
        serie_uid: serie, nome: filmeNome.trim(), colunas: filmeLayout[0], linhas: filmeLayout[1], itens: ids,
      }))
      corpo.append('imagem', png, 'radix-filme.png')
      const r = await fetch(`${API}/pasta/filme/salvar`, { method: 'POST', credentials: 'include', body: corpo })
      if (!r.ok) throw new Error(String(r.status))
      setMensagem(t('filme.salvo'))
      fecharFilme()
      await carregar() // a lista recarrega com o filme novo em "Filmes"
    } catch {
      setErro(t('filme.erroSalvar'))
    } finally {
      setSalvandoFilme(false)
    }
  }

  async function apagar(item: ItemPasta) {
    setErro('')
    const ok = await pedirConfirmacao({
      titulo: t('apagarTitulo'),
      texto: t('apagarTexto', { nome: item.nome || t(`tipo.${item.tipo}`), total: item.total_imagens }),
      botao: t('apagarBotao'),
      cancelar: t('cancelar'),
    })
    if (!ok) return
    const r = await fetch(`${API}/pasta/${item.id}`, { method: 'DELETE', credentials: 'include' }).catch(() => null)
    if (!r?.ok) {
      setErro(t('erroApagar'))
      return
    }
    if (vendo?.id === item.id) setVendo(null)
    void carregar()
  }

  const ocupado = progresso !== null
  const pct = uso ? Math.min(100, (uso.bytes_usados / Math.max(1, uso.limite_bytes)) * 100) : 0

  return (
    <>
      <Secao titulo={t('rotacao.secao')}>
        <p className="text-[11px] leading-relaxed text-slate-400">{t('rotacao.dica')}</p>
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          {DIRECOES.map((d) => (
            <label key={d} className="block text-slate-400">
              {t(`rotacao.${d}`)}
              <input
                type="number" min={0} max={MAX_POR_DIRECAO} step={1} value={qtd[d]}
                onChange={(e) => setQtd({ ...qtd, [d]: Number(e.target.value) })}
                className={campo}
              />
            </label>
          ))}
          <label className="block text-slate-400">
            {t('rotacao.passo')}
            <input type="number" min={1} max={PASSO_MAX} step={1} value={passo} onChange={(e) => setPasso(Number(e.target.value))} className={campo} />
          </label>
          <label className="block text-slate-400">
            {t('nome')}
            <input type="text" maxLength={40} value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t('rotacao.nomeExemplo')}
              className={`${campo} font-sans placeholder:text-slate-500`} />
          </label>
        </div>
        <p className="font-mono text-[11px] text-slate-300" role="status">
          {t('rotacao.resumo', { total, passo: limparPasso(passo), maxH: limpas.esquerda * limparPasso(passo), maxD: limpas.direita * limparPasso(passo) })}
        </p>
        <button
          type="button"
          onClick={() => void adquirir()}
          disabled={!pronto || !serie || ocupado}
          className={BOTAO_PRINCIPAL}
        >
          <RotateCw aria-hidden="true" className="h-4 w-4" />
          {progresso
            ? progresso.enviando ? t('rotacao.enviando') : t('rotacao.capturando', { feitas: progresso.feitas, total: progresso.total })
            : t('rotacao.botao')}
        </button>
        {mensagem && <p role="status" className={`text-xs ${SUCESSO}`}>{mensagem}</p>}
      </Secao>

      <Secao titulo={t('secao', { n: uso?.itens.length ?? 0 })}>
        {erro && <p role="alert" className="text-xs text-red-300">{erro}</p>}
        {erroLista && <p role="status" className="text-xs text-amber-200">{t('erroLista')}</p>}
        {uso && (
          <label className="block text-xs text-slate-400">
            {t('nomePasta')}
            <input type="text" maxLength={60} value={nomePasta}
              onChange={(e) => setNomePasta(e.target.value)}
              onBlur={() => void salvarNomePasta()}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void salvarNomePasta() } }}
              placeholder={t('nomePastaExemplo')}
              className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 text-slate-100" />
          </label>
        )}
        {uso && (
          <div className="space-y-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={t('espaco')}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
              <div className={`h-full rounded-full ${pct > 90 ? 'bg-amber-400' : 'bg-slate-300/80'}`} style={{ width: `${pct}%` }} />
            </div>
            <p className="text-[11px] text-slate-500">
              {t('espacoUsado', { usado: tamanhoLegivel(uso.bytes_usados), limite: tamanhoLegivel(uso.limite_bytes) })}
            </p>
          </div>
        )}
        {uso?.dias_guarda && (
          <p className="text-[11px] leading-snug text-slate-500">{t('prazo', { anos: Math.round(uso.dias_guarda / 365) })}</p>
        )}
        {uso && uso.itens.length === 0 && <p className="text-xs text-slate-400">{t('vazia')}</p>}
        {uso && uso.itens.length > 0 && (
          <button
            type="button"
            onClick={() => { setErro(''); setFilmeAberto(true) }}
            className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs text-slate-200 hover:border-white/25 hover:text-white"
          >
            <FileText aria-hidden="true" className="h-3.5 w-3.5" />{t('filme.botao')}
          </button>
        )}
        {uso && uso.itens.length > 0 && (
          <div className="space-y-3" aria-label={t('lista')}>
            {SUBPASTAS.map(({ chave, tipos }) => {
              const itens = uso.itens.filter((it) => tipos.includes(it.tipo))
              if (itens.length === 0) return null
              return (
                <div key={chave}>
                  <h4 className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <FolderOpen aria-hidden="true" className="h-3.5 w-3.5" />
                    {t(`subpasta.${chave}`)} <span className="font-mono text-slate-500">({itens.length})</span>
                  </h4>
                  <ul className="space-y-1">
                    {itens.map((it) => {
                      // 13/12/2026 (C5): itens que são séries de tomografia com
                      // ≥10 cortes (reformatação e recorte) podem ser ARRASTADOS
                      // para o centro da workstation para abrir como volume.
                      const abrivel = (it.tipo === 'reformatacao' || it.tipo === 'recorte') && it.total_imagens >= 10
                      return (
                      <li
                        key={it.id}
                        draggable={abrivel}
                        onDragStart={abrivel ? (e) => {
                          e.dataTransfer.setData('application/x-radix-pasta', JSON.stringify({ estudo: it.estudo_uid, serie: it.serie_uid }))
                          e.dataTransfer.effectAllowed = 'copy'
                        } : undefined}
                        title={abrivel ? t('arrastarAbrir') : undefined}
                        className={`rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1.5 text-xs ${abrivel ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      >
                        <p className="truncate text-slate-200">
                          {t('item', { tipo: t(`tipo.${it.tipo}`), nome: it.nome || t('semNome'), total: it.total_imagens })}
                        </p>
                        {dataCurta(it.expira_em) && (
                          <p className="text-[10px] text-slate-500">{t('expira', { data: dataCurta(it.expira_em) as string })}</p>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          <button type="button" onClick={() => setVendo(it)} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-100 hover:bg-white/10">
                            <Eye aria-hidden="true" className="h-3.5 w-3.5" />{t('ver')}
                          </button>
                          {abrivel && (
                            <button type="button" onClick={() => onAbrirSerie(it.estudo_uid, it.serie_uid)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-100 hover:bg-white/10">
                              <FolderOpen aria-hidden="true" className="h-3.5 w-3.5" />{t('abrir')}
                            </button>
                          )}
                          <button type="button" onClick={() => void baixar(it)} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-white/10">
                            <Download aria-hidden="true" className="h-3.5 w-3.5" />ZIP
                          </button>
                          <button type="button" onClick={() => void baixar(it, 'prancha')} title={t('pranchaDica')}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-white/10">
                            <FileText aria-hidden="true" className="h-3.5 w-3.5" />{t('prancha')}
                          </button>
                          <button type="button" onClick={() => void apagar(it)} aria-label={t('apagarRotulo', { nome: it.nome || t(`tipo.${it.tipo}`) })}
                            className="ml-auto rounded px-1.5 py-0.5 text-red-300/80 hover:bg-red-500/15">
                            <Trash aria-hidden="true" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </Secao>
      {vendo && <Passador item={vendo} onFechar={() => setVendo(null)} />}
      {filmeAberto && uso && lugar && createPortal(
        <div ref={filmeRef} className="tela-estacao fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={t('filme.titulo')}>
          <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h3 className="text-sm font-semibold">{t('filme.titulo')}</h3>
              <button type="button" onClick={fecharFilme} aria-label={t('filme.fechar')} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-xs">
              <p className="mb-1 font-semibold text-slate-300">{t('filme.escolha')}</p>
              <ul className="mb-3 space-y-1" role="group" aria-label={t('filme.escolha')}>
                {uso.itens.map((it) => (
                  <li key={it.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-white/5">
                      <input type="checkbox" checked={filmeSel.has(it.id)} onChange={() => alternarFilme(it.id)} className="accent-brand" />
                      <span className="truncate">{t('item', { tipo: t(`tipo.${it.tipo}`), nome: it.nome || t('semNome'), total: it.total_imagens })}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="mb-1 font-semibold text-slate-300">{t('filme.layout')}</p>
              <div className="mb-3 grid grid-cols-4 gap-1.5" role="group" aria-label={t('filme.layout')}>
                {LAYOUTS_FILME.map(([c, l]) => {
                  const ativo = filmeLayout[0] === c && filmeLayout[1] === l
                  return (
                    <button key={`${c}x${l}`} type="button" onClick={() => escolherLayout(c, l)} aria-pressed={ativo}
                      className={`rounded-lg border px-1 py-1.5 font-mono text-[11px] ${ativo ? 'border-brand-300/60 bg-brand-300/15 text-white' : 'border-white/10 text-slate-300 hover:border-white/25'}`}>
                      {c}×{l}
                    </button>
                  )
                })}
              </div>
              <label className="block text-slate-400">
                {t('filme.nome')}
                <input type="text" maxLength={90} value={filmeNome} onChange={(e) => setFilmeNome(e.target.value)} placeholder={t('filme.nomeExemplo')}
                  className={`${CAMPO} font-sans placeholder:text-slate-500`} />
              </label>
              <p className="mt-2 text-[11px] leading-snug text-slate-500">{t('filme.aviso')}</p>
              <button type="button" onClick={() => void montarPrevia()} disabled={carregandoPrevia || filmeSel.size === 0}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-slate-200 enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-40">
                <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                {carregandoPrevia ? t('filme.previaCarregando') : t('filme.previa', { n: filmeLayout[0] * filmeLayout[1] })}
              </button>
              {previa && (
                <div ref={gradePrevia} className="mt-2 grid gap-0.5 rounded-lg bg-black p-1" style={{ gridTemplateColumns: `repeat(${filmeLayout[0]}, minmax(0, 1fr))` }}
                  role="group" aria-label={t('filme.previaTitulo')}>
                  {Array.from({ length: filmeLayout[0] * filmeLayout[1] }).map((_, i) => (
                    <div key={i} className="relative aspect-square overflow-hidden bg-slate-900">
                      {previa[i]
                        ? <img src={previa[i]} alt={t('filme.previaAlt', { n: i + 1 })} className="h-full w-full object-contain" />
                        : <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-slate-700">·</span>}
                    </div>
                  ))}
                </div>
              )}
              {erro && <p className="mt-2 text-[11px] text-red-300">{erro}</p>}
            </div>
            <div className="space-y-2 border-t border-white/10 px-4 py-3">
              <button type="button" onClick={() => void salvarFilme()} disabled={salvandoFilme || !previa}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand-300/50 bg-brand-300/10 px-2 py-2 text-brand-50 enabled:hover:bg-brand-hover/20 disabled:opacity-40">
                <FolderOpen aria-hidden="true" className="h-4 w-4" />
                {salvandoFilme ? t('filme.salvando') : t('filme.salvar')}
              </button>
              <button type="button" onClick={() => void gerarFilme()} disabled={gerandoFilme || filmeSel.size === 0} className={BOTAO_PRINCIPAL}>
                {gerandoFilme ? t('filme.gerando') : t('filme.gerar', { n: filmeSel.size })}
              </button>
            </div>
          </div>
        </div>,
        lugar,
      )}
      {quadroConfirmacao}
    </>
  )
}

/**
 * PASSADOR: mostra as imagens de um item, uma por vez (setas, barra e
 * "tocar", que passa sozinho como um filme). Cada imagem vem do servidor
 * (so o dono recebe) e vira um endereco local do navegador.
 */
export function Passador({ item, onFechar, inicial = 1 }: { item: ItemPasta; onFechar: () => void; inicial?: number }) {
  const t = useTranslations('Estacao.pasta')
  const lugar = useLugarDaJanela()
  const [n, setN] = useState(Math.min(Math.max(1, inicial), Math.max(1, item.total_imagens)))
  const [tocando, setTocando] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const [falhou, setFalhou] = useState(false)
  const cache = useRef(new Map<number, string>())

  useEffect(() => {
    const guardado = cache.current
    return () => guardado.forEach((u) => URL.revokeObjectURL(u))
  }, [])

  useEffect(() => {
    let vivo = true
    const pronto = cache.current.get(n)
    if (pronto) {
      setUrl(pronto)
      return
    }
    fetch(`${API}/pasta/${item.id}/imagem/${n}`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status))
        const u = URL.createObjectURL(await r.blob())
        cache.current.set(n, u)
        if (vivo) {
          setUrl(u)
          setFalhou(false)
        }
      })
      .catch(() => vivo && setFalhou(true))
    return () => {
      vivo = false
    }
  }, [item.id, n])

  useEffect(() => {
    if (!tocando) return
    const id = setInterval(() => setN((x) => (x % item.total_imagens) + 1), 250)
    return () => clearInterval(id)
  }, [tocando, item.total_imagens])

  const rotulo = item.parametros?.rotulos?.[n - 1]
  const ir = (d: number) => setN((x) => Math.min(item.total_imagens, Math.max(1, x + d)))
  // portal: fora do painel (o efeito vidro do painel prenderia a janela dentro dele)
  if (!lugar) return null
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('passador', { nome: item.nome || t(`tipo.${item.tipo}`) })}
      className="tela-estacao fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onFechar()
        if (e.key === 'ArrowLeft') ir(-1)
        if (e.key === 'ArrowRight') ir(1)
      }}
    >
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 rounded-2xl border border-white/10 bg-slate-950/90 p-4 shadow-2xl">
        <div className="flex items-center gap-2 text-sm text-slate-200">
          <span className="min-w-0 flex-1 truncate">{item.nome || t(`tipo.${item.tipo}`)}</span>
          <button type="button" onClick={onFechar} aria-label={t('fechar')} autoFocus className="rounded p-1 hover:bg-white/10">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <div className="flex min-h-[240px] flex-1 items-center justify-center overflow-hidden rounded-lg bg-black">
          {falhou ? (
            <p role="alert" className="text-xs text-red-300">{t('erroImagem')}</p>
          ) : url ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagem local (blob:) do proprio usuario
            <img src={url} alt={t('imagemAlt', { n, total: item.total_imagens, rotulo: rotulo ?? '' })} className="max-h-[65vh] max-w-full object-contain" />
          ) : (
            <p className="text-xs text-slate-400">{t('carregando')}</p>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <button type="button" onClick={() => ir(-1)} aria-label={t('anterior')} className="rounded p-1 hover:bg-white/10"><ChevronLeft aria-hidden="true" className="h-4 w-4" /></button>
          <button type="button" onClick={() => setTocando(!tocando)} aria-label={tocando ? t('pausar') : t('tocar')} className="rounded p-1 hover:bg-white/10">
            {tocando ? <Pause aria-hidden="true" className="h-4 w-4" /> : <Play aria-hidden="true" className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => ir(1)} aria-label={t('proxima')} className="rounded p-1 hover:bg-white/10"><ChevronRight aria-hidden="true" className="h-4 w-4" /></button>
          <input type="range" min={1} max={item.total_imagens} value={n} onChange={(e) => setN(Number(e.target.value))} aria-label={t('qualImagem')}
            className="flex-1 accent-slate-300" />
          <span className="shrink-0 whitespace-nowrap font-mono" aria-live="polite">{n}/{item.total_imagens}{rotulo ? ` · ${rotulo}` : ''}</span>
        </div>
      </div>
    </div>,
    lugar,
  )
}
