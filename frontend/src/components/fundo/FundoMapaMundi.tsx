'use client'

import { useEffect, useRef } from 'react'
import type { ControleMapaMundi, IntensidadeFundo } from './motorMapaMundi'

// Fundo animado com o mapa-mundi em pontos (mesma identidade do globo da
// tela de entrada). Ocupa a tela inteira, fica ATRAS de todo o conteudo
// (z-index negativo) e e puramente decorativo: aria-hidden, sem foco e sem
// receber cliques. O desenho em si fica em motorMapaMundi.ts.
//
// O motor e criado uma unica vez; ao trocar de tela so o "modo" muda
// (intensidade e tema), sem recarregar a mascara nem piscar.

// Ceu "noite ate turquesa" (o mesmo da tela de entrada) no tema escuro e
// uma versao gelo-turquesa no tema claro. Fica aqui, junto do componente,
// para nao depender do globals.css.
const ESTILO = `
/* DISCRETO (telas internas, 01/11/2026): o mesmo mapa com ~40% de
   opacidade e um veu escuro suave atras da area de conteudo (direita do
   menu), para o texto ler melhor. No tema claro o veu e claro. */
.fundo-mapa-mundi[data-intensidade="discreto"] canvas{opacity:.9}
.fundo-mapa-veu{display:none}
.fundo-mapa-brilhos{display:none}
.fundo-mapa-mundi[data-intensidade="discreto"] .fundo-mapa-brilhos{display:block;background:
  radial-gradient(38% 42% at 8% 4%, rgba(45,212,191,.13), transparent 70%),
  radial-gradient(34% 40% at 96% 10%, rgba(129,140,248,.10), transparent 70%);}
.light .fundo-mapa-mundi:not([data-forcar-escuro])[data-intensidade="discreto"] .fundo-mapa-brilhos{background:
  radial-gradient(38% 42% at 8% 4%, rgba(45,212,191,.16), transparent 70%),
  radial-gradient(34% 40% at 96% 10%, rgba(129,140,248,.12), transparent 70%);}
.fundo-mapa-mundi[data-intensidade="discreto"] .fundo-mapa-veu{display:block;background:
  radial-gradient(ellipse 75% 70% at 58% 48%, rgba(6,10,12,.16), rgba(6,10,12,.06) 65%, transparent 100%);}
.light .fundo-mapa-mundi:not([data-forcar-escuro])[data-intensidade="discreto"] .fundo-mapa-veu{background:
  radial-gradient(ellipse 75% 70% at 58% 48%, rgba(255,255,255,.6), rgba(255,255,255,.3) 65%, transparent 100%);}
.fundo-mapa-mundi{background:
  radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.16), transparent 70%),
  linear-gradient(180deg,#000 0%,#02080A 40%,#03201F 78%,#063936 100%);}
.fundo-mapa-vinheta{background:
  radial-gradient(120% 95% at 55% 45%, transparent 45%, rgba(0,0,0,.6) 100%),
  linear-gradient(180deg, rgba(0,0,0,.35), transparent 22%);}
/* leitura (escuro): grafite bem escuro e pouco saturado (nem preto
   absoluto, nem o cinza-azulado medio de antes, que deixava a tela clara
   demais e cansava a vista); o brilho turquesa no rodape ficou discreto */
.fundo-mapa-mundi[data-intensidade="leitura"],.fundo-mapa-mundi[data-intensidade="discreto"]{background:
  radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.06), transparent 70%),
  linear-gradient(180deg,#0B1013 0%,#0C1215 45%,#0D1618 80%,#0F1C1C 100%);}
.fundo-mapa-mundi[data-intensidade="leitura"] .fundo-mapa-vinheta,.fundo-mapa-mundi[data-intensidade="discreto"] .fundo-mapa-vinheta{background:
  radial-gradient(120% 95% at 55% 45%, transparent 60%, rgba(0,0,0,.18) 100%);}
/* 18/12/2026 (pedido do Luciano): no modo DISCRETO (telas internas) o
   planeta fica em DESTAQUE, com a mesma intensidade da tela de entrada
   (foto) - gradiente vivo preto->turquesa e vinheta mais presente. O halo
   do texto (ver FundoAplicacao) continua ligado no discreto, mantendo a
   leitura. So no tema escuro; o tema claro mantem o seu gradiente proprio. */
.fundo-mapa-mundi[data-intensidade="discreto"]{background:
  radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.16), transparent 70%),
  linear-gradient(180deg,#000 0%,#02080A 40%,#03201F 78%,#063936 100%);}
.fundo-mapa-mundi[data-intensidade="discreto"] .fundo-mapa-vinheta{background:
  radial-gradient(120% 95% at 55% 45%, transparent 45%, rgba(0,0,0,.55) 100%),
  linear-gradient(180deg, rgba(0,0,0,.3), transparent 22%);}
.light .fundo-mapa-mundi:not([data-forcar-escuro]){background:
  radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.22), transparent 70%),
  linear-gradient(180deg,#FAFCFD 0%,#F2F8F9 55%,#DDF4F0 100%);}
.light .fundo-mapa-mundi:not([data-forcar-escuro])[data-intensidade="leitura"],.light .fundo-mapa-mundi:not([data-forcar-escuro])[data-intensidade="discreto"]{background:
  radial-gradient(70% 45% at 50% 100%, rgba(45,212,191,.12), transparent 70%),
  linear-gradient(180deg,#FBFCFD 0%,#F6F9FA 60%,#EAF6F4 100%);}
.light .fundo-mapa-mundi:not([data-forcar-escuro]) .fundo-mapa-vinheta{background:
  radial-gradient(120% 95% at 55% 45%, transparent 60%, rgba(148,163,184,.12) 100%);}
`

