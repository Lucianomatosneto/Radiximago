// @vitest-environment jsdom
//
// RESUMO DAS IMAGENS (Inicio e Painel administrativo): PEDIDOS DE SEGUNDA
// OPINIAO EM ABERTO (decisao D12 do responsavel, 07/12/2026; achado N-10).
// O cartao "Aguardando segunda opiniao" conta IMAGENS nessa situacao. Uma
// imagem aprovada pode ter pedido de segunda opiniao e continuar aprovada:
// o cartao mostrava 0 com 3 pedidos em aberto. Agora o cartao informa tambem
// os pedidos em aberto.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ResumoImagens, { type ContagemImagens } from '../../../../frontend/src/components/ResumoImagens'
import { montarTela } from './apoio/montar'

const BASE: ContagemImagens = {
  total: 64,
  aguardando_curadoria: 60,
  por_situacao: { sem_ficha: 55, pendente: 3, em_analise: 2, segunda_opiniao: 0, aprovada: 4, descartada: 0, baixa_qualidade: 0, arquivada: 0 },
  desativadas: 0,
}

/** O cartao "Aguardando segunda opiniao" (o texto do rotulo e a caixa em volta dele). */
const cartao = () => screen.getByText('Aguardando segunda opinião').parentElement as HTMLElement

afterEach(() => cleanup())

describe('cartao "Aguardando segunda opinião" com os pedidos em aberto', () => {
  it('3 pedidos em imagens aprovadas: o cartao continua 0 (imagens na situacao) e avisa dos 3 pedidos', () => {
    montarTela(<ResumoImagens imagens={{ ...BASE, segunda_opiniao_pedidos: { abertos: 3, em_aprovadas: 3 } }} />)
    expect(cartao().textContent).toContain('0')
    expect(cartao().textContent).toContain('Pedidos em aberto: 3 (3 em imagens aprovadas)')
  })

  it('um so pedido, em imagem aprovada: singular', () => {
    montarTela(<ResumoImagens imagens={{ ...BASE, segunda_opiniao_pedidos: { abertos: 1, em_aprovadas: 1 } }} />)
    expect(cartao().textContent).toContain('Pedidos em aberto: 1 (1 em imagem aprovada)')
  })

  it('pedidos so de imagens que estao na situacao "segunda opiniao": sem a parte das aprovadas', () => {
    const imagens = { ...BASE, por_situacao: { ...BASE.por_situacao, segunda_opiniao: 2, em_analise: 0 }, segunda_opiniao_pedidos: { abertos: 2, em_aprovadas: 0 } }
    montarTela(<ResumoImagens imagens={imagens} />)
    expect(cartao().textContent).toContain('Pedidos em aberto: 2')
    expect(cartao().textContent).not.toContain('aprovada')
  })

  it('nenhum pedido em aberto, ou servidor antigo (sem o campo): o cartao fica como era', () => {
    montarTela(<ResumoImagens imagens={{ ...BASE, segunda_opiniao_pedidos: { abertos: 0, em_aprovadas: 0 } }} />)
    expect(cartao().textContent).not.toContain('Pedidos em aberto')
    cleanup()
    montarTela(<ResumoImagens imagens={BASE} />)
    expect(cartao().textContent).not.toContain('Pedidos em aberto')
  })

  it('a conferencia da soma continua igual: os pedidos nao entram nela', () => {
    montarTela(<ResumoImagens imagens={{ ...BASE, segunda_opiniao_pedidos: { abertos: 3, em_aprovadas: 3 } }} />)
    expect(screen.getByText(/60 \+ 4 \+ 0 \+ 0 \+ 0 \+ 0/).textContent).toContain('✓')
  })
})
