'use client'

// ENVIO DE FOTOS DO NEGATOSCOPIO (remessa de varias fotos, 18/12/2026)
// docs/ESPECIFICACAO_FASE1_FOTO_CELULAR.md
//
// A pessoa pode TIRAR VARIAS fotos (camera) e/ou ESCOLHER VARIAS do computador;
// elas se acumulam numa REMESSA (miniaturas). Preenche o destino/paciente UMA
// vez e envia todas juntas. No envio, o componente percorre a remessa foto a
// foto reaproveitando o fluxo que ja existe: para cada foto abre uma janela no
// servidor (/envios/foto/iniciar, comprovante de uso unico) e envia a foto
// (/envios/foto). O servidor continua aplicando a TARJA automatica de texto.
// Cada foto da CAMERA passa pelo EditorFoto (girar, recortar, tarja manual);
// as escolhidas do computador entram direto na remessa.

import TipoExameEnvio from './TipoExameEnvio'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Camera, ImageUp, Send, X } from 'lucide-react'
import EditorFoto from './EditorFoto'
import { DADOS_PACIENTE_VAZIO, FormularioDadosPaciente, enviarDadosPaciente, erroDadosPaciente, type DadosPacienteFormulario } from './DadosPaciente'

const API = process.env.NEXT_PUBLIC_API_URL
const MAX_REMESSA = 20

type Destino = 'pessoal' | 'analise' | 'fila'
type Analista = { id: number; nome: string; perfil: string }
type Etapa = 'coletar' | 'ajuste' | 'revisar' | 'enviando' | 'feito'