interface Props {
  intensidade: IntensidadeFundo
  forcarEscuro?: boolean
  aoMudarLongitude?: (longitude: number) => void
}

export default function FundoMapaMundi({ intensidade, forcarEscuro = false, aoMudarLongitude }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controleRef = useRef<ControleMapaMundi | null>(null)
  const lonRef = useRef(aoMudarLongitude)
  lonRef.current = aoMudarLongitude
  const modoRef = useRef({ intensidade, forcarEscuro })
  modoRef.current = { intensidade, forcarEscuro }

  useEffect(() => {
    let cancelado = false
    void import('./motorMapaMundi').then(({ iniciarMapaMundi }) => {
      if (cancelado || !canvasRef.current) return
      controleRef.current = iniciarMapaMundi({
        canvas: canvasRef.current,
        mascaraContinentes: '/login/continentes.png',
        aoMudarLongitude: (l) => lonRef.current?.(l),
        ...modoRef.current,
      })
    })
    return () => {
      cancelado = true
      controleRef.current?.desligar()
      controleRef.current = null
    }
  }, [])

  useEffect(() => {
    controleRef.current?.definirModo({ intensidade, forcarEscuro })
  }, [intensidade, forcarEscuro])

  return (
    <div
      aria-hidden="true"
      data-intensidade={intensidade}
      data-forcar-escuro={forcarEscuro ? '' : undefined}
      className="fundo-mapa-mundi pointer-events-none fixed inset-0 -z-10"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {/* vinheta: escurece as bordas para o conteudo continuar legivel */}
      <div className="fundo-mapa-vinheta absolute inset-0" />
      {/* veu do modo discreto: melhora a leitura sobre o mapa */}
      <div className="fundo-mapa-veu absolute inset-0" />
      {/* 05/12/2026 (padrao "vidro"): duas luzes suaves nas telas internas,
          para o vidro dos paineis ter cor por tras (so decorativo) */}
      <div className="fundo-mapa-brilhos absolute inset-0" />
      <style dangerouslySetInnerHTML={{ __html: ESTILO }} />
    </div>
  )
}
