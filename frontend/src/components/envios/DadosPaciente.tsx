'use client'

// DADOS DO PACIENTE NO ENVIO DO ESTUDANTE (29/11/2026 - relatorio, ponto 14;
// regras em backend/app/modules/dados_paciente.py). So no envio de FOTO
// para analise: o estudante pode marcar "Informar dados do paciente" e
// anexar o termo de autorizacao. Os dados ficam cifrados, separados da
// imagem, e sao apagados quando a imagem vai para a curadoria (ficam so a
// faixa etaria e o sexo). O envio de DICOM nao usa este formulario.

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ShieldCheck } from 'lucide-react'
import { diaDeHoje } from '../../lib/diaDeHoje'

const API = process.env.NEXT_PUBLIC_API_URL

export type DadosPacienteFormulario = {
  ativo: boolean
  nome: string
  nascimento: string
  sexo: '' | 'feminino' | 'masculino'
  prontuario: string
  queixa: string
  termo: File | null
}

export const DADOS_PACIENTE_VAZIO: DadosPacienteFormulario = {
  ativo: false, nome: '', nascimento: '', sexo: '', prontuario: '', queixa: '', termo: null,
}

/** chave do texto do erro (namespace DadosPaciente) ou null se esta ok */
export function erroDadosPaciente(v: DadosPacienteFormulario): string | null {
  if (!v.ativo) return null
  if (v.nome.trim().length < 2) return 'erroNome'
  if (!v.nascimento) return 'erroNascimento'
  if (!v.sexo) return 'erroSexo'
  if (!v.termo) return 'erroTermo'
  return null
}

/** grava os dados da imagem ja enviada; devolve a mensagem de erro ou null */
export async function enviarDadosPaciente(imagemId: number, v: DadosPacienteFormulario, erroPadrao: string): Promise<string | null> {
  const dados = new FormData()
  dados.append('nome', v.nome.trim())
  dados.append('nascimento', v.nascimento)
  dados.append('sexo', v.sexo)
  if (v.prontuario.trim()) dados.append('prontuario', v.prontuario.trim())
  if (v.queixa.trim()) dados.append('queixa', v.queixa.trim())
  if (v.termo) dados.append('termo', v.termo)
  try {
    const r = await fetch(`${API}/envios/${imagemId}/dados-paciente`, { method: 'POST', credentials: 'include', body: dados })
    if (r.ok) return null
    try {
      const corpo = await r.json()
      if (typeof corpo?.detail === 'string') return corpo.detail
    } catch {
      // sem corpo
    }
    return erroPadrao
  } catch {
    return erroPadrao
  }
}

const campo = 'min-h-11 w-full rounded-lg border border-base-border bg-base-surface2 px-3 text-sm text-ink'

export function FormularioDadosPaciente({ valor, onMudar }: { valor: DadosPacienteFormulario; onMudar: (v: DadosPacienteFormulario) => void }) {
  const t = useTranslations('DadosPaciente')
  const mudar = (parte: Partial<DadosPacienteFormulario>) => onMudar({ ...valor, ...parte })
  const hoje = diaDeHoje()
  return (
    <fieldset className="space-y-3 rounded-xl border border-base-border p-3" data-teste="dados-paciente">
      <label className="flex cursor-pointer items-start gap-2 text-sm text-ink">
        <input type="checkbox" checked={valor.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} className="mt-1" />
        <span className="font-medium">
          {t('marcar')}
          <span className="block text-xs font-normal text-ink-3">{t('explica')}</span>
        </span>
      </label>
      {valor.ativo && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-lg bg-brand/10 p-2 text-xs text-ink-2">
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {t('aviso')}
          </p>
          <div>
            <label htmlFor="pac-nome" className="mb-1 block text-sm font-medium text-ink">{t('nome')}</label>
            <input id="pac-nome" value={valor.nome} maxLength={150} autoComplete="off" onChange={(e) => mudar({ nome: e.target.value })} className={campo} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pac-nascimento" className="mb-1 block text-sm font-medium text-ink">{t('nascimento')}</label>
              <input id="pac-nascimento" type="date" max={hoje} min="1900-01-01" value={valor.nascimento} onChange={(e) => mudar({ nascimento: e.target.value })} className={campo} />
            </div>
            <div>
              <label htmlFor="pac-sexo" className="mb-1 block text-sm font-medium text-ink">{t('sexo')}</label>
              <select id="pac-sexo" value={valor.sexo} onChange={(e) => mudar({ sexo: e.target.value as DadosPacienteFormulario['sexo'] })} className={campo}>
                <option value="">{t('escolha')}</option>
                <option value="feminino">{t('feminino')}</option>
                <option value="masculino">{t('masculino')}</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="pac-prontuario" className="mb-1 block text-sm font-medium text-ink">{t('prontuario')}</label>
            <input id="pac-prontuario" value={valor.prontuario} maxLength={40} autoComplete="off" onChange={(e) => mudar({ prontuario: e.target.value })} className={campo} />
          </div>
          <div>
            <label htmlFor="pac-queixa" className="mb-1 block text-sm font-medium text-ink">{t('queixa')}</label>
            <textarea id="pac-queixa" value={valor.queixa} maxLength={300} rows={2} onChange={(e) => mudar({ queixa: e.target.value })}
                      className="w-full rounded-lg border border-base-border bg-base-surface2 px-3 py-2 text-sm text-ink" />
          </div>
          <div>
            <label htmlFor="pac-termo" className="mb-1 block text-sm font-medium text-ink">{t('termo')}</label>
            <input id="pac-termo" type="file" accept="application/pdf,image/jpeg,image/png"
                   onChange={(e) => mudar({ termo: e.target.files?.[0] ?? null })} className="block w-full text-sm text-ink" />
            <p className="mt-1 text-xs text-ink-3">{t('termoExplica')}</p>
          </div>
        </div>
      )}
    </fieldset>
  )
}

