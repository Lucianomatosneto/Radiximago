'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

/**
 * LISTA DE INSTITUICOES COM BUSCA (30/11/2026, decisao I8).
 *
 * No "Pedir acesso", a pessoa digita parte do nome ou a sigla e escolhe a
 * instituicao na lista (so as ATIVAS, so nome e sigla - GET /instituicoes/lista).
 * Escolhida a instituicao, o pedido vai para os administradores DELA.
 *
 * Se a instituicao nao estiver na lista, o texto digitado continua valendo
 * como antes (vai para o administrador do Radix), e ha o link para
 * "Cadastre sua instituicao".
 *
 * Acessibilidade: campo com role="combobox" e lista role="listbox" (padrao
 * ARIA de caixa de combinacao); setas para cima/baixo, Enter escolhe, Esc fecha.
 */
export interface InstituicaoPublica {
  id: number
  nome: string
  sigla: string | null
}

interface Props {
  /** id do campo (para o <label htmlFor>) */
  id: string
  /** nome do campo no formulario (o texto digitado/escolhido) */
  name: string
  placeholder?: string
  /** avisa a tela qual instituicao foi escolhida (null = nenhuma da lista) */
  aoEscolher: (instituicao: InstituicaoPublica | null) => void
  className?: string
}

export function rotuloInstituicao(i: InstituicaoPublica): string {
  return i.sigla ? `${i.nome} (${i.sigla})` : i.nome
}

export default function SeletorInstituicao({ id, name, placeholder, aoEscolher, className }: Props) {
  const t = useTranslations('SeletorInstituicao')
  const idLista = useId()
  const [texto, setTexto] = useState('')
  const [opcoes, setOpcoes] = useState<InstituicaoPublica[]>([])
  const [aberta, setAberta] = useState(false)
  const [destaque, setDestaque] = useState(-1)
  const [escolhida, setEscolhida] = useState<InstituicaoPublica | null>(null)
  const [buscou, setBuscou] = useState(false)
  const ultimo = useRef(0)

  // busca so depois que a pessoa digita (espera 250 ms entre teclas)
  useEffect(() => {
    const termo = texto.trim()
    if (!termo || (escolhida && rotuloInstituicao(escolhida) === texto)) {
      setOpcoes([])
      setBuscou(false)
      return
    }
    const numero = ++ultimo.current
    const espera = setTimeout(() => {
      fetch(`${process.env.NEXT_PUBLIC_API_URL}/instituicoes/lista?q=${encodeURIComponent(termo.slice(0, 60))}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => {
          if (numero !== ultimo.current) return // resposta velha: outra busca ja saiu
          setOpcoes(Array.isArray(d) ? d.slice(0, 20) : [])
          setBuscou(true)
          setDestaque(-1)
        })
        .catch(() => {
          if (numero === ultimo.current) {
            setOpcoes([])
            setBuscou(true)
          }
        })
    }, 250)
    return () => clearTimeout(espera)
  }, [texto, escolhida])

  function escolher(i: InstituicaoPublica) {
    setEscolhida(i)
    setTexto(rotuloInstituicao(i))
    setAberta(false)
    setOpcoes([])
    aoEscolher(i)
  }

  function aoDigitar(valor: string) {
    setTexto(valor)
    setAberta(true)
    if (escolhida) {
      // mudou o texto depois de escolher: deixa de valer a escolha
      setEscolhida(null)
      aoEscolher(null)
    }
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!aberta || opcoes.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setDestaque((d) => (d + 1) % opcoes.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setDestaque((d) => (d <= 0 ? opcoes.length - 1 : d - 1))
    } else if (e.key === 'Enter' && destaque >= 0) {
      e.preventDefault()
      escolher(opcoes[destaque])
    } else if (e.key === 'Escape') {
      setAberta(false)
    }
  }

  const mostrarLista = aberta && opcoes.length > 0
  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={mostrarLista}
        aria-controls={idLista}
        aria-activedescendant={mostrarLista && destaque >= 0 ? `${idLista}-${destaque}` : undefined}
        autoComplete="off"
        value={texto}
        maxLength={150}
        onChange={(e) => aoDigitar(e.target.value)}
        onKeyDown={aoTeclar}
        onBlur={() => setTimeout(() => setAberta(false), 150)}
        onFocus={() => setAberta(true)}
        placeholder={placeholder}
        className={className}
      />
      {mostrarLista && (
        <ul
          id={idLista}
          role="listbox"
          className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-white/10 bg-slate-900/95 py-1 text-sm text-slate-100 shadow-xl backdrop-blur"
        >
          {opcoes.map((i, n) => (
            <li
              key={i.id}
              id={`${idLista}-${n}`}
              role="option"
              aria-selected={n === destaque}
              onMouseDown={(e) => {
                e.preventDefault()
                escolher(i)
              }}
              className={`cursor-pointer px-3 py-2 ${n === destaque ? 'bg-brand/40' : 'hover:bg-white/10'}`}
            >
              {rotuloInstituicao(i)}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-xs text-slate-400" aria-live="polite">
        {escolhida
          ? t('escolhida')
          : buscou && texto.trim() && opcoes.length === 0
            ? t('naoEncontrada')
            : t('ajuda')}{' '}
        {!escolhida && (
          <Link href="/instituicao/cadastro" className="text-brand-300 hover:underline">
            {t('cadastrar')}
          </Link>
        )}
      </p>
    </div>
  )
}
