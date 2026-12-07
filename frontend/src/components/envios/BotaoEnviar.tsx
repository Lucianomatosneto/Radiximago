'use client'

/**
 * BOTAO UNICO "ENVIAR" (04/12/2026, pedido do Luciano: "os modos de enviar
 * precisam ser revistos para ver se nao tem duplicidade").
 *
 * Antes havia quatro caminhos: "Enviar por e-mail" (com a prancha, que por
 * dentro ainda tinha "para mim" e "para outros"), "Compartilhar" e "Enviar
 * para pessoas ou grupos". Agora um so botao, com duas partes:
 *
 *  1. PARA O MEU E-MAIL: esta imagem (ou as selecionadas) e a prancha em PDF;
 *  2. PARA OUTRA PESSOA DO RADIX: abre o formulario de envio (pessoas e,
 *     nas listas, grupos), que fica num painel por cima do botao.
 *
 * Quem usa passa o formulario de "outra pessoa" pronto (CompartilharImagem
 * ou EnviarParaGrupo, no modo `embutido`). Regras e limites continuam no
 * servidor, como antes.
 */
import MenuFlutuante from '../MenuFlutuante'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Mail, Send, UserRound } from 'lucide-react'
import { DialogoPrancha, IconePrancha, type GrupoPrancha } from '../impressao/MenuPrancha'

export interface PropsBotaoEnviar {
  /** classe do botao (cada barra tem o seu tamanho) */
  className: string
  /** texto do botao; padrao "Enviar" (ex.: "Enviando…" durante o envio) */
  rotulo?: string
  /** so o icone (barra rolada); o nome aparece ao parar o mouse */
  soIcone?: boolean
  desativado?: boolean
  /** menu abre para baixo (barra no topo da tela) */
  paraBaixo?: boolean
  /** imagens da prancha (PDF por e-mail) */
  grupos: GrupoPrancha[]
  /** envio direto ao proprio e-mail (ex.: "Esta imagem"); sem ele, so a prancha */
  meuEmail?: { rotulo: string; onAcao: () => void; desativado?: boolean }
  /** formulario de "outra pessoa do Radix"; sem ele, a opcao aparece desligada */
  outraPessoa?: (fechar: () => void) => ReactNode
  /** dica quando "outra pessoa" esta desligada (ex.: "Selecione imagens") */
  dicaSemOutraPessoa?: string
}

export default function BotaoEnviar({
  className,
  rotulo,
  soIcone = false,
  desativado = false,
  paraBaixo = false,
  grupos,
  meuEmail,
  outraPessoa,
  dicaSemOutraPessoa,
}: PropsBotaoEnviar) {
  const t = useTranslations('Enviar')
  const [menu, setMenu] = useState(false)
  const [painel, setPainel] = useState(false)
  // Esc fecha so o que esta aberto aqui (07/12/2026): o MenuFlutuante pega a
  // tecla antes de ela chegar ao visualizador, que tambem fecha com Esc
  const fecharMenu = useCallback(() => setMenu(false), [])
  const fecharPainel = useCallback(() => setPainel(false), [])
  const [prancha, setPrancha] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // clicar fora fecha o menu (o painel de "outra pessoa" fecha pelo proprio botao)
  useEffect(() => {
    if (!menu) return
    function fora(e: MouseEvent) {
      const alvo = e.target as Node
      if (ref.current && !ref.current.contains(alvo) && !menuRef.current?.contains(alvo)) setMenu(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [menu])

  const nome = rotulo ?? t('botao')
  const temPrancha = grupos.some((g) => g.itens.length > 0)
  const item = 'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-slate-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setMenu((v) => !v)
          setPainel(false)
        }}
        disabled={desativado}
        aria-haspopup="menu"
        aria-expanded={menu}
        title={soIcone ? nome : undefined}
        aria-label={soIcone ? nome : undefined}
        data-teste="botao-enviar"
        className={className}
      >
        <Send aria-hidden="true" className="h-3.5 w-3.5" />
        {!soIcone && <span>{nome}</span>}
        <span aria-hidden="true" className="text-xs opacity-70">▾</span>
      </button>

      {menu && (
        <MenuFlutuante ancora={ref} paraBaixo={paraBaixo} menuRef={menuRef} role="menu" ariaLabel={nome} aoFechar={fecharMenu}>
          <p className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <Mail aria-hidden="true" className="h-3.5 w-3.5" />
            {t('paraMeuEmail')}
          </p>
          {meuEmail && (
            <button
              type="button"
              role="menuitem"
              disabled={meuEmail.desativado}
              onClick={() => {
                setMenu(false)
                meuEmail.onAcao()
              }}
              className={item}
            >
              {meuEmail.rotulo}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={!temPrancha}
            onClick={() => {
              setMenu(false)
              setPrancha(true)
            }}
            className={item}
          >
            <IconePrancha por={2} className="h-4 w-4 shrink-0" />
            <span>
              {t('prancha')}
              <span className="block text-[11px] text-slate-400">{t('pranchaDica')}</span>
            </span>
          </button>

          <p className="mt-1 flex items-center gap-1.5 border-t border-base-border px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <UserRound aria-hidden="true" className="h-3.5 w-3.5" />
            {t('paraOutraPessoa')}
          </p>
          <button
            type="button"
            role="menuitem"
            disabled={!outraPessoa}
            title={!outraPessoa ? dicaSemOutraPessoa : undefined}
            onClick={() => {
              setMenu(false)
              setPainel(true)
            }}
            className={item}
          >
            <span>
              {t('escolherPessoa')}
              <span className="block text-[11px] text-slate-400">
                {outraPessoa ? t('escolherPessoaDica') : dicaSemOutraPessoa}
              </span>
            </span>
          </button>
        </MenuFlutuante>
      )}

      {painel && outraPessoa && (
        <MenuFlutuante ancora={ref} paraBaixo={paraBaixo} menuRef={menuRef} role="dialog" ariaLabel={t('paraOutraPessoa')} className="w-80 p-3" aoFechar={fecharPainel}>
          {outraPessoa(() => setPainel(false))}
        </MenuFlutuante>
      )}
      {prancha && <DialogoPrancha grupos={grupos} modo="email" onFechar={() => setPrancha(false)} />}
    </div>
  )
}
