'use client'

import { useEffect, useState, FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Logo from '../../components/Logo'
import AvisoEmail from '../../components/AvisoEmail'
import SeletorInstituicao, { type InstituicaoPublica } from '../../components/instituicoes/SeletorInstituicao'
import { guardarConviteDaUrl } from '../../lib/convitePendente'

// Valores reais do enum IntencaoPerfil no backend - so a preferencia do
// solicitante, o perfil de fato concedido e decidido pelo admin na
// aprovacao (pode ser diferente do que foi pedido aqui). O rotulo vem de
// t('perfis.<valor>'), nao fica fixo aqui.
const OPCOES_INTENCAO_PERFIL = ['curador', 'professor', 'estudante', 'pesquisador'] as const

// Mapa das mensagens conhecidas que o backend devolve pra esse fluxo
// (auth.py: request-access) - traduzidas aqui em vez de mostrar o texto
// cru vindo da API (que so existe em portugues). Qualquer mensagem NAO
// mapeada cai no fallback generico traduzido, nunca no texto original.
function traduzirErroBackend(detalhe: string | undefined, t: ReturnType<typeof useTranslations>): string {
  switch (detalhe) {
    case 'A senha deve ter ao menos 8 caracteres.':
      return t('erroSenhaCurta')
    case 'Essa senha é muito comum ou fácil de adivinhar. Escolha outra (dica: uma frase curta).':
      return t('erroSenhaComum')
    case 'A senha pode ter no máximo 64 caracteres (letras acentuadas e símbolos especiais ocupam mais espaço).':
      return t('erroSenhaLonga')
    case 'Não foi possível enviar o e-mail de confirmação agora. Tente de novo em alguns minutos; se continuar, avise o administrador.':
      return t('erroEmailConfirmacao')
    case 'O envio de e-mails está desligado neste momento, e esta ação depende dele. Avise o administrador.':
      return t('erroEmailDesligado')
    case 'Muitos pedidos para este e-mail. Se já recebeu uma mensagem do Rádix Imago, use a mais recente; senão, tente de novo daqui a uma hora.':
      return t('erroMuitosPedidos')
    default:
      return t('erroEnviarGenerico')
  }
}

export default function SolicitarAcessoPage() {
  const t = useTranslations('SolicitarAcesso')
  const [enviado, setEnviado] = useState(false)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [perfilSolicitado, setPerfilSolicitado] = useState('')
  const [emailDigitado, setEmailDigitado] = useState('')
  // instituicao escolhida na lista (30/11/2026, I8): o pedido vai para os
  // administradores dela; sem escolha, o texto digitado vai ao Radix (como antes)
  const [instituicaoEscolhida, setInstituicaoEscolhida] = useState<InstituicaoPublica | null>(null)
  // 05/12/2026: link de convite (?convite=...) - guarda neste navegador para
  // aceitar depois do login; a tela NAO mostra imagem nenhuma
  const tConvite = useTranslations('Convites')
  const [convidado, setConvidado] = useState(false)
  useEffect(() => {
    setConvidado(guardarConviteDaUrl(window.location.search))
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (carregando) return

    const formData = new FormData(event.currentTarget)
    const nome = String(formData.get('nome') ?? '').trim()
    const email = String(formData.get('email') ?? '').trim()
    const senha = String(formData.get('senha') ?? '')
    const confirmarSenha = String(formData.get('confirmar_senha') ?? '')
    const instituicao = String(formData.get('instituicao') ?? '').trim()
    const motivo = String(formData.get('motivo') ?? '').trim()

    if (!nome || !email || !senha) {
      setErro(t('erroCamposObrigatorios'))
      return
    }
    if (senha.length < 8) {
      setErro(t('erroSenhaCurta'))
      return
    }
    if (senha !== confirmarSenha) {
      setErro(t('erroSenhasDiferentes'))
      return
    }
    if (!perfilSolicitado) {
      setErro(t('erroTipoAcessoObrigatorio'))
      return
    }

    setErro('')
    setCarregando(true)

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/request-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          email,
          senha,
          instituicao: instituicao || null,
          ...(instituicaoEscolhida ? { instituicao_id: instituicaoEscolhida.id } : {}),
          perfil_solicitado: perfilSolicitado,
          motivo: motivo || null,
        }),
      })

      if (!response.ok) {
        const dados = await response.json().catch(() => null)
        setErro(traduzirErroBackend(dados?.detail, t))
        return
      }

      setEnviado(true)
    } catch {
      setErro(t('erroEnviarGenericoTentarNovamente'))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="relative z-10 mb-6 sm:fixed sm:left-6 sm:top-6 sm:mb-0">
        <Logo variante="login" />
      </div>

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/10 bg-white/5 p-7 shadow-2xl backdrop-blur-xl">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold tracking-tight text-white">{t('titulo')}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            {t('subtitulo')}
          </p>
        </div>

        {convidado && !enviado && (
          <p role="status" className="mb-4 rounded-lg border border-brand/30 bg-brand/10 p-3 text-sm leading-snug text-brand-50">
            {tConvite('recebidoCadastro')}
          </p>
        )}

        {enviado ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300" role="status">
              {t('sucessoMensagem')}
            </div>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 hover:shadow-blue-500/50"
            >
              {t('voltarLogin')}
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="nome" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('nomeCompleto')}
              </label>
              <input
                id="nome"
                name="nome"
                type="text"
                className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                placeholder={t('nomeCompletoPlaceholder')}
              />
            </div>

            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('email')}
              </label>
              <input
                id="email"
                name="email"
                type="email"
                className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                placeholder={t('emailPlaceholder')}
                onChange={(e) => setEmailDigitado(e.target.value)}
              />
              <AvisoEmail email={emailDigitado} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="senha" className="mb-1.5 block text-sm font-medium text-slate-300">
                  {t('senha')}
                </label>
                <input
                  id="senha"
                  name="senha"
                  type="password"
                  className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                  placeholder="••••••••"
                />
              </div>
              <div>
                <label htmlFor="confirmar_senha" className="mb-1.5 block text-sm font-medium text-slate-300">
                  {t('confirmar')}
                </label>
                <input
                  id="confirmar_senha"
                  name="confirmar_senha"
                  type="password"
                  className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <div>
              <label htmlFor="instituicao" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('instituicaoOpcional')}
              </label>
              <SeletorInstituicao
                id="instituicao"
                name="instituicao"
                aoEscolher={setInstituicaoEscolhida}
                className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                placeholder={t('instituicaoPlaceholder')}
              />
            </div>

            <div>
              {/* os perfis sao botoes: o titulo nomeia o GRUPO (um <label> exige um campo) */}
              <p id="tipo_acesso_rotulo" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('tipoAcesso')} <span className="text-red-400">*</span>
              </p>
              <div role="group" aria-labelledby="tipo_acesso_rotulo" className="grid grid-cols-2 gap-2">
                {OPCOES_INTENCAO_PERFIL.map((valor) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => setPerfilSolicitado(valor)}
                    aria-pressed={perfilSolicitado === valor}
                    className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                      perfilSolicitado === valor
                        ? 'border-brand bg-brand text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:border-brand/50'
                    }`}
                  >
                    {t(`perfis.${valor}` as Parameters<typeof t>[0])}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {t('ajudaTipoAcesso')}
              </p>
            </div>

            <div>
              <label htmlFor="motivo" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('motivoOpcional')}
              </label>
              <textarea
                id="motivo"
                name="motivo"
                rows={2}
                className="w-full resize-none rounded-lg border border-white/10 bg-white/5 py-2.5 px-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                placeholder={t('motivoPlaceholder')}
              />
            </div>

            {erro && (
              <p className="text-sm text-red-400" role="alert">
                {erro}
              </p>
            )}

            <button
              type="submit"
              disabled={carregando}
              className="w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 hover:shadow-blue-500/50 disabled:opacity-60"
            >
              {carregando ? t('enviando') : t('enviarSolicitacao')}
            </button>

            <div className="text-center">
              <Link href="/login" className="text-sm text-brand-300 transition-colors hover:text-brand-300">
                {t('jaTenhoConta')}
              </Link>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
