'use client'

/**
 * AULA GUIADA E MODO EXERCICIO DA TOMOGRAFIA (05/12/2026, Onda 2 do plano da
 * Estacao). O professor (perfis que criam grupos) monta um roteiro de passos:
 *  - CENA: o cruzamento das linhas (posicao em mm), quadros, janela,
 *    espessura e um texto; na apresentacao a Estacao vai sozinha ate la;
 *  - PERGUNTA: "clique na estrutura"; a resposta certa (o cruzamento das
 *    linhas quando o professor criou a pergunta + um raio) fica no SERVIDOR.
 * Quem participa dos grupos com que a aula foi compartilhada apresenta e
 * responde. A correcao e na hora e nada da resposta e guardado (decisao do
 * Luciano, LGPD). Rotas em backend/app/modules/aulas_router.py.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Box, ChevronLeft, ChevronRight, Circle, Crosshair, Egg, HelpCircle, Layers, MapPin, MoveUpRight, Play, Plus, Square, Trash, X } from 'lucide-react'
import { useConfirmacao } from '../useConfirmacao'
import { Pilula } from './partes'
import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CAMPO, SUCESSO } from './estilo'
import { detalheErro } from '../../lib/detalheErro'
import { caixaDaMarcacao, type FormaLesao } from '../../lib/estacao/marcacaoLesao'
import BuscaTermos from '../pesquisa/BuscaTermos'
import { DENTES_FDI, itensDoVocabulario, type TermoVocabularioApi } from '../../lib/catalogoTermos'
import { BotaoDefinicao, TextoDefinicao, useDefinicaoAchado } from '../visualizador/DefinicaoAchado'

/** geometria que a Estacao devolve quando o curador marca a lesao (Fase B) */
export interface GeomLesao {
  alvo: number[]
  raio_mm: number
  raio_b_mm?: number
  seta_cauda?: number[] | null
  normal: number[]
  cima: number[]
  plano_lesao: 'axial' | 'sagital' | 'coronal'
}

const API = process.env.NEXT_PUBLIC_API_URL
const PASSOS_MAX = 30

export interface EstadoTela {
  layout: 'quatro' | 'principal' | 'tres' | 'um'
  quadro: 'axial' | 'sagital' | 'coronal' | 'tresD'
  /** RDX-200: o plano do corpo que o quadro mostrava, quando nao e o do nome dele */
  mostra?: 'axial' | 'sagital' | 'coronal' | null
  janela: 'osso' | 'partesMoles' | 'dentes' | 'implante' | 'original'
  espessura_mm: number
  modo: 'mip' | 'media' | 'minip'
}

export interface PassoAula extends EstadoTela {
  tipo: 'cena' | 'pergunta'
  titulo: string
  texto: string
  centro: number[]
  resposta?: string
  alvo?: number[] | null
  raio_mm?: number
  /** tentativas que o aluno tem na pergunta (Fase A, 08/12/2026); o aluno ve
   *  este numero, mas nao a marcacao certa, que so aparece no fim da atividade */
  tentativas?: number
  // Fase B (08/12/2026): marcacao 3D da lesao. A geometria (alvo, raios, normal,
  // cima, cortes) vem da Estacao ao "Marcar na imagem"; so o dono/gabarito a ve.
  forma?: 'circulo' | 'oval' | 'seta' | 'retangulo'
  metodo?: 'centro' | 'inicio_fim' | 'caixa'
  plano_lesao?: 'axial' | 'sagital' | 'coronal'
  raio_b_mm?: number
  normal?: number[] | null
  cima?: number[] | null
  seta_cauda?: number[] | null
  corte_inicio?: number[] | null
  corte_fim?: number[] | null
  // caixa 3D (08/12/2026): os seis limites (menor/maior em cada eixo), calculados
  // do retangulo + faixa de cortes; so o servidor usa, para a conta de acerto.
  caixa_min?: number[] | null
  caixa_max?: number[] | null
  // Parte 2 (08/12/2026): a marca fica ligada a um DESCRITOR (DeCS, o mesmo
  // seletor da curadoria/busca) e a uma ESTRUTURA por numero de dente (FDI),
  // para a resposta do aluno mostrar o descritor + a ficha do Atlas.
  descritor?: string
  estrutura?: string
  /** so para quem nao e dono: a pergunta vem sem a resposta */
  pergunta?: boolean
}

interface Roteiro {
  id: number
  titulo: string
  descricao?: string
  serie_uid: string
  e_dono: boolean
  passos: PassoAula[]
  grupos: number[]
}

interface Rascunho {
  id: number | null
  titulo: string
  descricao: string
  passos: PassoAula[]
}

interface Correcao {
  acerto: boolean
}

