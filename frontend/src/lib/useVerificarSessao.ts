'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { EVENTO_TERMOS_ACEITOS, faltaAceitarTermo, obterSessaoAtual, type SessaoUsuario } from './sessao'

/**
 * SESSAO NAS TELAS, NO PADRAO DOS GRANDES SISTEMAS (Fase 3e, 16/11/2026).
 *
 * So o SERVIDOR desloga: a tela vai ao login apenas quando o servidor
 * recusa a sessao (401). Quando a pergunta nem chega (Wi-Fi oscilou) ou o
 * servidor falha (5xx), a pessoa FICA na tela, ve o aviso "Sem conexao" com
 * o botao "Tentar de novo", e a verificacao e refeita sozinha quando o
 * navegador avisa que a internet voltou (evento "online").
 *
 * Enquanto a sessao nao e confirmada, nada restrito aparece: a tela so
 * recebe a sessao (aoValida) depois que o servidor confirma. Nada e
 * guardado no navegador (sem localStorage/IndexedDB).
 *
 * Uso nas telas:
 *   const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao, { semConexao }) => {
 *     ... o que a tela fazia com a sessao (perfil, carregar dados) ...
 *   })
 *   ...
 *   if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
 *
 * Se os DADOS da tela tambem nao chegarem por falta de conexao, a tela chama
 * semConexao() e mostra o mesmo aviso (e o "Tentar de novo" refaz tudo).
 *
 * TERMOS (decisao D11, 07/12/2026): logada, mas com um termo ainda por
 * aceitar, a tela NAO recebe a sessao (aoValida nao e chamada) e por isso nao
 * pede dados que o servidor recusaria. Ela fica como esta, por baixo da
 * janela do termo, e confere de novo quando o aceite acontece (ver
 * lib/sessao.ts, avisarTermosAceitos).
 */
export function useVerificarSessao(
  aoValida: (sessao: SessaoUsuario, ajuda: { semConexao: () => void }) => unknown,
  opcoes?: { aoInvalida?: () => void }
): { semConexao: boolean; verificando: boolean; tentarDeNovo: () => void } {
  const router = useRouter()
  const [semConexao, setSemConexao] = useState(false)
  const [verificando, setVerificando] = useState(false)
  // sempre a versao mais recente do que a tela passou (sem refazer a verificacao a cada desenho)
  const aoValidaRef = useRef(aoValida)
  const aoInvalidaRef = useRef(opcoes?.aoInvalida)
  aoValidaRef.current = aoValida
  aoInvalidaRef.current = opcoes?.aoInvalida
  const ativo = useRef(true)
  const emAndamento = useRef(false)
  // o que falta para a tela valer. Fica numa ref, e nao so no estado, porque os
  // avisos abaixo podem chegar antes de o React redesenhar a tela: antes se
  // perdiam, e a tela ficava em "Sem conexao" com a internet ja de volta (RDX-080)
  const falta = useRef<'resposta' | 'conexao' | 'termo' | 'nada'>('resposta')
  // aviso que chegou no meio de uma conferencia: confere outra vez no fim dela,
  // se a tela ainda nao puder abrir
  const repetirDepois = useRef(false)

  const ficarSemConexao = useCallback(() => {
    if (!ativo.current) return
    falta.current = 'conexao'
    setSemConexao(true)
  }, [])

  const verificar = useCallback(async () => {
    if (emAndamento.current) return // ja esta conferindo: nao pergunta duas vezes
    emAndamento.current = true
    setVerificando(true)
    try {
      const resultado = await obterSessaoAtual()
      if (!ativo.current) return // a tela ja foi fechada
      if (resultado.estado === 'valida') {
        setSemConexao(false)
        // falta aceitar um termo: a tela ainda nao recebe a sessao (D11)
        falta.current = faltaAceitarTermo(resultado.sessao) ? 'termo' : 'nada'
        if (falta.current === 'nada') aoValidaRef.current(resultado.sessao, { semConexao: ficarSemConexao })
      } else if (resultado.estado === 'invalida') {
        falta.current = 'nada'
        if (aoInvalidaRef.current) aoInvalidaRef.current()
        else router.push('/login')
      } else {
        ficarSemConexao()
      }
    } finally {
      emAndamento.current = false
      if (ativo.current) setVerificando(false)
      // a resposta acima pode ser de antes do aviso
      const repetir = repetirDepois.current && falta.current !== 'nada'
      repetirDepois.current = false
      if (repetir && ativo.current) void verificar()
    }
  }, [router, ficarSemConexao])

  useEffect(() => {
    ativo.current = true
    void verificar()
    return () => {
      ativo.current = false
    }
  }, [verificar])

  // a internet voltou, ou o termo foi aceito: confere de novo sozinha, se era isso que faltava
  useEffect(() => {
    const aoAvisar = (motivo: 'conexao' | 'termo') => () => {
      if (!emAndamento.current) {
        // aceite com "Sem conexao" na tela: um pedido antigo pode ter falhado depois de a janela do
        // termo abrir, e o aceite prova que o servidor respondeu (RDX-096)
        // A conferencia parte do aceite, e nao da volta da internet: se ela voltar no meio, vale repetir
        if (motivo === 'termo' && falta.current === 'conexao') falta.current = 'termo'
        if (falta.current === motivo) void verificar()
      } else if (motivo === 'termo' || falta.current !== 'conexao') {
        // com "Sem conexao" na tela, a conferencia no ar ja e a da volta: uma pergunta basta
        repetirDepois.current = true
      }
    }
    const aoVoltar = aoAvisar('conexao')
    const aoAceitar = aoAvisar('termo')
    window.addEventListener('online', aoVoltar)
    window.addEventListener(EVENTO_TERMOS_ACEITOS, aoAceitar)
    return () => {
      window.removeEventListener('online', aoVoltar)
      window.removeEventListener(EVENTO_TERMOS_ACEITOS, aoAceitar)
    }
  }, [verificar])

  return { semConexao, verificando, tentarDeNovo: () => void verificar() }
}

