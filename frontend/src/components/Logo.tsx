/* eslint-disable @next/next/no-img-element */
import { useTranslations } from 'next-intl'

type VarianteLogo = 'navbar' | 'sidebar' | 'login' | 'hero' | 'footer' | 'icone' | 'marca' | 'escuro'

interface LogoProps {
  /** Contexto de uso - cada um tem o tamanho definido na identidade visual. */
  variante: VarianteLogo
  className?: string
  /** true = a marca esta sempre sobre fundo escuro (ex.: barra da tela de
   * login), entao usa so a versao clara, seja qual for o tema do aparelho. */
  fundoEscuro?: boolean
}

// MARCA OFICIAL (16/12/2026): perfil de rosto com as faixas de "corte"
// (fatias de imagem) e os pixels subindo + nome "RADIX IMAGO" + descricao
// "GLOBAL SCIENTIFIC IMAGE LIBRARY". Arquivos em public/assets:
//   logo-radix-imago-simbolo.png    -> so o rosto (cores originais, p/ fundo claro)
//   logo-radix-imago-nome.png       -> so o nome "RADIX IMAGO"
//   logo-radix-imago-descricao.png  -> so a descricao, com os tracos turquesa
//   logo-radix-imago-completo.png   -> rosto + nome + descricao empilhados
// Cada um tem a versao "-claro" (azul-marinho trocado por branco) para os
// fundos escuros. As duas versoes sao desenhadas e o CSS (globals.css,
// ".logo-sobre-escuro" / ".logo-sobre-claro") mostra so a certa para o tema.
//
// Nos lugares pequenos (barras e menu) o rosto e o nome ficam lado a lado e
// a descricao NAO entra como imagem (ficaria minuscula e ilegivel); quando
// cabe, ela aparece como texto traduzido (mensagens "Logo.tagline").
const CONFIG_POR_VARIANTE: Record<
  VarianteLogo,
  {
    /** true = logo completo empilhado (rosto, nome e descricao) */
    empilhado: boolean
    /** altura do rosto (lado a lado) ou do logo completo (empilhado), em px */
    alturaPx: number
    /** true = mostra so o rosto */
    somenteIcone?: boolean
    /** true = descricao em texto ao lado (variantes lado a lado) */
    tagline?: boolean
  }
> = {
  navbar: { empilhado: false, alturaPx: 36 },
  sidebar: { empilhado: false, alturaPx: 40, tagline: true },
  footer: { empilhado: false, alturaPx: 30 },
  escuro: { empilhado: false, alturaPx: 30 },
  icone: { empilhado: false, alturaPx: 28, somenteIcone: true },
  // so o rosto, maior (menu lateral recolhido)
  marca: { empilhado: false, alturaPx: 40, somenteIcone: true },
  login: { empilhado: true, alturaPx: 150 },
  hero: { empilhado: true, alturaPx: 220 },
}

// proporcoes (largura / altura) dos arquivos recortados
const PROPORCAO_SIMBOLO = 510 / 505
const PROPORCAO_NOME = 1048 / 88
const PROPORCAO_COMPLETO = 1053 / 653

/** Desenha as duas versoes (fundo claro e fundo escuro) do mesmo arquivo. */
function ImagemTema({ base, altura, proporcao, fundoEscuro }: { base: string; altura: number; proporcao: number; fundoEscuro: boolean }) {
  const largura = Math.round(altura * proporcao)
  const estilo = { width: largura, height: altura }
  const comum = { alt: '', 'aria-hidden': true, width: largura, height: altura, style: estilo, decoding: 'async' as const, draggable: false }
  if (fundoEscuro) return <img src={`/assets/${base}-claro.png`} {...comum} className="block shrink-0" />
  return (
    <>
      <img src={`/assets/${base}-claro.png`} {...comum} className="logo-sobre-escuro shrink-0" />
      <img src={`/assets/${base}.png`} {...comum} className="logo-sobre-claro shrink-0" />
    </>
  )
}

export default function Logo({ variante, className = '', fundoEscuro = false }: LogoProps) {
  const cfg = CONFIG_POR_VARIANTE[variante]
  const t = useTranslations('Logo')

  if (cfg.empilhado) {
    return (
      <div className={`animar-logo-entrada flex flex-col items-center ${className}`} aria-label="Radix Imago" role="img">
        <ImagemTema base="logo-radix-imago-completo" altura={cfg.alturaPx} proporcao={PROPORCAO_COMPLETO} fundoEscuro={fundoEscuro} />
      </div>
    )
  }

  // nome com ~40% da altura do rosto
  const alturaNome = Math.max(10, Math.round(cfg.alturaPx * 0.36))
  return (
    <div className={`animar-logo-entrada flex flex-row items-center gap-2 ${className}`} aria-label="Radix Imago" role="img">
      <ImagemTema base="logo-radix-imago-simbolo" altura={cfg.alturaPx} proporcao={PROPORCAO_SIMBOLO} fundoEscuro={fundoEscuro} />
      {!cfg.somenteIcone && (
        <div className={`flex flex-col justify-center gap-1 ${variante === 'navbar' ? 'max-sm:hidden' : ''}`}>
          <ImagemTema base="logo-radix-imago-nome" altura={alturaNome} proporcao={PROPORCAO_NOME} fundoEscuro={fundoEscuro} />
          {cfg.tagline && (
            <span className="text-[9px] font-medium uppercase leading-tight tracking-wide text-ink-3" style={{ maxWidth: Math.round(alturaNome * PROPORCAO_NOME) }}>
              {t('tagline')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