type Lidos = { nome: string; nascimento: string; sexo: string; prontuario: string | null; queixa: string | null; tem_termo: boolean; apagados_em: string }

/** Botao "Dados do paciente" na lista para analisar (e para quem enviou). */
export function VerDadosPaciente({ imagemId }: { imagemId: number }) {
  const t = useTranslations('DadosPaciente')
  const [estado, setEstado] = useState<'fechado' | 'carregando' | 'sem' | 'erro'>('fechado')
  const [dados, setDados] = useState<Lidos | null>(null)

  async function abrir() {
    if (dados) {
      setDados(null)
      setEstado('fechado')
      return
    }
    setEstado('carregando')
    try {
      const r = await fetch(`${API}/envios/${imagemId}/dados-paciente`, { credentials: 'include' })
      if (r.status === 404) return setEstado('sem')
      if (!r.ok) return setEstado('erro')
      setDados(await r.json())
      setEstado('fechado')
    } catch {
      setEstado('erro')
    }
  }

  async function abrirTermo() {
    try {
      const r = await fetch(`${API}/envios/${imagemId}/dados-paciente/termo`, { credentials: 'include' })
      if (!r.ok) return setEstado('erro')
      const url = URL.createObjectURL(await r.blob())
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch {
      setEstado('erro')
    }
  }

  const data = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR')
  return (
    <div className="text-xs" data-teste="ver-dados-paciente">
      <button type="button" onClick={abrir} aria-expanded={!!dados} className="text-brand underline">
        {dados ? t('esconder') : t('ver')}
      </button>
      {estado === 'carregando' && <span className="ml-2 text-ink-3">{t('carregando')}</span>}
      {estado === 'sem' && <span className="ml-2 text-ink-3">{t('naoInformados')}</span>}
      {estado === 'erro' && <span role="alert" className="ml-2 text-rose-600 dark:text-rose-400">{t('erroLer')}</span>}
      {dados && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 rounded border border-base-border bg-base-surface2 p-2 text-ink">
          <dt className="text-ink-3">{t('nome')}</dt><dd>{dados.nome}</dd>
          <dt className="text-ink-3">{t('nascimento')}</dt><dd>{data(dados.nascimento)}</dd>
          <dt className="text-ink-3">{t('sexo')}</dt><dd>{dados.sexo === 'feminino' ? t('feminino') : t('masculino')}</dd>
          {dados.prontuario && (<><dt className="text-ink-3">{t('prontuario')}</dt><dd>{dados.prontuario}</dd></>)}
          {dados.queixa && (<><dt className="text-ink-3">{t('queixa')}</dt><dd className="whitespace-pre-line">{dados.queixa}</dd></>)}
          <dd className="col-span-2 mt-1 flex flex-wrap items-center gap-2">
            {dados.tem_termo && <button type="button" onClick={abrirTermo} className="text-brand underline">{t('abrirTermo')}</button>}
            <span className="text-ink-3">{t('apagadosEm', { data: data(dados.apagados_em) })}</span>
          </dd>
        </dl>
      )}
    </div>
  )
}
