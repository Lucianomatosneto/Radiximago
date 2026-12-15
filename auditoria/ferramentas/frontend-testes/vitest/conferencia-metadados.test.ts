// 15/12/2026 (pedido do Luciano): no modo "so anonimizacao e regiao"
// (modo_curadoria 'metadados') as secoes de patologia - achados, erro tecnico
// e descricao didatica - NAO aparecem na tela. Logo, a "Conferencia antes de
// aprovar" nao deve avisar que elas faltam nem cobrar o roteiro delas.
import { expect, it } from 'vitest'
import { conferirFicha, type FichaConferencia } from '../../../../frontend/src/lib/conferenciaFicha'
import type { SecaoFicha } from '../../../../frontend/src/lib/secoesCuradoria'

const base: FichaConferencia = {
  tipo_radiografia: 'periapical',
  dentes: [36],
  genero: 'feminino',
  qualidade_tecnica: 'boa',
  anonimizacao_validada: true,
  alteracoes_observadas: [],
  achados_detalhe: '',
  descricao_didatica: '',
  marcacoes: [],
  achados: [],
  sem_alteracoes: false,
}

const pendentes: SecaoFicha[] = ['achados', 'erro_tecnico', 'descricao', 'observacoes']

function chaves(modo: 'completa' | 'metadados') {
  return conferirFicha(base, 0, pendentes, modo).map((i) => i.chave)
}

function secoesPendentesAvisadas(modo: 'completa' | 'metadados') {
  return conferirFicha(base, 0, pendentes, modo)
    .filter((i) => i.chave === 'secaoPendente')
    .map((i) => i.secao)
}

it('modo completa: avisa achados, descricao vazia e o roteiro das secoes de patologia', () => {
  const ch = chaves('completa')
  expect(ch).toContain('semAchados')
  expect(ch).toContain('descricaoVazia')
  expect(secoesPendentesAvisadas('completa')).toEqual(
    expect.arrayContaining(['achados', 'erro_tecnico', 'observacoes']),
  )
})

it('modo metadados: NAO avisa achados, descricao nem o roteiro das secoes escondidas', () => {
  const ch = chaves('metadados')
  expect(ch).not.toContain('semAchados')
  expect(ch).not.toContain('descricaoVazia')
  expect(ch).not.toContain('marcacaoSemAchado')
  const secoes = secoesPendentesAvisadas('metadados')
  expect(secoes).not.toContain('achados')
  expect(secoes).not.toContain('erro_tecnico')
  expect(secoes).not.toContain('descricao')
})

it('modo metadados: mantem os obrigatorios dos dois modos (anonimizacao e tipo bloqueiam)', () => {
  const semAnon = conferirFicha({ ...base, anonimizacao_validada: false, tipo_radiografia: '' }, 0, pendentes, 'metadados')
  const bloqueios = semAnon.filter((i) => i.nivel === 'bloqueio').map((i) => i.chave)
  expect(bloqueios).toContain('anonimizacao')
  expect(bloqueios).toContain('tipo')
})

it('modo metadados: observacoes (secao visivel nesse modo) ainda pode entrar no roteiro', () => {
  // observacoes NAO esta escondida no modo metadados, entao seu lembrete de
  // roteiro continua valendo
  expect(secoesPendentesAvisadas('metadados')).toContain('observacoes')
})
