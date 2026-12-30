'use client'

import { useState, FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Logo from '../../../components/Logo'
import AvisoEmail from '../../../components/AvisoEmail'

// "CADASTRE SUA INSTITUICAO" (30/11/2026, especificacao de 18/11, secao 3, passo 1).
//
// Pagina publica. A instituicao informa os dados dela e os do 1o
// administrador, declara que representa a instituicao e aceita o Termo de
// Adesao. Depois:
//   1. o servidor manda um link ao e-mail do administrador;
//   2. ele abre o link e digita a mesma senha (/instituicao/confirmar);
//   3. o administrador do Radix analisa e aprova ou recusa.
// Ninguem vira administrador sozinho (aprovacao humana obrigatoria).
//
// A resposta do servidor e sempre a mesma (inclusive para e-mail ja
// cadastrado), para nao revelar quem ja tem conta.

const TIPOS_INSTITUICAO = [
  'universidade_publica',
  'universidade_privada',
  'faculdade',
  'instituto_pesquisa',
  'hospital_ensino',
  'outro',
] as const

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']

function traduzirErro(detalhe: unknown, t: ReturnType<typeof useTranslations>): string {
  switch (detalhe) {
    case 'A senha deve ter ao menos 8 caracteres.':
      return t('erroSenhaCurta')
    case 'Essa senha é muito comum ou fácil de adivinhar. Escolha outra (dica: uma frase curta).':
      return t('erroSenhaComum')
    case 'A senha pode ter no máximo 64 caracteres (letras acentuadas e símbolos especiais ocupam mais espaço).':
      return t('erroSenhaLonga')
    case 'É preciso declarar que representa a instituição e aceitar o Termo de Adesão.':
      return t('erroDeclaracoes')
    case 'UF inválida.':
      return t('erroUf')
    case 'Não foi possível enviar o e-mail de confirmação agora. Tente de novo em alguns minutos; se continuar, avise o administrador.':
      return t('erroEmail')
    case 'O envio de e-mails está desligado neste momento, e esta ação depende dele. Avise o administrador.':
      return t('erroEmailDesligado')
    case 'Muitos pedidos para este e-mail. Se já recebeu uma mensagem do Rádix Imago, use a mais recente; senão, tente de novo daqui a uma hora.':
      return t('erroMuitosPedidos')
    default:
      return t('erroGenerico')
  }
}

const CAMPO =
  'w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30'
const ROTULO = 'mb-1.5 block text-sm font-medium text-slate-300'

export default function CadastroInstituicaoPage() {
  const t = useTranslations('CadastroInstituicao')
  const [enviado, setEnviado] = useState(false)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [emailDigitado, setEmailDigitado] = useState('')
  const [pais, setPais] = useState('Brasil')

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (carregando) return
    const f = new FormData(event.currentTarget)
    const texto = (c: string) => String(f.get(c) ?? '').trim()
    const nome = texto('nome')
    const tipo = texto('tipo')
    const adminNome = texto('admin_nome')
    const adminEmail = texto('admin_email')
    const senha = String(f.get('admin_senha') ?? '')
    const confirmar = String(f.get('confirmar_senha') ?? '')
    const declara = f.get('declara_representar') === 'on'
    const aceita = f.get('aceita_termo_adesao') === 'on'

    if (nome.length < 3 || !tipo || !adminNome || !adminEmail || !senha) {
      setErro(t('erroObrigatorios'))
      return
    }
    if (senha.length < 8) {
      setErro(t('erroSenhaCurta'))
      return
    }
    if (senha !== confirmar) {
      setErro(t('erroSenhasDiferentes'))
      return
    }
    if (!declara || !aceita) {
      setErro(t('erroDeclaracoes'))
      return
    }

    setErro('')
    setCarregando(true)
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/instituicoes/cadastro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          sigla: texto('sigla') || null,
          cidade: texto('cidade') || null,
          uf: pais === 'Brasil' ? texto('uf') || null : null,
          pais: pais.trim() || 'Brasil',
          tipo,
          admin_nome: adminNome,
          admin_email: adminEmail,
          admin_cargo: texto('admin_cargo') || null,
          admin_senha: senha,
          declara_representar: declara,
          aceita_termo_adesao: aceita,
        }),
      })
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null)
        setErro(traduzirErro(typeof dados?.detail === 'string' ? dados.detail : null, t))
        return
      }
      setEnviado(true)
    } catch {
      setErro(t('erroSemConexao'))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="relative z-10 mb-6 sm:fixed sm:left-6 sm:top-6 sm:mb-0">
        <Logo variante="login" />
      </div>

      <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-white/10 bg-white/5 p-7 shadow-2xl backdrop-blur-xl">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold tracking-tight text-white">{t('titulo')}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{t('subtitulo')}</p>
        </div>

        {enviado ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300" role="status">
              {t('sucesso')}
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
              <li>{t('passos.email')}</li>
              <li>{t('passos.analise')}</li>
              <li>{t('passos.acesso')}</li>
            </ol>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110"
            >
              {t('voltarLogin')}
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={enviar} noValidate className="space-y-6">
            <fieldset className="space-y-4">
              <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">{t('secaoInstituicao')}</legend>
              <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                <div>
                  <label htmlFor="nome" className={ROTULO}>
                    {t('nome')} <span className="text-red-400">*</span>
                  </label>
                  <input id="nome" name="nome" type="text" maxLength={200} className={CAMPO} placeholder={t('nomePlaceholder')} />
                </div>
                <div>
                  <label htmlFor="sigla" className={ROTULO}>
                    {t('sigla')}
                  </label>
                  <input id="sigla" name="sigla" type="text" maxLength={30} className={CAMPO} />
                </div>
              </div>
              <div>
                <label htmlFor="tipo" className={ROTULO}>
                  {t('tipo')} <span className="text-red-400">*</span>
                </label>
                <select id="tipo" name="tipo" defaultValue="" className={CAMPO}>
                  <option value="" disabled>
                    {t('tipoEscolha')}
                  </option>
                  {TIPOS_INSTITUICAO.map((tipo) => (
                    <option key={tipo} value={tipo} className="text-slate-900">
                      {t(`tipos.${tipo}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_6rem_10rem]">
                <div>
                  <label htmlFor="cidade" className={ROTULO}>
                    {t('cidade')}
                  </label>
                  <input id="cidade" name="cidade" type="text" maxLength={100} className={CAMPO} />
                </div>
                <div>
                  <label htmlFor="uf" className={ROTULO}>
                    {t('uf')}
                  </label>
                  <select id="uf" name="uf" defaultValue="" disabled={pais !== 'Brasil'} className={CAMPO}>
                    <option value="">—</option>
                    {UFS.map((uf) => (
                      <option key={uf} value={uf} className="text-slate-900">
                        {uf}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pais" className={ROTULO}>
                    {t('pais')}
                  </label>
                  <input id="pais" name="pais" type="text" maxLength={60} value={pais} onChange={(e) => setPais(e.target.value)} className={CAMPO} />
                </div>
              </div>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">{t('secaoAdministrador')}</legend>
              <p className="-mt-2 text-xs text-slate-400">{t('ajudaAdministrador')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="admin_nome" className={ROTULO}>
                    {t('adminNome')} <span className="text-red-400">*</span>
                  </label>
                  <input id="admin_nome" name="admin_nome" type="text" maxLength={150} className={CAMPO} />
                </div>
                <div>
                  <label htmlFor="admin_cargo" className={ROTULO}>
                    {t('adminCargo')}
                  </label>
                  <input id="admin_cargo" name="admin_cargo" type="text" maxLength={150} className={CAMPO} placeholder={t('adminCargoPlaceholder')} />
                </div>
              </div>
              <div>
                <label htmlFor="admin_email" className={ROTULO}>
                  {t('adminEmail')} <span className="text-red-400">*</span>
                </label>
                <input
                  id="admin_email"
                  name="admin_email"
                  type="email"
                  maxLength={254}
                  className={CAMPO}
                  placeholder={t('adminEmailPlaceholder')}
                  onChange={(e) => setEmailDigitado(e.target.value)}
                />
                <AvisoEmail email={emailDigitado} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin_senha" className={ROTULO}>
                    {t('senha')} <span className="text-red-400">*</span>
                  </label>
                  <input id="admin_senha" name="admin_senha" type="password" autoComplete="new-password" className={CAMPO} placeholder="••••••••" />
                </div>
                <div>
                  <label htmlFor="confirmar_senha" className={ROTULO}>
                    {t('confirmarSenha')} <span className="text-red-400">*</span>
                  </label>
                  <input id="confirmar_senha" name="confirmar_senha" type="password" autoComplete="new-password" className={CAMPO} placeholder="••••••••" />
                </div>
              </div>
              <p className="text-xs text-slate-400">{t('ajudaSegundoFator')}</p>
            </fieldset>

            <fieldset className="space-y-3 rounded-lg border border-white/10 bg-white/5 p-4">
              <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-slate-400">{t('secaoCompromissos')}</legend>
              <label className="flex items-start gap-2 text-sm text-slate-200">
                <input type="checkbox" name="declara_representar" className="mt-1" />
                <span>{t('declaraRepresentar')}</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-200">
                <input type="checkbox" name="aceita_termo_adesao" className="mt-1" />
                <span>{t('aceitaTermo')}</span>
              </label>
              <ul className="list-disc space-y-1 pl-6 text-xs text-slate-400">
                <li>{t('termo.responsabilidade')}</li>
                <li>{t('termo.finalidade')}</li>
                <li>{t('termo.auditoria')}</li>
              </ul>
              <p className="text-xs text-amber-300">{t('rascunho')}</p>
            </fieldset>

            {erro && (
              <p className="text-sm text-red-400" role="alert">
                {erro}
              </p>
            )}

            <button
              type="submit"
              disabled={carregando}
              className="w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 disabled:opacity-60"
            >
              {carregando ? t('enviando') : t('enviar')}
            </button>

            <div className="flex flex-wrap justify-center gap-4 text-sm">
              <Link href="/login" className="text-brand-300 hover:underline">
                {t('voltarLogin')}
              </Link>
              <Link href="/solicitar-acesso" className="text-brand-300 hover:underline">
                {t('pedirAcessoPessoal')}
              </Link>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