/** so no fim da atividade: a marcacao certa de cada pergunta (rota /gabarito) */
interface GabaritoItem {
  numero: number
  resposta: string
  alvo: number[]
  raio_mm: number
  // Fase B: geometria para desenhar a marcacao certa na revelacao
  forma?: 'circulo' | 'oval' | 'seta' | 'retangulo'
  metodo?: 'centro' | 'inicio_fim' | 'caixa'
  plano_lesao?: 'axial' | 'sagital' | 'coronal'
  raio_b_mm?: number
  normal?: number[] | null
  cima?: number[] | null
  seta_cauda?: number[] | null
  corte_inicio?: number[] | null
  corte_fim?: number[] | null
  caixa_min?: number[] | null
  caixa_max?: number[] | null
  descritor?: string
  estrutura?: string
}

export interface PropsAula {
  serie: string | null
  /** cruzamento das linhas agora (mm) */
  centroAtual: () => number[] | null
  estadoAtual: () => EstadoTela
  aplicarPasso: (p: PassoAula) => void
  irPara: (centro: number[]) => void
  /** liga (funcao) ou desliga (null) o clique nos quadros para responder */
  capturarClique: (aoPonto: ((mundo: number[]) => void) | null) => void
  /** Fase B: entra no modo de marcar a lesao (arrasto num quadro) e devolve a geometria */
  marcarLesao?: (forma: FormaLesao, aoMarcar: (g: GeomLesao) => void) => void
  /** Fase B: desenha a marcacao sobre os cortes (previa do curador / revelacao); null limpa */
  mostrarMarcacao?: (m: PassoAula | null) => void
  /** a Estacao tem algo aberto por cima que o Esc deve fechar antes da aula? */
  escOcupado?: () => boolean
}