export default function EnvioFotoCelular({
  opcoes,
  analistas,
  abrir,
  onSair,
}: {
  opcoes: Destino[]
  analistas: Analista[]
  /** veio dos botoes "Tirar foto"/"Escolher do computador" da tela Enviar:
   *  tenta abrir direto o input certo (melhor-esforco; se o navegador barrar
   *  por falta de gesto, os botoes continuam a vista) */
  abrir?: 'camera' | 'galeria'
  onSair: () => void
}) {
  const t = useTranslations('EnviarImagem')
  const tf = useTranslations('EnviarImagem.foto')
  const tp = useTranslations('DadosPaciente')
  const [etapa, setEtapa] = useState<Etapa>('coletar')
  const [remessa, setRemessa] = useState<Blob[]>([])
  const [previas, setPrevias] = useState<string[]>([])
  const [arquivo, setArquivo] = useState<File | null>(null) // foto da camera no editor
  const [confirmado, setConfirmado] = useState(false)
  const [destino, setDestino] = useState<Destino>(opcoes[0])
  const [analistaId, setAnalistaId] = useState('')
  // ponto 14 (29/11/2026): dados do paciente + termo (so foto para analise)
  const [paciente, setPaciente] = useState<DadosPacienteFormulario>(DADOS_PACIENTE_VAZIO)
  const [tipoExame, setTipoExame] = useState('')
  const [nota, setNota] = useState('')
  const [progresso, setProgresso] = useState<{ i: number; n: number } | null>(null)
  const [resultado, setResultado] = useState<{ ok: number; total: number } | null>(null)
  const [erro, setErro] = useState('')
  const [mensagem, setMensagem] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const galeria = useRef<HTMLInputElement>(null)
  const jaAbriu = useRef(false)

  // abre direto a camera/galeria escolhida na tela Enviar (uma vez, remessa vazia)
  useEffect(() => {
    if (etapa !== 'coletar' || remessa.length || !abrir || jaAbriu.current) return
    jaAbriu.current = true
    ;(abrir === 'camera' ? camera.current : galeria.current)?.click()
  }, [etapa, abrir, remessa.length])

  // previas das miniaturas: uma URL por foto da remessa (liberadas ao mudar)
  useEffect(() => {
    const urls = remessa.map((b) => URL.createObjectURL(b))
    setPrevias(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [remessa])

  function adicionar(blob: Blob) {
    setErro('')
    setMensagem('')
    setRemessa((atuais) => [...atuais, blob].slice(0, MAX_REMESSA))
  }

  function adicionarDoComputador(lista: FileList | null) {
    if (!lista?.length) return
    setErro('')
    setMensagem('')
    const novos = Array.from(lista)
    setRemessa((atuais) => [...atuais, ...novos].slice(0, MAX_REMESSA))
  }

  function tirarDaRemessa(indice: number) {
    setRemessa((atuais) => atuais.filter((_, i) => i !== indice))
  }

  async function enviarUma(foto: Blob, ordem: number): Promise<'ok' | 'falha' | 'limite'> {
    const rj = await fetch(`${API}/envios/foto/iniciar`, { method: 'POST', credentials: 'include' })
    if (rj.status === 429) return 'limite'
    if (!rj.ok) return 'falha'
    const janela = await rj.json()
    const dados = new FormData()
    dados.append('arquivo', foto, `foto-${ordem}.jpg`)
    dados.append('comprovante', janela.comprovante)
    dados.append('destino', destino)
    dados.append('confirmacao_sem_identificacao', 'true')
    if (tipoExame) dados.append('tipo_radiografia', tipoExame)
    if (destino === 'analise') {
      dados.append('analista_id', analistaId)
      if (nota.trim()) dados.append('nota', nota.trim())
    }
    const r = await fetch(`${API}/envios/foto`, { method: 'POST', credentials: 'include', body: dados })
    if (r.status === 429) return 'limite'
    if (!r.ok) return 'falha'
    if (destino === 'analise' && paciente.ativo) {
      const corpo = await r.json().catch(() => null)
      if (corpo?.orthanc_reference_id) {
        await enviarDadosPaciente(Number(corpo.orthanc_reference_id), paciente, tp('erroEnviar'))
      }
    }
    return 'ok'
  }

  async function enviarTodas() {
    setErro('')
    if (!remessa.length) {
      setErro(tf('semFotosEnviar'))
      return
    }
    if (!confirmado) {
      setErro(tf('confirmeSemDados'))
      return
    }
    if (destino === 'analise' && !analistaId) {
      setErro(t('escolhaAnalista'))
      return
    }
    if (destino === 'analise') {
      const erroPaciente = erroDadosPaciente(paciente)
      if (erroPaciente) {
        setErro(tp(erroPaciente))
        return
      }
    }
    setEtapa('enviando')
    const total = remessa.length
    const falharam: Blob[] = []
    let ok = 0
    let limite = false
    for (let i = 0; i < remessa.length; i++) {
      setProgresso({ i: i + 1, n: total })
      try {
        const saida = await enviarUma(remessa[i], i + 1)
        if (saida === 'ok') {
          ok++
        } else if (saida === 'limite') {
          limite = true
          falharam.push(...remessa.slice(i))
          break
        } else {
          falharam.push(remessa[i])
        }
      } catch {
        falharam.push(remessa[i])
      }
    }
    setProgresso(null)
    setResultado({ ok, total })
    if (falharam.length) {
      setRemessa(falharam)
      setConfirmado(false)
      setErro(limite ? tf('limiteHora') : tf('algunsFalharam'))
      setEtapa('revisar')
    } else {
      setRemessa([])
      setMensagem(`${tf('recebidas')} ${t(`enviado.${destino}`)}`)
      setEtapa('feito')
    }
  }

  function recomecar() {
    setResultado(null)
    setMensagem('')
    setErro('')
    setConfirmado(false)
    setEtapa('coletar')
  }

  const botaoPrincipal =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50'
  const botaoSecundario =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-base-border px-4 text-sm text-ink hover:border-brand'

  const miniaturas = (removivel: boolean) => (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-teste="remessa-fotos">
      {remessa.map((_, i) => (
        <li key={i} className="relative overflow-hidden rounded-lg border border-base-border">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {previas[i] && <img src={previas[i]} alt={`${i + 1}`} className="h-24 w-full object-cover" />}
          {removivel && (
            <button type="button" onClick={() => tirarDaRemessa(i)}
                    className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"
                    aria-label={tf('removerFoto', { i: i + 1 })} data-teste="remover-foto">
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )

  return (
    <section className="cartao-secao max-w-3xl space-y-4" data-teste="envio-foto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="cartao-secao-titulo">{tf('titulo')}</h2>
        {remessa.length > 0 && etapa !== 'feito' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-sm font-semibold text-ink"
                data-teste="contador-remessa">
            {tf('naRemessa', { n: remessa.length })}
          </span>
        )}
      </div>
      {mensagem && <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">{mensagem}</p>}
      {erro && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300" role="alert">{erro}</p>}

      {etapa === 'coletar' && (
        <div className="space-y-3">
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>{tf('dica1')}</li>
            <li>{tf('dica2')}</li>
            <li>{tf('dica3')}</li>
          </ul>
          {remessa.length > 0 ? miniaturas(true) : (
            <p className="rounded-lg border border-dashed border-base-border p-3 text-sm text-ink-3" data-teste="remessa-vazia">
              {tf('semFotos')}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => camera.current?.click()} className={botaoPrincipal} data-teste="foto-camera"
                    disabled={remessa.length >= MAX_REMESSA}>
              <Camera aria-hidden="true" className="h-5 w-5" /> {t('tirarFoto')}
            </button>
            <button type="button" onClick={() => galeria.current?.click()} className={botaoSecundario} data-teste="foto-galeria"
                    disabled={remessa.length >= MAX_REMESSA}>
              <ImageUp aria-hidden="true" className="h-5 w-5" /> {tf('escolherComputador')}
            </button>
          </div>
          {remessa.length >= MAX_REMESSA && <p className="text-xs text-ink-3">{tf('limiteRemessa', { n: MAX_REMESSA })}</p>}
          {remessa.length > 0 && (
            <button type="button" onClick={() => { setErro(''); setEtapa('revisar') }} className={`${botaoPrincipal} w-full sm:w-auto`}
                    data-teste="revisar-remessa">
              <Send aria-hidden="true" className="h-4 w-4" /> {tf('revisarEnviar')}
            </button>
          )}
          {/* capture="environment": no celular abre direto a camera de tras */}
          <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only"
                 aria-label={t('tirarFoto')} data-teste="foto-entrada-camera"
                 onChange={(e) => { const f = e.target.files?.[0]; if (f) { setArquivo(f); setEtapa('ajuste') } e.target.value = '' }} />
          <input ref={galeria} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only"
                 aria-label={tf('escolherComputador')} data-teste="foto-entrada-galeria"
                 onChange={(e) => { adicionarDoComputador(e.target.files); e.target.value = '' }} />
        </div>
      )}

      {etapa === 'ajuste' && arquivo && (
        <EditorFoto
          arquivo={arquivo}
          onPronto={(blob) => { adicionar(blob); setArquivo(null); setEtapa('coletar') }}
          onCancelar={() => { setArquivo(null); setEtapa('coletar') }}
        />
      )}

      {etapa === 'revisar' && (
        <div className="space-y-4">
          {miniaturas(true)}
          <button type="button" onClick={() => setEtapa('coletar')} className="text-sm text-brand underline" data-teste="adicionar-mais">
            {tf('adicionarMais')}
          </button>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
            <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)}
                   className="mt-0.5 h-5 w-5 accent-brand" data-teste="confirmacao-sem-dados" />
            <span className="text-sm text-ink">{tf('confirmacaoRemessa')}</span>
          </label>

          <TipoExameEnvio
            id="tipo-exame-foto"
            valor={tipoExame}
            aoMudar={setTipoExame}
            className="min-h-11 w-full rounded-lg border border-base-border bg-base-surface2 px-3 text-sm text-ink"
          />

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">{t('passo2')}</legend>
            <div className="space-y-2">
              {opcoes.map((op) => (
                <label key={op} htmlFor={`destino-foto-${op}`} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${destino === op ? 'border-brand bg-brand/5' : 'border-base-border'}`}>
                  <input id={`destino-foto-${op}`} type="radio" name="destino-foto" value={op} checked={destino === op} onChange={() => setDestino(op)} className="mt-1" />
                  <span className="block text-sm font-medium text-ink">
                    {t(`destinos.${op}.titulo`)}
                    <span className="block text-xs font-normal text-ink-2">{t(`destinos.${op}.explica`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {destino === 'analise' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="analista-foto" className="mb-1 block text-sm font-medium text-ink">{t('quemAnalisa')}</label>
                <select id="analista-foto" value={analistaId} onChange={(e) => setAnalistaId(e.target.value)}
                        className="min-h-11 w-full rounded-lg border border-base-border bg-base-surface2 px-3 text-sm text-ink">
                  <option value="">{t('escolhaPessoa')}</option>
                  {analistas.map((p) => (
                    <option key={p.id} value={p.id}>{p.nome} ({t(`perfis.${p.perfil}`)})</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="nota-foto" className="mb-1 block text-sm font-medium text-ink">{t('recado')}</label>
                <textarea id="nota-foto" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} rows={3}
                          className="w-full rounded-lg border border-base-border bg-base-surface2 px-3 py-2 text-sm text-ink"
                          placeholder={t('recadoExemplo')} />
              </div>
              <FormularioDadosPaciente valor={paciente} onMudar={setPaciente} />
            </div>
          )}

          <button type="button" onClick={enviarTodas} disabled={!confirmado} className={`${botaoPrincipal} w-full sm:w-auto`}
                  data-teste="enviar-foto">
            <Send aria-hidden="true" className="h-4 w-4" /> {tf('enviarTodas', { n: remessa.length })}
          </button>
        </div>
      )}

      {etapa === 'enviando' && (
        <p className="rounded-lg bg-brand/10 p-3 text-sm text-ink" role="status" data-teste="enviando-remessa">
          {tf('enviandoProgresso', { i: progresso?.i ?? 1, n: progresso?.n ?? remessa.length })}
        </p>
      )}

      {etapa === 'feito' && (
        <div className="space-y-3">
          {resultado && (
            <p className="text-sm text-ink" data-teste="resumo-remessa">{tf('resumoRemessa', { ok: resultado.ok, n: resultado.total })}</p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={recomecar} className={botaoPrincipal} data-teste="enviar-mais">
              <Camera aria-hidden="true" className="h-4 w-4" /> {tf('enviarMais')}
            </button>
            <button type="button" onClick={onSair} className={botaoSecundario}>{tf('sair')}</button>
          </div>
        </div>
      )}

      {etapa !== 'feito' && etapa !== 'enviando' && (
        <button type="button" onClick={onSair} className="text-xs text-ink-3 underline">
          {tf('cancelar')}
        </button>
      )}
      <p className="text-xs text-ink-3">{tf('avisoUso')}</p>
    </section>
  )
}