/**
 * Para pecas que so MOSTRAM ou ESCONDEM opcoes conforme o perfil (menu,
 * barra do topo, botoes): devolve a sessao apenas quando o servidor confirma;
 * em qualquer outro caso, nada (e nada restrito aparece). Nao manda ao login
 * (isso e da tela). Sem conexao, confere de novo quando a internet volta.
 * Com um termo ainda por aceitar (D11), tambem nada: continua "conferindo"
 * e confere de novo quando o aceite acontece.
 */
export function useSessaoAtual(): SessaoUsuario | null {
  return useSessaoComEstado().sessao
}

/** a sessao e em que pe esta a conferencia ("conferindo" = ainda nao respondeu) */
export function useSessaoComEstado(): { sessao: SessaoUsuario | null; estado: 'conferindo' | 'valida' | 'invalida' | 'sem_conexao' } {
  const [sessao, setSessao] = useState<SessaoUsuario | null>(null)
  // 'conferindo' tambem escuta o "online": se a internet volta enquanto a
  // primeira pergunta ainda esta no ar, a volta nao se perde
  const [estado, setEstado] = useState<'conferindo' | 'valida' | 'invalida' | 'sem_conexao'>('conferindo')

  // so a conferencia mais nova vale: a resposta de uma anterior ao aceite do termo nao desfaz a nova
  const vez = useRef(0)
  const noAr = useRef(false)
  const voltouNoMeio = useRef(false)

  const verificar = useCallback(async () => {
    const esta = ++vez.current
    noAr.current = true
    let resultado: Awaited<ReturnType<typeof obterSessaoAtual>>
    do {
      // a pergunta no ar e uma so para a pagina inteira (lib/sessao.ts): se a internet volta antes de
      // ela falhar, perguntar na hora daria a mesma falha. Repete depois dela (RDX-096)
      voltouNoMeio.current = false
      resultado = await obterSessaoAtual()
      if (esta !== vez.current) return
    } while (resultado.estado === 'sem_conexao' && voltouNoMeio.current)
    noAr.current = false
    // logada, mas falta aceitar um termo: ainda nao entrega a sessao (D11)
    const liberada = resultado.estado === 'valida' && !faltaAceitarTermo(resultado.sessao)
    setSessao(resultado.estado === 'valida' && liberada ? resultado.sessao : null)
    setEstado(resultado.estado === 'valida' && !liberada ? 'conferindo' : resultado.estado)
  }, [])

  useEffect(() => {
    void verificar()
    return () => {
      vez.current += 1 // a peca saiu da tela: nenhuma resposta vale mais
    }
  }, [verificar])

  const escutarVolta = estado === 'conferindo' || estado === 'sem_conexao'
  useEffect(() => {
    if (!escutarVolta) return
    const aoVoltar = () => {
      if (noAr.current) voltouNoMeio.current = true
      else void verificar()
    }
    const aoAceitar = () => void verificar()
    window.addEventListener('online', aoVoltar)
    window.addEventListener(EVENTO_TERMOS_ACEITOS, aoAceitar)
    return () => {
      window.removeEventListener('online', aoVoltar)
      window.removeEventListener(EVENTO_TERMOS_ACEITOS, aoAceitar)
    }
  }, [escutarVolta, verificar])

  return { sessao, estado }
}