async function pedir(caminho: string, metodo = 'GET', corpo?: unknown) {
  try {
    const r = await fetch(`${API}${caminho}`, {
      method: metodo,
      credentials: 'include',
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    const dados = r.status === 204 ? {} : await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, dados }
  } catch {
    // sem conexao: a aula guiada so nao aparece
    return { ok: false, status: 0, dados: {} }
  }
}

export default function AulaGuiada({ serie, centroAtual, estadoAtual, aplicarPasso, irPara, capturarClique, marcarLesao, mostrarMarcacao, escOcupado }: PropsAula) {
  const t = useTranslations('Estacao.aula')
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao({ classe: 'tela-estacao' }) // pergunta com o tema escuro da Estacao
  const [minhas, setMinhas] = useState<Roteiro[]>([])
  const [compartilhadas, setCompartilhadas] = useState<Roteiro[]>([])
  const [podeCriar, setPodeCriar] = useState(false)
  const [grupos, setGrupos] = useState<{ id: number; nome: string }[]>([])
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [compartilhando, setCompartilhando] = useState<Roteiro | null>(null)
  const [escolhidos, setEscolhidos] = useState<number[]>([])
  const [apresentando, setApresentando] = useState<{ roteiro: Roteiro; indice: number } | null>(null)
  const [correcao, setCorrecao] = useState<Correcao | null>(null)
  // modo exercicio (Fase A): tentativas gastas e resultado por pergunta (indice do
  // passo -> acertou). So na tela; nada e guardado. `resultado` = tela final.
  const [tentativasUsadas, setTentativasUsadas] = useState<Record<number, number>>({})
  const [resultados, setResultados] = useState<Record<number, boolean>>({})
  const [resultado, setResultado] = useState<{ gabarito: GabaritoItem[] } | null>(null)
  const [erro, setErro] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [salvando, setSalvando] = useState(false)
  // vocabulario controlado para o seletor de descritor (o MESMO da curadoria/busca)
  const tTermos = useTranslations('BuscaTermos')
  const [vocabulario, setVocabulario] = useState<TermoVocabularioApi[]>([])
  const catalogoDescritores = useMemo(
    () => itensDoVocabulario(vocabulario, (lista) => tTermos('sinonimos', { lista })),
    [vocabulario, tTermos],
  )
  // resposta do aluno (parte 2): "?" com o descritor (DeCS) + a ficha do Atlas
  // do dente (estrutura), reaproveitando o mesmo mecanismo do visualizador
  const { abertas: definicoesAbertas, alternar: alternarDefinicao } = useDefinicaoAchado()

  const carregar = useCallback(async () => {
    if (!serie) return
    const r = await pedir(`/aulas?serie=${encodeURIComponent(serie)}`)
    if (r.ok) {
      setMinhas(r.dados.minhas ?? [])
      setCompartilhadas(r.dados.compartilhadas ?? [])
    }
  }, [serie])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // so quem pode criar grupos cria aulas (a rota de grupos responde 403 aos demais)
  useEffect(() => {
    let vivo = true
    void pedir('/grupos').then((r) => {
      if (!vivo) return
      setPodeCriar(r.ok)
      if (r.ok) setGrupos((Array.isArray(r.dados) ? r.dados : r.dados?.grupos ?? []).map((g: { id: number; nome: string }) => ({ id: g.id, nome: g.nome })))
    })
    return () => { vivo = false }
  }, [])

  // vocabulario para o seletor de descritor: carrega so quem cria aula, uma vez
  useEffect(() => {
    if (!podeCriar || vocabulario.length > 0) return
    let vivo = true
    void pedir('/vocabulario').then((r) => {
      if (vivo && r.ok && Array.isArray(r.dados?.termos)) setVocabulario(r.dados.termos)
    })
    return () => { vivo = false }
  }, [podeCriar, vocabulario.length])

  // previa da marcacao enquanto o curador monta: mostra sobre os cortes a
  // pergunta marcada do rascunho; limpa ao sair (Fase B).
  useEffect(() => {
    if (!mostrarMarcacao) return
    const marcada = rascunho?.passos.find((p) => p.tipo === 'pergunta' && p.normal) ?? null
    mostrarMarcacao(marcada)
    return () => mostrarMarcacao(null)
  }, [rascunho, mostrarMarcacao])

  // ---------------------------------------------------------------- montar
  function novoPasso(tipo: 'cena' | 'pergunta'): PassoAula | null {
    const centro = centroAtual()
    if (!centro) {
      setErro(t('semVolume'))
      return null
    }
    const base = { ...estadoAtual(), tipo, titulo: '', texto: '', centro }
    return tipo === 'pergunta' ? { ...base, resposta: '', alvo: centro, raio_mm: 5, tentativas: 3, forma: 'circulo', metodo: 'centro' } : base
  }

  function adicionar(tipo: 'cena' | 'pergunta') {
    setErro('')
    if (!rascunho || rascunho.passos.length >= PASSOS_MAX) return
    const p = novoPasso(tipo)
    if (p) setRascunho({ ...rascunho, passos: [...rascunho.passos, p] })
  }

  function mudarPasso(i: number, mudanca: Partial<PassoAula>) {
    if (!rascunho) return
    setRascunho({ ...rascunho, passos: rascunho.passos.map((p, j) => (j === i ? { ...p, ...mudanca } : p)) })
  }

  function atualizarComATela(i: number) {
    const p = rascunho?.passos[i]
    if (!p) return
    const novo = novoPasso(p.tipo)
    if (novo) mudarPasso(i, p.tipo === 'pergunta' ? { ...novo, titulo: p.titulo, texto: p.texto, resposta: p.resposta, raio_mm: p.raio_mm, tentativas: p.tentativas } : { ...novo, titulo: p.titulo, texto: p.texto })
  }

  function mover(i: number, d: -1 | 1) {
    if (!rascunho) return
    const j = i + d
    if (j < 0 || j >= rascunho.passos.length) return
    const passos = [...rascunho.passos]
    ;[passos[i], passos[j]] = [passos[j], passos[i]]
    setRascunho({ ...rascunho, passos })
  }

  async function salvar() {
    if (!rascunho) return
    if (!serie) { setErro(t('semVolume')); return }
    setErro('')
    if (!rascunho.titulo.trim()) { setErro(t('faltaTitulo')); return }
    if (rascunho.passos.length === 0) { setErro(t('faltaPasso')); return }
    if (rascunho.passos.some((p) => p.tipo === 'pergunta' && !p.resposta?.trim())) { setErro(t('faltaResposta')); return }
    setSalvando(true)
    // Caixa 3D: calcula os seis limites (caixa_min/caixa_max) do retangulo + a
    // faixa de cortes, bem na hora de salvar, para o servidor conferir o acerto.
    const passos = rascunho.passos.map((p) => {
      if (p.metodo !== 'caixa' || !p.alvo || !p.normal || !p.corte_inicio || !p.corte_fim) return p
      const c = caixaDaMarcacao({
        forma: 'retangulo', metodo: 'caixa', alvo: p.alvo, raio_mm: p.raio_mm ?? 5, raio_b_mm: p.raio_b_mm,
        normal: p.normal, cima: p.cima ?? undefined, corte_inicio: p.corte_inicio, corte_fim: p.corte_fim,
      })
      return c ? { ...p, caixa_min: c.min, caixa_max: c.max } : p
    })
    const corpo = { titulo: rascunho.titulo, descricao: rascunho.descricao, passos }
    const r = rascunho.id
      ? await pedir(`/aulas/${rascunho.id}`, 'PUT', corpo)
      : await pedir('/aulas', 'POST', { ...corpo, serie_uid: serie })
    setSalvando(false)
    if (!r.ok) {
      setErro(detalheErro(r.dados, t('erro')))
      return
    }
    // "Criar aula" a partir da aba de um grupo (item 4.5): se viemos de
    // /estacao?grupo=<id>, a aula recem-criada ja e aplicada aquele grupo
    // (replicar para outros continua pelo botao Compartilhar).
    if (!rascunho.id && r.dados?.id && typeof window !== 'undefined') {
      const g = Number(new URLSearchParams(window.location.search).get('grupo'))
      if (Number.isInteger(g) && g > 0) await pedir(`/aulas/${r.dados.id}/grupos`, 'PUT', { grupos: [g] })
    }
    setRascunho(null)
    setMensagem(t('salva'))
    void carregar()
  }

  async function apagar(r: Roteiro) {
    const ok = await pedirConfirmacao({ titulo: t('apagarTitulo'), texto: t('apagarTexto', { titulo: r.titulo }), botao: t('apagar'), cancelar: t('cancelar') })
    if (!ok) return
    await pedir(`/aulas/${r.id}`, 'DELETE')
    void carregar()
  }

  async function salvarGrupos() {
    if (!compartilhando) return
    const r = await pedir(`/aulas/${compartilhando.id}/grupos`, 'PUT', { grupos: escolhidos })
    if (!r.ok) { setErro(t('erro')); return }
    setCompartilhando(null)
    setMensagem(t('compartilhada', { n: escolhidos.length }))
    void carregar()
  }

  // ---------------------------------------------------------------- apresentar
  const passoAtual = apresentando ? apresentando.roteiro.passos[apresentando.indice] : null
  const ePergunta = Boolean(passoAtual && (passoAtual.tipo === 'pergunta' || passoAtual.pergunta))
  const indiceAtual = apresentando?.indice ?? -1
  const tentativasDaQuestao = passoAtual?.tentativas ?? 3
  const usadas = tentativasUsadas[indiceAtual] ?? 0
  const resolvida = indiceAtual >= 0 && resultados[indiceAtual] !== undefined // acertou ou esgotou

  useEffect(() => {
    if (!apresentando || !passoAtual) return
    setCorrecao(null)
    aplicarPasso(passoAtual)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apresentando?.roteiro.id, apresentando?.indice])

  // trava a questao quando esgota as tentativas (sem revelar a marcacao)
  useEffect(() => {
    if (!apresentando || !ePergunta) return
    if (usadas >= tentativasDaQuestao && resultados[indiceAtual] === undefined) {
      setResultados((m) => ({ ...m, [indiceAtual]: false }))
    }
  }, [apresentando, ePergunta, usadas, tentativasDaQuestao, resultados, indiceAtual])

  // pergunta: cada clique num quadro de plano e UMA tentativa, ate resolver. A
  // correcao NAO revela a marcacao - ela so aparece no fim, na tela de resultado.
  useEffect(() => {
    if (!apresentando || !ePergunta || resolvida || resultado) {
      capturarClique(null)
      return
    }
    const { roteiro, indice } = apresentando
    capturarClique((mundo) => {
      void pedir(`/aulas/${roteiro.id}/passos/${indice + 1}/responder`, 'POST', { ponto: mundo.map((v) => Math.round(v * 100) / 100) })
        .then((r) => {
          if (!r.ok) return
          const acerto = Boolean((r.dados as Correcao).acerto)
          setCorrecao({ acerto })
          if (acerto) setResultados((m) => ({ ...m, [indice]: true }))
          else setTentativasUsadas((m) => ({ ...m, [indice]: (m[indice] ?? 0) + 1 }))
        })
    })
    return () => capturarClique(null)
  }, [apresentando, ePergunta, resolvida, resultado, capturarClique])

  function andar(d: -1 | 1) {
    if (!apresentando) return
    const indice = apresentando.indice + d
    if (indice < 0 || indice >= apresentando.roteiro.passos.length) return
    setApresentando({ ...apresentando, indice })
  }

  async function apresentar(r: Roteiro) {
    // o dono apresenta o que esta salvo; os demais recebem sem as respostas
    const atual = await pedir(`/aulas/${r.id}`)
    if (!atual.ok) { setErro(t('erro')); return }
    setTentativasUsadas({})
    setResultados({})
    setResultado(null)
    setCorrecao(null)
    setApresentando({ roteiro: atual.dados as Roteiro, indice: 0 })
  }

  // fim da atividade: so AGORA busca o gabarito e mostra a marcacao certa
  async function finalizar() {
    if (!apresentando) return
    capturarClique(null)
    setCorrecao(null)
    const r = await pedir(`/aulas/${apresentando.roteiro.id}/gabarito`)
    const perguntas = (r.dados as { perguntas?: GabaritoItem[] })?.perguntas
    setResultado({ gabarito: r.ok && Array.isArray(perguntas) ? perguntas : [] })
  }

  function encerrarApresentacao() {
    setApresentando(null)
    setResultado(null)
    setCorrecao(null)
    capturarClique(null)
    mostrarMarcacao?.(null)
  }

  // N2-11 (22/12/2026): Esc fecha a apresentação da aula. Antes só o X fechava,
  // e o X podia ficar coberto pela ficha de dentes. Enquanto a aula está aberta,
  // Esc a encerra. Escuta na fase de captura para vir ANTES do atalho da Estação
  // (mesma janela), que com o Esc trocaria a ferramenta. Num campo de texto o
  // Esc é do campo; com outra janela por cima (ou traçado em andamento na
  // Estação), o Esc é dela, e a aula continua com as tentativas do aluno.
  const escOcupadoRef = useRef(escOcupado)
  escOcupadoRef.current = escOcupado
  useEffect(() => {
    if (!apresentando) return
    function aoTeclar(ev: KeyboardEvent) {
      if (ev.key !== 'Escape') return
      const alvo = ev.target as HTMLElement | null
      if (alvo && (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) || alvo.isContentEditable)) return
      if (escOcupadoRef.current?.() || document.querySelector('[aria-modal="true"]')) return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      encerrarApresentacao()
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
    // encerrarApresentacao só chama setters e props estáveis; reassinar quando
    // a apresentação muda basta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apresentando])

  if (!serie) return null

  const item = (r: Roteiro) => (
    <li key={r.id} className="space-y-1.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1.5 text-xs">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-slate-100">{r.titulo}</span>
        <span className="shrink-0 font-mono text-[11px] text-slate-400">{t('passos', { n: r.passos.length })}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        <Pilula onClick={() => void apresentar(r)} rotulo={t('apresentarAula', { titulo: r.titulo })}>
          <span className="inline-flex items-center gap-1"><Play aria-hidden="true" className="h-3 w-3" />{t('apresentar')}</span>
        </Pilula>
        {r.e_dono && (
          <>
            <Pilula onClick={() => setRascunho({ id: r.id, titulo: r.titulo, descricao: r.descricao ?? '', passos: r.passos })}>{t('editar')}</Pilula>
            {podeCriar && (
              <Pilula onClick={() => { setCompartilhando(r); setEscolhidos(r.grupos) }}>{t('compartilhar')}</Pilula>
            )}
            <Pilula onClick={() => void apagar(r)} rotulo={t('apagarAula', { titulo: r.titulo })}>
              <Trash aria-hidden="true" className="h-3 w-3" />
            </Pilula>
          </>
        )}
      </div>
    </li>
  )

  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-relaxed text-slate-500">{podeCriar ? t('dicaProfessor') : t('dicaAluno')}</p>
      {minhas.length > 0 && <ul aria-label={t('minhas')} className="space-y-1">{minhas.map(item)}</ul>}
      {compartilhadas.length > 0 && (
        <>
          <p className="text-[11px] font-medium text-slate-300">{t('daTurma')}</p>
          <ul aria-label={t('daTurma')} className="space-y-1">{compartilhadas.map(item)}</ul>
        </>
      )}
      {minhas.length === 0 && compartilhadas.length === 0 && !rascunho && (
        <p className="text-[11px] text-slate-500">{t('nenhuma')}</p>
      )}
      {podeCriar && !rascunho && (
        <button type="button" onClick={() => { setMensagem(''); setRascunho({ id: null, titulo: '', descricao: '', passos: [] }) }} className={BOTAO_PRINCIPAL}>
          <Plus aria-hidden="true" className="h-4 w-4" />{t('nova')}
        </button>
      )}

      {rascunho && (
        <div className="space-y-2 rounded-xl border border-brand/20 bg-brand/[0.04] p-2.5">
          <label className="block text-xs text-slate-400">
            {t('titulo')}
            <input type="text" maxLength={80} value={rascunho.titulo} onChange={(e) => setRascunho({ ...rascunho, titulo: e.target.value })} className={CAMPO} />
          </label>
          <label className="block text-xs text-slate-400">
            {t('descricaoAula')}
            <textarea maxLength={500} rows={2} value={rascunho.descricao} onChange={(e) => setRascunho({ ...rascunho, descricao: e.target.value })} placeholder={t('descricaoAulaDica')} className={`${CAMPO} font-sans`} />
          </label>
          <ol className="space-y-1.5">
            {rascunho.passos.map((p, i) => (
              <li key={i} className="space-y-1 rounded-lg border border-white/[0.08] bg-black/20 p-2 text-xs">
                <div className="flex items-center gap-1">
                  <span className="font-mono text-slate-400">{i + 1}.</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-200">{t(`tipo.${p.tipo}`)}</span>
                  <span className="ml-auto flex gap-0.5">
                    <button type="button" onClick={() => mover(i, -1)} aria-label={t('subir', { n: i + 1 })} className="rounded p-0.5 text-slate-400 hover:text-white"><ArrowUp aria-hidden="true" className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => mover(i, 1)} aria-label={t('descer', { n: i + 1 })} className="rounded p-0.5 text-slate-400 hover:text-white"><ArrowDown aria-hidden="true" className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => setRascunho({ ...rascunho, passos: rascunho.passos.filter((_, j) => j !== i) })} aria-label={t('tirar', { n: i + 1 })} className="rounded p-0.5 text-slate-400 hover:text-red-300"><X aria-hidden="true" className="h-3.5 w-3.5" /></button>
                  </span>
                </div>
                <input type="text" maxLength={80} value={p.titulo} onChange={(e) => mudarPasso(i, { titulo: e.target.value })} placeholder={t('tituloPasso')} aria-label={t('tituloPassoN', { n: i + 1 })} className={CAMPO} />
                <textarea maxLength={1000} rows={2} value={p.texto} onChange={(e) => mudarPasso(i, { texto: e.target.value })} placeholder={p.tipo === 'pergunta' ? t('textoPergunta') : t('textoCena')} aria-label={t('textoPassoN', { n: i + 1 })} className={`${CAMPO} font-sans`} />
                {p.tipo === 'pergunta' && (
                  <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-1.5">
                    <label className="block text-slate-400">
                      {t('resposta')}
                      <input type="text" maxLength={120} value={p.resposta ?? ''} onChange={(e) => mudarPasso(i, { resposta: e.target.value })} className={CAMPO} />
                    </label>
                    <label className="block text-slate-400">
                      {t('raio')}
                      <input type="number" min={1} max={150} step={0.5} value={p.raio_mm ?? 5} onChange={(e) => mudarPasso(i, { raio_mm: Number(e.target.value) })} className={CAMPO} />
                    </label>
                    <label className="block text-slate-400">
                      {t('tentativas')}
                      <input type="number" min={1} max={10} step={1} value={p.tentativas ?? 3} onChange={(e) => mudarPasso(i, { tentativas: Math.max(1, Math.min(10, Math.round(Number(e.target.value)) || 1)) })} className={CAMPO} />
                    </label>
                  </div>
                )}
                {p.tipo === 'pergunta' && (
                  <div className="space-y-1.5 rounded-lg border border-white/10 bg-black/20 p-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">{t('metodo')}:</span>
                      <Pilula ativo={(p.metodo ?? 'centro') === 'centro'} onClick={() => mudarPasso(i, { metodo: 'centro', corte_inicio: null, corte_fim: null, caixa_min: null, caixa_max: null })}>{t('metodoCentro')}</Pilula>
                      <Pilula ativo={p.metodo === 'inicio_fim'} onClick={() => mudarPasso(i, { metodo: 'inicio_fim', caixa_min: null, caixa_max: null })}>{t('metodoFaixa')}</Pilula>
                      <Pilula ativo={p.metodo === 'caixa'} onClick={() => mudarPasso(i, { metodo: 'caixa', forma: 'retangulo' })} rotulo={t('metodoCaixa')}>
                        <span className="inline-flex items-center gap-1"><Box aria-hidden="true" className="h-3.5 w-3.5" />{t('metodoCaixa')}</span>
                      </Pilula>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">{t('forma')}:</span>
                      <Pilula ativo={(p.forma ?? 'circulo') === 'circulo'} onClick={() => mudarPasso(i, { forma: 'circulo' })} rotulo={t('formaCirculo')}><Circle aria-hidden="true" className="h-3.5 w-3.5" /></Pilula>
                      <Pilula ativo={p.forma === 'oval'} onClick={() => mudarPasso(i, { forma: 'oval' })} rotulo={t('formaOval')}><Egg aria-hidden="true" className="h-3.5 w-3.5" /></Pilula>
                      <Pilula ativo={p.forma === 'retangulo'} onClick={() => mudarPasso(i, { forma: 'retangulo' })} rotulo={t('formaRetangulo')}><Square aria-hidden="true" className="h-3.5 w-3.5" /></Pilula>
                      <Pilula ativo={p.forma === 'seta'} onClick={() => mudarPasso(i, { forma: 'seta' })} rotulo={t('formaSeta')}><MoveUpRight aria-hidden="true" className="h-3.5 w-3.5" /></Pilula>
                    </div>
                    {marcarLesao && (
                      <button type="button" onClick={() => marcarLesao(p.forma ?? 'circulo', (g) => mudarPasso(i, { alvo: g.alvo, raio_mm: g.raio_mm, raio_b_mm: g.raio_b_mm, seta_cauda: g.seta_cauda ?? null, normal: g.normal, cima: g.cima, plano_lesao: g.plano_lesao }))} className={BOTAO_SECUNDARIO}>
                        <Crosshair aria-hidden="true" className="h-4 w-4" />{t('marcarNaImagem')}
                      </button>
                    )}
                    {(p.metodo === 'inicio_fim' || p.metodo === 'caixa') && (
                      <div className="flex flex-wrap gap-1.5">
                        <Pilula ativo={Boolean(p.corte_inicio)} onClick={() => mudarPasso(i, { corte_inicio: centroAtual() })}>
                          <span className="inline-flex items-center gap-1"><Layers aria-hidden="true" className="h-3 w-3" />{p.metodo === 'caixa' ? t('caixaPrimeiroCorte') : t('primeiroCorte')}</span>
                        </Pilula>
                        <Pilula ativo={Boolean(p.corte_fim)} onClick={() => mudarPasso(i, { corte_fim: centroAtual() })}>
                          <span className="inline-flex items-center gap-1"><Layers aria-hidden="true" className="h-3 w-3" />{p.metodo === 'caixa' ? t('caixaUltimoCorte') : t('ultimoCorte')}</span>
                        </Pilula>
                      </div>
                    )}
                    {p.metodo === 'caixa' && <p className="text-[11px] text-slate-500">{t('caixaDica')}</p>}
                    <p className="text-[11px] text-slate-500">{p.normal ? t('lesaoMarcada') : t('lesaoSemMarca')}</p>
                    {/* Parte 2: descritor (DeCS, o mesmo seletor da curadoria/busca) + estrutura por dente (Atlas) */}
                    <div className="border-t border-white/10 pt-1.5">
                      <BuscaTermos
                        catalogo={catalogoDescritores}
                        selecionados={p.descritor ? [{ tipo: 'vocab' as const, valor: p.descritor, rotulo: p.descritor }] : []}
                        onChange={(lista) => mudarPasso(i, { descritor: lista.length ? lista[lista.length - 1].rotulo : '' })}
                        rotuloCampo={t('descritor')}
                        placeholder={t('descritorDica')}
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      {t('estruturaDente')}
                      <select value={p.estrutura ?? ''} onChange={(e) => mudarPasso(i, { estrutura: e.target.value })} className={`${CAMPO} w-auto`} aria-label={t('estruturaDente')}>
                        <option value="">{t('estruturaNenhum')}</option>
                        {DENTES_FDI.map((fdi) => <option key={fdi} value={String(fdi)}>{fdi}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                <button type="button" onClick={() => atualizarComATela(i)} className="inline-flex items-center gap-1 text-[11px] text-slate-400 underline decoration-white/20 underline-offset-2 hover:text-white">
                  <MapPin aria-hidden="true" className="h-3 w-3" />{t('atualizarTela')}
                </button>
              </li>
            ))}
          </ol>
          <div className="grid grid-cols-2 gap-1.5">
            <Pilula onClick={() => adicionar('cena')} titulo={t('addCenaDica')}>{t('addCena')}</Pilula>
            <Pilula onClick={() => adicionar('pergunta')} titulo={t('addPerguntaDica')}>
              <span className="inline-flex items-center gap-1"><HelpCircle aria-hidden="true" className="h-3 w-3" />{t('addPergunta')}</span>
            </Pilula>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">{t('dicaPergunta')}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => void salvar()} disabled={salvando} className={BOTAO_PRINCIPAL}>{salvando ? t('salvando') : t('salvar')}</button>
            <Pilula onClick={() => { setRascunho(null); setErro('') }}>{t('cancelar')}</Pilula>
          </div>
        </div>
      )}

      {compartilhando && (
        <fieldset className="space-y-1.5 rounded-xl border border-white/10 p-2.5 text-xs">
          <legend className="px-1 text-slate-300">{t('compartilharCom', { titulo: compartilhando.titulo })}</legend>
          {grupos.length === 0 ? <p className="text-slate-500">{t('semGrupos')}</p> : grupos.map((g) => (
            <label key={g.id} className="flex items-center gap-2 text-slate-200">
              <input type="checkbox" checked={escolhidos.includes(g.id)} onChange={(e) => setEscolhidos((atual) => (e.target.checked ? [...atual, g.id] : atual.filter((x) => x !== g.id)))} />
              {g.nome}
            </label>
          ))}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => void salvarGrupos()} className={BOTAO_PRINCIPAL}>{t('salvar')}</button>
            <Pilula onClick={() => setCompartilhando(null)}>{t('cancelar')}</Pilula>
          </div>
        </fieldset>
      )}

      {erro && <p role="alert" className="text-xs text-red-300">{erro}</p>}
      {mensagem && <p role="status" className={`text-xs ${SUCESSO}`}>{mensagem}</p>}

      {apresentando && passoAtual && typeof document !== 'undefined' && createPortal(
        <div role="dialog" aria-modal="false" aria-label={t('apresentacao', { titulo: apresentando.roteiro.titulo })}
          className="fixed bottom-12 left-1/2 z-[60] w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-white/15 bg-slate-950/90 p-4 text-slate-100 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-brand-300/90">
            <span>{apresentando.roteiro.titulo}</span>
            {!resultado && <span className="ml-auto font-mono">{t('passoDe', { n: apresentando.indice + 1, total: apresentando.roteiro.passos.length })}</span>}
            <button type="button" onClick={encerrarApresentacao} aria-label={t('encerrar')} className={`${resultado ? 'ml-auto ' : ''}rounded p-0.5 text-slate-300 hover:text-white`}><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>

          {resultado ? (() => {
            // ---- tela de resultado (fim): SO AQUI a marcacao certa aparece ----
            const perguntas = apresentando.roteiro.passos.map((p, i) => ({ p, i })).filter(({ p }) => p.tipo === 'pergunta' || p.pergunta)
            const acertos = perguntas.filter(({ i }) => resultados[i] === true).length
            return (
              <div className="mt-1">
                <p className="text-base font-semibold">{t('resultado')}</p>
                <p className="mt-0.5 text-sm text-slate-200">{t('acertouDeN', { x: acertos, n: perguntas.length })}</p>
                <ol className="mt-2 space-y-1">
                  {perguntas.map(({ p, i }) => {
                    const gab = resultado.gabarito.find((g) => g.numero === i + 1)
                    const estado = resultados[i] // true | false | undefined
                    const dente = gab?.estrutura ? Number(gab.estrutura) : Number.NaN
                    const dentes = Number.isInteger(dente) && dente > 0 ? [dente] : []
                    const temFicha = Boolean(gab?.descritor) || dentes.length > 0
                    const rotuloFicha = gab?.descritor || (dentes.length ? `${t('estruturaDente')} ${gab?.estrutura}` : '')
                    const chaveFicha = `res-${i}`
                    return (
                      <li key={i} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-sm">
                        <span className={estado === true ? 'text-brand-300' : estado === false ? 'text-red-300' : 'text-slate-400'}>
                          {estado === true ? t('certoCurto') : estado === false ? t('erradoCurto') : t('naoRespondida')}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-slate-200">{gab?.resposta || p.titulo}</span>
                        <Pilula onClick={() => {
                          aplicarPasso(apresentando.roteiro.passos[i])
                          if (gab?.alvo) irPara(gab.alvo)
                          mostrarMarcacao?.(gab ? { ...apresentando.roteiro.passos[i], ...gab } : null)
                        }}>
                          <span className="inline-flex items-center gap-1"><MapPin aria-hidden="true" className="h-3 w-3" />{t('verMarcacao')}</span>
                        </Pilula>
                        {temFicha && (
                          <BotaoDefinicao achado={rotuloFicha} aberta={Boolean(definicoesAbertas[chaveFicha])} onClick={() => void alternarDefinicao(chaveFicha, gab?.descritor ?? '', dentes)} />
                        )}
                        {definicoesAbertas[chaveFicha] && (
                          <div className="w-full">
                            <TextoDefinicao achado={rotuloFicha} resultado={definicoesAbertas[chaveFicha]} />
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ol>
                <p className="mt-1 text-[11px] text-slate-500">{t('naoGuardado')}</p>
                <div className="mt-3 flex">
                  <button type="button" onClick={encerrarApresentacao} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10">{t('fechar')}</button>
                </div>
              </div>
            )
          })() : (
            <>
              {passoAtual.titulo && <p className="mt-1 text-base font-semibold">{passoAtual.titulo}</p>}
              {passoAtual.texto && <p className="mt-1 whitespace-pre-line text-sm text-slate-200">{passoAtual.texto}</p>}
              {ePergunta && (
                <div className="mt-2 rounded-lg border border-white/10 bg-black/30 p-2 text-sm" role="status">
                  {!correcao ? (
                    <p className="text-amber-100">{resolvida ? t('jaRespondida') : t('cliqueNaEstrutura')}</p>
                  ) : correcao.acerto ? (
                    <p className="font-semibold text-brand-300">{t('certo')}</p>
                  ) : resolvida ? (
                    <p className="font-semibold text-red-300">{t('semTentativas')}</p>
                  ) : (
                    <p className="font-semibold text-red-300">{t('aindaNao', { n: Math.max(0, tentativasDaQuestao - usadas) })}</p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">{t('naoGuardado')}</p>
                </div>
              )}
              <div className="mt-3 flex items-center gap-2">
                <button type="button" onClick={() => andar(-1)} disabled={apresentando.indice === 0} className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10 disabled:opacity-35">
                  <ChevronLeft aria-hidden="true" className="h-4 w-4" />{t('anterior')}
                </button>
                <button type="button" onClick={() => aplicarPasso(passoAtual)} className="text-xs text-slate-400 underline decoration-white/20 underline-offset-2 hover:text-white">{t('voltarCena')}</button>
                {apresentando.indice >= apresentando.roteiro.passos.length - 1 ? (
                  <button type="button" onClick={() => void finalizar()} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-brand/40 bg-brand/10 px-3 py-1.5 text-sm text-brand-300 hover:bg-brand/20">{t('finalizar')}</button>
                ) : (
                  <button type="button" onClick={() => andar(1)} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10">
                    {t('proximo')}<ChevronRight aria-hidden="true" className="h-4 w-4" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>,
        // dentro da propria Estacao: ela pode estar numa camada de cima do
        // navegador (tela cheia / dialogo), e o que fica fora some atras dela
        document.querySelector('[data-estacao]') ?? document.body,
      )}
      {quadroConfirmacao}
    </div>
  )
}
