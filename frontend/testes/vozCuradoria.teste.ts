// Testes do interpretador da curadoria por voz (regras fixas).
// Rodar dentro da pasta frontend:  npx tsx testes/vozCuradoria.teste.ts

import type { SecaoFicha } from '../src/lib/secoesCuradoria'
import { aplicarMacro, escolherSugestaoPorVoz, interpretar, itemResolvidoPelaFala, type FichaVoz, type OpcoesInterpretar } from '../src/lib/vozCuradoria'
const vazia: FichaVoz = { tipo_radiografia: 'panoramica', dentes: [], idade_min: '', idade_max: '', genero: '', marcacoes: [
  { id: 'a', tipo: 'oval', x: .1, y: .1, largura: .1, altura: .1 }, { id: 'b', tipo: 'seta', x1: 0, y1: 0, x2: .2, y2: .2 }],
  achados_detalhe: '', alteracoes_observadas: [], qualidade_tecnica: '', descricao_didatica: '', observacoes_internas: '', termos: [] }
const vocab = [{ id: 7, termo: 'Calcificação pulpar', sinonimos: [{ sinonimo: 'nódulo pulpar' }] }]
let falhas = 0
function caso(nome: string, texto: string, verificar: (r: ReturnType<typeof interpretar>) => boolean, secaoAtiva?: SecaoFicha, extra: Omit<OpcoesInterpretar, 'secaoAtiva'> = {}) {
  const r = interpretar(texto, vazia, vocab, { secaoAtiva, ...extra })
  const ok = verificar(r)
  if (!ok) falhas++
  console.log(ok ? 'OK  ' : 'FALHA', nome)
  if (!ok) console.log(JSON.stringify({ f: r.ficha, alt: r.alteracoes, nr: r.naoReconhecidos.map(n => [n.texto, n.sugestoes.map(s => s.rotulo)]), c: r.comandos }, null, 1))
}
caso('exemplo completo', 'Periapical, qualidade boa, dente 36 e 37. Achado outro: reabsorção cervical. Alteração perda óssea vertical. Descrição: imagem didática para estudo de reabsorção, fim. Leve espessamento do ligamento.', r =>
  r.ficha.tipo_radiografia === 'periapical' && r.ficha.qualidade_tecnica === 'boa' && r.ficha.dentes.join() === '36,37' &&
  r.ficha.achados_detalhe === 'Reabsorção cervical' && r.ficha.alteracoes_observadas.includes('perda_ossea_vertical') &&
  r.ficha.descricao_didatica === 'Imagem didática para estudo de reabsorção' &&
  r.ficha.alteracoes_observadas.includes('alargamento_ligamento_periodontal') && r.naoReconhecidos.length === 1 && r.naoReconhecidos[0].texto === 'Leve')
caso('dentes por extenso e digito a digito', 'dentes trinta e seis, quarenta e seis e tres sete', r => r.ficha.dentes.join() === '36,37,46')
caso('dente incluso nao e palavra-guia', 'dente incluso', r => r.ficha.alteracoes_observadas.includes('dente_incluso') && r.ficha.dentes.length === 0)
caso('marcacao com achado e outro', 'marcação um cárie. marcação dois outro: nódulo calcificado', r =>
  r.ficha.marcacoes[0].achado === 'carie' && r.ficha.marcacoes[1].achado === 'outro' && r.ficha.marcacoes[1].achado_descricao === 'Nódulo calcificado')
caso('marcacao outro com termo liga termo', 'marcação dois outro: nódulo pulpar', r => r.ficha.marcacoes[1].achado === 'outro' && r.ficha.termos.includes(7))
caso('marcacao inexistente', 'marcação cinco cárie', r => r.naoReconhecidos.some(n => n.texto.includes('Marcação 5')))
caso('termo do vocabulario por sinonimo', 'alteração nódulo pulpar', r => r.ficha.termos.includes(7) && r.ficha.achados_detalhe === 'Calcificação pulpar')
caso('outro que e termo vira termo', 'outro: nodulo pulpar', r => r.ficha.termos.includes(7))
caso('idade e sexo', 'idade de 30 a 45 anos, sexo feminino', r => r.ficha.idade_min === '30' && r.ficha.idade_max === '45' && r.ficha.genero === 'feminino')
caso('comandos', 'salvar. desfazer', r => r.comandos.join() === 'salvar,desfazer')
caso('corrigir dente', 'dente 36. corrigir dente 36 para 46', r => r.ficha.dentes.join() === '46')
caso('parecido vira duvida, nao preenche', 'reabsorsão radicular externa', r =>
  r.ficha.alteracoes_observadas.length === 0 && r.alteracoes.length === 0 && r.naoReconhecidos.length === 1 &&
  r.naoReconhecidos[0].parecido === true && r.naoReconhecidos[0].sugestoes[0].destino?.valor === 'reabsorcao_radicular_externa')
caso('carie sozinha pede escolha', 'cárie', r => r.naoReconhecidos.length === 1 && r.naoReconhecidos[0].sugestoes.length >= 4)
caso('continuar descricao', 'descrição: primeira parte fim. continuar descrição: segunda parte', r => r.ficha.descricao_didatica === 'Primeira parte; Segunda parte')
caso('achados detalhados livre', 'achados detalhados: área radiolúcida na região apical do dente 36', r => r.ficha.achados_detalhe === 'Área radiolúcida na região apical do dente 36' && r.ficha.dentes.length === 0)
caso('apagar descricao', 'apagar descrição', r => r.ficha.descricao_didatica === '' && r.alteracoes.length === 1)
caso('panoramica bitewing', 'panorâmica', r => r.ficha.tipo_radiografia === 'panoramica')
caso('qualidade ruim', 'qualidade ruim', r => r.ficha.qualidade_tecnica === 'insatisfatoria')
caso('frase totalmente desconhecida', 'o paciente mexeu muito durante o exame', r => r.naoReconhecidos.length === 1 && Object.keys(r.ficha).length > 0)
// ---- secao ativa (coluna da ficha)
caso('descricao ativa recebe fala sem guia', 'imagem com boa nitidez mostrando lesão periapical no dente 36', r =>
  r.ficha.descricao_didatica === 'Imagem com boa nitidez mostrando lesão periapical no dente 36' && r.ficha.dentes.length === 0 &&
  r.ficha.alteracoes_observadas.length === 0 && r.naoReconhecidos.length === 0, 'descricao')
caso('observacoes ativa ate fim e depois regras normais', 'conferir com o professor fim. qualidade boa', r =>
  r.ficha.observacoes_internas === 'Conferir com o professor' && r.ficha.qualidade_tecnica === 'boa', 'observacoes')
caso('palavra-guia vence a secao ativa', 'dente 36 e 37', r => r.ficha.dentes.join() === '36,37' && r.ficha.descricao_didatica === '', 'descricao')
caso('observacoes ativa recebe texto', 'reabsorção cervical na distal', r => r.ficha.observacoes_internas === 'Reabsorção cervical na distal', 'observacoes')
caso('achados ativa sem a palavra marcacao', 'um cárie', r => r.ficha.marcacoes[0].achado === 'carie', 'achados')
caso('dados ativa continua com regras normais', 'o paciente mexeu', r => r.naoReconhecidos.length === 1, 'dados')
caso('comandos de navegacao', 'próxima seção', r => r.comandos.join() === 'proxima_secao' && r.ficha.descricao_didatica === '', 'descricao')
caso('secao anterior', 'seção anterior', r => r.comandos.join() === 'secao_anterior')
// ---- frases aprendidas e macros
const aprendidas = { frasesAprendidas: [{ frase: 'reabsorsão radicular externa', alteracao: 'reabsorcao_radicular_externa' }] }
caso('frase aprendida vira reconhecimento exato', 'reabsorsão radicular externa', r =>
  r.ficha.alteracoes_observadas.includes('reabsorcao_radicular_externa') && r.naoReconhecidos.length === 0, undefined, aprendidas)
const macros = { macros: [
  { id: 1, nome: 'Periapical normal', conteudo: { descricao_didatica: 'Radiografia periapical sem alterações.', tipo_radiografia: 'periapical', qualidade_tecnica: 'boa' } },
  { id: 2, nome: 'Cárie profunda', conteudo: { alteracoes_observadas: ['carie_proxima_polpa'], achados_detalhe: 'Cárie extensa' } },
] }
caso('macro exata aplica', 'macro periapical normal. dente 36', r =>
  r.ficha.descricao_didatica === 'Radiografia periapical sem alterações.' && r.ficha.tipo_radiografia === 'periapical' &&
  r.ficha.qualidade_tecnica === 'boa' && r.ficha.dentes.join() === '36', undefined, macros)
caso('macro com acento falado sem acento', 'macro carie profunda', r =>
  r.ficha.alteracoes_observadas.includes('carie_proxima_polpa') && r.ficha.achados_detalhe === 'Cárie extensa', undefined, macros)
caso('macro parecida vira duvida', 'macro periapical normau', r =>
  r.ficha.descricao_didatica === '' && r.naoReconhecidos.length === 1 && r.naoReconhecidos[0].sugestoes[0].rotulo === 'Macro: Periapical normal', undefined, macros)
caso('palavra curta solta nao vira duvida de semelhanca', 'cisto', r => r.ficha.alteracoes_observadas.includes('cisto'))
{
  const r = aplicarMacro({ ...vazia, descricao_didatica: 'Texto já escrito' }, macros.macros[0])
  const ok = r.ficha.descricao_didatica === 'Texto já escrito; Radiografia periapical sem alterações.' && r.alteracoes.length === 3
  if (!ok) falhas++
  console.log(ok ? 'OK  ' : 'FALHA', 'aplicarMacro acrescenta ao texto existente')
}
caso('nada a registrar e comando mesmo com secao de texto ativa', 'nada a registrar', r =>
  r.comandos.join() === 'nada_a_registrar' && r.ficha.observacoes_internas === '', 'observacoes')
// ---- secao unica Achados: achado + onde
caso('achado com dente, regiao e marcacao', 'lesão periapical no dente 36, região periapical, marcação um', r => {
  const a = r.ficha.achados ?? []
  return a.length === 1 && a[0].tipo === 'lesao_periapical' && a[0].dentes.join() === '36' && a[0].regiao === 'regiao_periapical' &&
    a[0].marcacoes.join() === 'a' && r.ficha.dentes.join() === '36' && r.ficha.alteracoes_observadas.join() === 'lesao_periapical'
})
caso('dois achados em sequencia com dentes', 'cárie em dentina no 37 e cálculo nos dentes 31 e 41', r => {
  const a = r.ficha.achados ?? []
  return a.length === 2 && a[0].dentes.join() === '37' && a[1].tipo === 'calculo_dentario' && a[1].dentes.join() === '31,41'
})
caso('mesmo tipo sem dente e completado depois', 'perda óssea horizontal. perda óssea horizontal no dente 46', r => {
  const a = r.ficha.achados ?? []
  return a.length === 1 && a[0].dentes.join() === '46'
})
caso('sem alteracoes marca imagem normal', 'Imagem sem alterações.', r => r.ficha.sem_alteracoes === true && r.alteracoes.length === 1)
caso('dente depois de achado nao vira descricao', 'alteração cisto na mandíbula', r => (r.ficha.achados ?? [])[0]?.regiao === 'mandibula')
// ---- atalhos e secoes novas
caso('atalho tipo pan', 'pan', r => r.ficha.tipo_radiografia === 'panoramica', 'dados')
caso('atalho tipo pe', 'pe', r => r.ficha.tipo_radiografia === 'periapical', 'dados')
caso('atalho tipo o', 'o', r => r.ficha.tipo_radiografia === 'oclusal', 'dados')
caso('atalho tipo in depois de tipo', 'tipo in', r => r.ficha.tipo_radiografia === 'interproximal')
caso('tomografia', 'tomografia', r => r.ficha.tipo_radiografia === 'tomografia')
caso('sexo m', 'sexo m', r => r.ficha.genero === 'masculino')
caso('f sozinho com dados ativa', 'F.', r => r.ficha.genero === 'feminino', 'dados')
// RDX-262: so a frase "anonimização confirmada" marca; uma conversa perto do microfone aberto nao pode confirmar
const naoMarcou = (r: ReturnType<typeof interpretar>) => !r.ficha.anonimizacao_validada && !r.alteracoes.some((a) => a.campo === 'anonimizacao')
for (const fala of ['ok', 'Okay.', 'sim', 'certo', 'pode ser', 'confirmado', 'Ok, anonimizada.', 'anonimizada', 'anonimização', 'anonimização validada', 'anonimização não confirmada', 'não confirmada', 'consulta confirmada', 'ok, está confirmada'])
  for (const onde of [{ etapa: 'anonimizacao' }, { secaoAtiva: 'dados' }, {}] as const)
    caso(`nao anonimiza (${JSON.stringify(onde)}): ${fala}`, fala, naoMarcou, undefined, onde)
// revisao do PR 891: negacao, adiamento, pergunta e palavra parecida
for (const fala of ['anonimização será confirmada', 'anonimização a ser confirmada', 'anonimização nem confirmada', 'anonimização mal confirmada', 'anonimização foi confirmada?', 'desanonimização confirmada',
  'minimização confirmada', 'a minimização confirmada', 'unanimização confirmada', 'organização confirmada', 'autorização confirmada', 'anestesia confirmada', 'anonização confirmada', 'harmonização confirmada',
  'economização confirmada', 'a sonorização confirmada', 'anonimização confirmada não', 'anonimização confirmada, não', 'anonimização confirmada ainda não', 'Anonimização confirmada? Não.', 'Anonimização confirmada. Não.',
  'anonimização confirmada?', 'anonimização confirmada, certo?', 'não, anonimização confirmada não', 'não, anonimização confirmada', 'sem anonimização confirmada', 'falta a anonimização confirmada', 'falta anonimização confirmada',
  'ainda não está com a anonimização confirmada', 'você já deixou a anonimização confirmada?', 'anonimização confirmada pelo setor', 'anonimização confirmada, mas falta o nome',
  'anonimização confirmada... Não.', 'anonimização confirmada, acho que não', 'anonimização confirmada, só que não', 'anonimização confirmada, ou não', 'não está, anonimização confirmada', 'ainda não vi, anonimização confirmada'])
  for (const onde of [{ etapa: 'anonimizacao' }, { etapa: 'tipo' }, { etapa: 'dentes' }, { etapa: 'descricao' }, { secaoAtiva: 'dados' }, {}] as const)
    caso(`nao anonimiza (${JSON.stringify(onde)}): ${fala}`, fala, naoMarcou, undefined, onde)
for (const fala of ['sem erro técnico. anonimização confirmada', 'pan. anonimização confirmada. 35 anos', 'sim, anonimização confirmada, pan', 'ok anonimização confirmada', 'anonimização confirmada. Sem erro técnico.', 'anonimização confirmada, sem alterações', 'anonimização confirmada...'])
  caso(`anonimiza no meio de outras: ${fala}`, fala, r => r.ficha.anonimizacao_validada === true, undefined, { etapa: 'anonimizacao' })
for (const etapa of ['tipo', 'idade', 'genero', 'dentes', 'qualidade'] as const)
  caso(`anonimiza com ${etapa} aceso: ok, frase`, 'ok, anonimização confirmada', r => r.ficha.anonimizacao_validada === true, undefined, { etapa })
caso('nao marca, mas preenche o resto da fala', 'ok, anonimizada, panorâmica', r => naoMarcou(r) && r.ficha.tipo_radiografia === 'panoramica', undefined, { etapa: 'anonimizacao' })
for (const fala of ['Ok. Anonimizada panorâmica', 'ok, anonimizada e panorâmica', 'Ok. Panorâmica.'])
  caso(`preenche o resto: ${fala}`, fala, r => naoMarcou(r) && r.ficha.tipo_radiografia === 'panoramica', undefined, { etapa: 'anonimizacao' })
caso('descricao com a frase dentro continua texto', 'anonimização confirmada pelo setor', r => r.ficha.descricao_didatica === 'Anonimização confirmada pelo setor', undefined, { etapa: 'descricao' })
for (const fala of ['ok', 'sim', 'confirmado', 'anonimizada', 'Anonimização validada.', 'anonimização ok', 'anonimização não confirmada', 'anonimização confirmada?',
  'Anonização confirmada.', 'Ok. Anonização confirmada.', 'Anonimitação confirmada.', 'Anonilização confirmada.', 'Anonymização confirmada.'])
  caso(`diz a frase certa: ${fala}`, fala, r => r.dica === 'anonimizacao' && r.naoReconhecidos.length === 0, undefined, { etapa: 'anonimizacao' })
for (const fala of ['anonimização confirmada', 'Anonimização confirmada.', 'anonimizacao confirmada', 'Anonimização, confirmada.', 'Ok, anonimização confirmada.', 'anonimização confirmado', 'anonimizada confirmada', 'Anônima ação confirmada'])
  caso(`anonimiza: ${fala}`, fala, r => r.ficha.anonimizacao_validada === true && r.dica === undefined && itemResolvidoPelaFala('anonimizacao', r), undefined, { etapa: 'anonimizacao' })
caso('anonimizacao confirmada na frase', 'anonimização confirmada, tipo pe, sexo f, idade 35', r =>
  r.ficha.anonimizacao_validada === true && r.ficha.tipo_radiografia === 'periapical' && r.ficha.genero === 'feminino' && r.ficha.idade_min === '35' && r.ficha.idade_max === '35')
caso('um lesao periapical liga a marcacao 1', 'um lesão periapical no dente 36', r => {
  const a = r.ficha.achados ?? []
  return a.length === 1 && a[0].marcacoes.join() === 'a' && a[0].dentes.join() === '36'
}, 'achados')
caso('dois cárie em dentina liga marcacao 2', 'um lesão periapical. dois cárie em dentina no 37', r => {
  const a = r.ficha.achados ?? []
  return a.length === 2 && a[1].marcacoes.join() === 'b' && a[1].tipo === 'carie_dentina' && a[1].dentes.join() === '37'
}, 'achados')
caso('achado solto vai para a proxima marcacao livre', 'cisto. lesão radiopaca', r => {
  const a = r.ficha.achados ?? []
  return a[0].marcacoes.join() === 'a' && a[1].marcacoes.join() === 'b'
})
caso('erros tecnicos com guia (panoramica)', 'erro técnico rotação da cabeça e subexposição', r => (r.ficha.erros_tecnicos ?? []).join() === 'rotacao_cabeca,subexposicao')
caso('corte de cone nao vale para panoramica', 'erro técnico corte de cone', r => (r.ficha.erros_tecnicos ?? []).length === 0)
caso('erro solto com secao ativa', 'imagem fantasma', r => (r.ficha.erros_tecnicos ?? []).join() === 'imagem_fantasma', 'erro_tecnico')
caso('sem erro tecnico vira nada a registrar', 'sem erro técnico', r => r.comandos.join() === 'nada_a_registrar', 'erro_tecnico')
caso('ok no comeco da frase com dados ativa: preenche o resto', 'ok, pan, sexo f, idade 42', r => naoMarcou(r) && r.ficha.tipo_radiografia === 'panoramica' && r.ficha.genero === 'feminino', 'dados')
caso('numero no comeco de cada frase vira marcacao', 'um lesão periapical no dente 36. dois cárie em dentina', r =>
  r.naoReconhecidos.length === 0 && (r.ficha.achados ?? []).length === 2 && (r.ficha.achados ?? [])[1].marcacoes.join() === 'b', 'achados')
// holofote item por item (etapa): a fala sem palavra-guia vai para o item
caso('etapa tipo: panorâmica', 'panorâmica', r => r.ficha.tipo_radiografia === 'panoramica', undefined, { etapa: 'tipo' })
caso('etapa tipo: in', 'in', r => r.ficha.tipo_radiografia === 'interproximal', undefined, { etapa: 'tipo' })
caso('etapa idade: so o numero', '35', r => r.ficha.idade_min === '35' && r.ficha.idade_max === '35', undefined, { etapa: 'idade' })
caso('etapa idade: 35 anos', '35 anos', r => r.ficha.idade_min === '35', undefined, { etapa: 'idade' })
caso('etapa genero: feminino', 'feminino', r => r.ficha.genero === 'feminino', undefined, { etapa: 'genero' })
caso('etapa genero: m', 'm', r => r.ficha.genero === 'masculino', undefined, { etapa: 'genero' })
caso('etapa dentes: so os numeros', '36 e 37', r => r.ficha.dentes.join() === '36,37', undefined, { etapa: 'dentes' })
caso('etapa qualidade: boa', 'boa', r => r.ficha.qualidade_tecnica === 'boa', undefined, { etapa: 'qualidade' })
caso('etapa qualidade: ok nao anonimiza', 'ok', r => r.ficha.anonimizacao_validada !== true, undefined, { etapa: 'qualidade' })
caso('etapa idade: palavra-guia de outro campo continua valendo', 'sexo f', r => r.ficha.genero === 'feminino' && r.ficha.idade_min === '', undefined, { etapa: 'idade' })
caso('etapa descricao: texto livre', 'imagem para estudo', r => r.ficha.descricao_didatica === 'Imagem para estudo', undefined, { etapa: 'descricao' })
// escuta continua: navegacao falada e avanco automatico do holofote
caso('proximo vira comando', 'Próximo.', r => r.comandos.join() === 'proxima_secao' && r.alteracoes.length === 0, undefined, { etapa: 'dentes' })
caso('pronto vira comando', 'pronto', r => r.comandos.join() === 'proxima_secao', undefined, { etapa: 'descricao' })
caso('voltar vira comando', 'voltar', r => r.comandos.join() === 'secao_anterior', undefined, { etapa: 'idade' })
caso('proximo ao dente na descricao e texto', 'lesão próximo ao dente 36', r => r.comandos.length === 0 && r.ficha.descricao_didatica.length > 0, undefined, { etapa: 'descricao' })
caso('nao avanca: ok na anonimizacao', 'OK.', r => !itemResolvidoPelaFala('anonimizacao', r), undefined, { etapa: 'anonimizacao' })
caso('avanca: idade preenchida', '42', r => itemResolvidoPelaFala('idade', r), undefined, { etapa: 'idade' })
caso('nao avanca: fala de outro item', 'sexo f', r => !itemResolvidoPelaFala('idade', r), undefined, { etapa: 'idade' })
caso('nao avanca: achados com marcacao sem achado', 'um lesão periapical', r => !itemResolvidoPelaFala('achados', r), undefined, { etapa: 'achados' })
caso('avanca: todas as marcacoes com achado', 'um lesão periapical. dois cárie em dentina', r => itemResolvidoPelaFala('achados', r), undefined, { etapa: 'achados' })
caso('avanca: erro tecnico registrado', 'imagem fantasma', r => itemResolvidoPelaFala('erro_tecnico', r), undefined, { etapa: 'erro_tecnico' })
caso('avanca: sem erro tecnico', 'sem erro técnico', r => itemResolvidoPelaFala('erro_tecnico', r), undefined, { etapa: 'erro_tecnico' })
caso('nao avanca: descricao (texto livre)', 'imagem para estudo', r => !itemResolvidoPelaFala('descricao', r), undefined, { etapa: 'descricao' })
caso('erro tecnico: nao', 'Não.', r => r.comandos.join() === 'nada_a_registrar' && itemResolvidoPelaFala('erro_tecnico', r), undefined, { etapa: 'erro_tecnico' })
caso('descricao: sem descricao', 'Sem descrição.', r => r.comandos.join() === 'nada_a_registrar' && r.ficha.descricao_didatica === '', undefined, { etapa: 'descricao' })
caso('descricao: nao', 'não', r => r.comandos.join() === 'nada_a_registrar', undefined, { etapa: 'descricao' })
caso('observacoes: sem observacoes', 'sem observações', r => r.comandos.join() === 'nada_a_registrar', undefined, { etapa: 'observacoes' })
caso('observacoes: nao', 'Não.', r => r.comandos.join() === 'nada_a_registrar', undefined, { etapa: 'observacoes' })
caso('nao no meio da descricao e texto', 'não há lesão visível', r => r.comandos.length === 0 && r.ficha.descricao_didatica.length > 0, undefined, { etapa: 'descricao' })
// responder a duvida pela voz (sem clicar)
{
  const rot = ['Achado: Cárie em esmalte', 'Achado: Cárie em dentina', 'Achado: Cárie próxima à polpa', 'Achado: Cárie secundária (sob restauração)']
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  chk('duvida: "dentina" escolhe a 2a', escolherSugestaoPorVoz('Dentina.', rot) === 1)
  chk('duvida: "dois" escolhe a 2a', escolherSugestaoPorVoz('Dois.', rot) === 1)
  chk('duvida: "3" escolhe a 3a', escolherSugestaoPorVoz('3', rot) === 2)
  chk('duvida: "próxima à polpa"', escolherSugestaoPorVoz('Próxima à polpa.', rot) === 2)
  chk('duvida: "secundária"', escolherSugestaoPorVoz('secundária', rot) === 3)
  chk('duvida: "cárie" nao escolhe (ambigua)', escolherSugestaoPorVoz('cárie', rot) === null)
  chk('duvida: fala sem relacao nao escolhe', escolherSugestaoPorVoz('periapical', rot) === null)
  chk('duvida: numero maior que as opcoes', escolherSugestaoPorVoz('cinco', rot) === null)
  const r = interpretar('Cárie.', vazia, vocab, { etapa: 'achados' })
  const sug = r.naoReconhecidos[0]?.sugestoes.find((s) => s.rotulo.includes('dentina'))
  const f = sug ? sug.aplicar(vazia) : vazia
  chk('sugestao escolhida liga a 1a marcacao livre', !!f.achados?.length && f.achados[0].marcacoes.join() === 'a')
}
// falas curtas como o reconhecimento costuma escrever
{
  const base = { ...vazia, anonimizacao_validada: false } as typeof vazia
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  const e = (texto: string, etapa: string) => interpretar(texto, base, vocab, { etapa: etapa as never })
  chk('tipo: "Pão."', e('Pão.', 'tipo').ficha.tipo_radiografia === 'panoramica')
  chk('genero: "Feminina."', e('Feminina.', 'genero').ficha.genero === 'feminino')
  chk('qualidade: "Bom."', e('Bom.', 'qualidade').ficha.qualidade_tecnica === 'boa')
  chk('qualidade: "Ótimo."', e('Ótimo.', 'qualidade').ficha.qualidade_tecnica === 'otima')
  chk('dentes: "3637."', e('3637.', 'dentes').ficha.dentes.join() === '36,37')
  chk('dentes: "36-37."', e('36-37.', 'dentes').ficha.dentes.join() === '36,37')
  chk('dentes: "36, 37 e 38."', e('36, 37 e 38.', 'dentes').ficha.dentes.join() === '36,37,38')
}
// RDX-260, teste do Luciano na v218: o que o reconhecimento escreveu para "radiografia periapical do dente 36"
{
  const base = { ...vazia, dentes: [], tipo_radiografia: '' } as typeof vazia
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  for (const errada of ['Adiografia', 'Hagiografia.', 'Hadiografia'])
    chk(`"${errada}" nao vira duvida nem tomografia`, interpretar(errada, base, vocab, { etapa: 'tipo' }).naoReconhecidos.length === 0)
  chk('"Tomografia" continua valendo', interpretar('Tomografia', base, vocab, { etapa: 'tipo' }).ficha.tipo_radiografia === 'tomografia')
  chk('"Teografia" ainda pergunta se e tomografia', interpretar('Teografia', base, vocab, { etapa: 'tipo' }).naoReconhecidos[0]?.sugestoes[0]?.rotulo.includes('Tomografia') === true)
  const r = interpretar('Periapical. Dentino 36', base, vocab, { etapa: 'tipo' })
  chk('"Dentino 36" pergunta, com o botao Dente 36', r.naoReconhecidos[0]?.sugestoes[0]?.rotulo === 'Dente 36')
  chk('e nao preenche sozinho', r.ficha.dentes.length === 0 && r.ficha.tipo_radiografia === 'periapical')
  chk('o botao preenche', r.naoReconhecidos[0]?.sugestoes[0]?.aplicar(base).dentes?.join() === '36')
  chk('"gente 36 e 37"', interpretar('gente 36 e 37', base, vocab, {}).naoReconhecidos[0]?.sugestoes[0]?.rotulo === 'Dentes 36, 37')
  chk('numero que nao e dente nao ganha botao', !interpretar('dentino 99', base, vocab, {}).naoReconhecidos[0]?.sugestoes.some((x) => x.rotulo.startsWith('Dente')))
  const botao = (fala: string) => interpretar(fala, { ...base, dentes: [36] }, vocab, {}).naoReconhecidos.some((n) => n.sugestoes.some((x) => x.rotulo.startsWith('Dente')))
  for (const fala of ['apagar dentino 36', 'apaga o dentino 36', 'corrigir dentino 36 para 46', 'gente 36 anos'])
    chk(`"${fala}" nao oferece acrescentar o dente`, !botao(fala))
  chk('"paciente 36" nao ganha botao', !interpretar('paciente 36', base, vocab, {}).naoReconhecidos[0]?.sugestoes.some((x) => x.rotulo.startsWith('Dente')))
}
// RDX-268, teste da v219 com a voz do Luciano: as 5 transcricoes reais de "radiografia periapical do dente trinta e
// seis", com o Tipo em destaque e o termo "Periapical" no vocabulario, como na instalacao
{
  const base = { ...vazia, dentes: [], tipo_radiografia: '' } as typeof vazia
  const comTermo = [...vocab, { id: 9, termo: 'Periapical', sinonimos: [] }, { id: 10, termo: 'Feminino', sinonimos: [] }]
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  const ler = (fala: string, etapa: OpcoesInterpretar['etapa'] = 'tipo') => interpretar(fala, base, comTermo, { etapa })
  const rotulos = (r: ReturnType<typeof ler>) => r.naoReconhecidos.flatMap((n) => n.sugestoes.map((s) => s.rotulo)).join('|')
  for (const fala of ['Radiografia. Periapical do dente 36', 'A diografia. Periapical do dente 30 e 6', 'A diografia. Periapical. Dente. 30. E6', 'Radiografia. Periapical. Dente. Trinta e seis']) {
    const r = ler(fala)
    chk(`"${fala}": tipo, e nenhum achado`, r.ficha.tipo_radiografia === 'periapical' && !r.ficha.termos.length && !r.ficha.achados_detalhe && !r.alteracoes.some((a) => a.campo === 'alteracoes_observadas'))
    if (fala.includes('30. E6')) chk('com ponto no meio: so pergunta, com o botao Dente 36', !r.ficha.dentes.length && r.naoReconhecidos.length === 1 && rotulos(r) === 'Dente 36')
    else chk('dente 36', r.ficha.dentes.join() === '36' && !r.naoReconhecidos.length)
  }
  chk('com Achados em destaque, "Periapical" e o termo', ler('Periapical', 'achados').ficha.termos.join() === '9')
  chk('"feminino" e o sexo, mesmo havendo o termo', ler('feminino', 'genero').ficha.genero === 'feminino' && !ler('feminino', 'genero').ficha.termos.length)
  chk('"lesão periapical" continua achado, sem trocar o tipo', ler('lesão periapical', 'achados').alteracoes.some((a) => a.campo === 'alteracoes_observadas') && ler('lesão periapical').ficha.tipo_radiografia === '')
  chk('"dentes 20 e 1, 36 e 40 e5"', ler('dentes 20 e 1, 36 e 40 e5').ficha.dentes.join() === '21,36,45')
  chk('"30 e 6" com Dentes em destaque', ler('30 e 6', 'dentes').ficha.dentes.join() === '36')
  chk('"dente 30" sozinho: duvida, sem inventar achado', ler('dente 30').naoReconhecidos.length === 1 && rotulos(ler('dente 30')) === '')
  // so o numero saiu errado: o que vem depois do "e" ja e outra coisa
  for (const fala of ['dente 30 e uma cárie em dentina', 'cárie em dentina no dente 30 e uma restauração', 'dentes 30 e 3 6', 'dente 40 e 2 marcações'])
    chk(`"${fala}" nao inventa dente`, !ler(fala).ficha.dentes.length && !rotulos(ler(fala)).includes('Dente 3') && !(ler(fala).ficha.achados ?? []).some((a) => a.dentes.length))
  chk('"dente 36, 40 e 2 marcações" fica so com o 36', ler('dente 36, 40 e 2 marcações').ficha.dentes.join() === '36')
  chk('"dente 30 e 6 periapical": pergunta', !ler('dente 30 e 6 periapical').ficha.dentes.length && rotulos(ler('dente 30 e 6 periapical')).includes('Dente 36'))
  for (const fala of ['corrigir dente 30. E6 para 46', 'tira o dente 30. E6', 'remover dente 30. E6'])
    chk(`"${fala}" nao oferece acrescentar o 36`, !rotulos(ler(fala)).includes('Dente 36'))
  for (const fala of ['remover dente 30 e 6', 'tirar o dente 30 e 6'])
    chk(`"${fala}" nao acrescenta o 36`, !ler(fala).ficha.dentes.length)
  chk('"apagar" e "corrigir" entendem "30 e 6"', interpretar('apagar dente 30 e 6', { ...base, dentes: [36] }, comTermo, {}).ficha.dentes.length === 0
    && interpretar('corrigir dente 46 para 30 e 6', { ...base, dentes: [46] }, comTermo, {}).ficha.dentes.join() === '36')
  chk('"dentes 36, 40 e 2 dentes inclusos" fica so com o 36', ler('dentes 36, 40 e 2 dentes inclusos').ficha.dentes.join() === '36')
  for (const fala of ['cisto periapical', 'região periapical', 'abscesso periapical', 'achado cisto periapical', 'marcação um cisto periapical', 'achado cisto no dente 36 periapical',
    'marcação um cisto no dente 36 periapical', 'reabsorsão radicular externa periapical', 'cisto no periapical', 'cisto e periapical', 'lesão no dente 36, periapical'])
    chk(`"${fala}" nao troca o tipo`, ler(fala).ficha.tipo_radiografia === '')
  chk('"idade 35 dente 36 periapical" e "cisto. periapical": o tipo', ler('idade 35 dente 36 periapical').ficha.tipo_radiografia === 'periapical' && ler('cisto. periapical').ficha.tipo_radiografia === 'periapical')
  chk('"masculino, periapical" preenche os dois', ler('masculino periapical').ficha.tipo_radiografia === 'periapical' && ler('masculino periapical').ficha.genero === 'masculino')
  chk('"dente. 30 e 6 anos" nao vira dente', !ler('dente. 30 e 6 anos').ficha.dentes.length && !rotulos(ler('dente. 30 e 6 anos')).includes('Dente 36'))
}
// RDX-271, da revisao da RDX-268: falas que gravavam errado sem avisar
{
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  const com = (fala: string, dentes: number[] = [], etapa?: OpcoesInterpretar['etapa']) => interpretar(fala, { ...vazia, dentes }, vocab, { etapa })
  const idade = (fala: string, etapa?: OpcoesInterpretar['etapa']) => { const f = com(fala, [], etapa).ficha; return `${f.idade_min}-${f.idade_max}` }
  for (const [fala, certo] of [['idade 30 e 6', '36-36'], ['idade 40 e 5 anos', '45-45'], ['idade 60 e 9, sexo f', '69-69'], ['idade 50 e6 anos', '56-56'], ['idade 30 a 36', '30-36'],
    ['idade entre 30 e 40 anos', '30-40'], ['idade 8 anos', '8-8'], ['idade trinta e seis', '36-36'], ['idade de 5 a 8 anos', '5-8']])
    chk(`"${fala}" = ${certo}`, idade(fala) === certo)
  chk('"30 e 6 anos" com Idade em destaque', idade('30 e 6 anos', 'idade') === '36-36')
  const d = com('idade 30. E 6')
  chk('"idade 30. E 6": pergunta', idade('idade 30. E 6') === '-' && d.naoReconhecidos[0]?.sugestoes[0]?.rotulo === 'Idade: 36 anos' && d.naoReconhecidos[0].sugestoes[0].aplicar({ ...vazia }).idade_min === '36')
  for (const fala of ['remover dente 36', 'remova o dente 36', 'tira o dente 36', 'tirar os dentes 36 e 37', 'excluir dente 30 e 6', 'apagar dente 36'])
    for (const etapa of [undefined, 'idade', 'dentes', 'tipo'] as const)
      chk(`"${fala}" tira (${etapa ?? 'sem destaque'})`, com(fala, [11, 36, 37], etapa).ficha.dentes.join() === (fala.includes('37') ? '11' : '11,37'))
  chk('"tira o dente 36, dente 21": tira um e poe o outro', com('tira o dente 36, dente 21', [36]).ficha.dentes.join() === '21')
  for (const [fala, certo] of [['idade 30 e 5 a 40 anos', '35-40'], ['idade 30 a 40 e 5 anos', '30-45'], ['idade 5 a 30', '5-30'], ['idade 30 e 40 anos', '30-40'], ['idade 40 a 30', '30-40'], ['idade de 6 e 30 anos', '6-30']])
    chk(`"${fala}" = ${certo}`, idade(fala) === certo)
  for (const fala of ['idade 30 e 6 dente 36', 'idade 30 e 6 marcação um cárie em dentina', 'idade 30, 6', 'idade 30. 6', 'idade 30 e seis', 'idade 30. E6'])
    chk(`"${fala}": pergunta 36, sem gravar faixa`, idade(fala) === '-' && com(fala).naoReconhecidos.some((n) => n.sugestoes[0]?.rotulo === 'Idade: 36 anos'))
  chk('"idade 30 e 6 dente 46" ainda poe o dente', com('idade 30 e 6 dente 46').ficha.dentes.join() === '46')
  // negacao e narrativa nao sao pedido
  for (const fala of ['não remover dente 36', 'não tirar o dente 36', 'paciente vai tirar o dente 36', 'indicação de remover o dente 36', 'não apagar dente 36', 'não corrigir dente 36 para 46',
    'indicação: remover dente 36', 'conduta: extração, remover dente 36', 'paciente vai fazer cirurgia, tirar o dente 36', 'cisto no dente 11, remover dente 36', 'cisto no dente 11: remover dente 36', 'reabsorsão radicular externa no dente 11, remover dente 36', 'não remover o dente 36 e o dente 46'])
    for (const etapa of [undefined, 'idade', 'dentes'] as const) {
      const r = com(fala, [11, 36], etapa)
      chk(`"${fala}" nao mexe nos dentes (${etapa ?? 'sem destaque'})`, r.ficha.dentes.join() === '11,36' && r.naoReconhecidos.length > 0)
    }
  chk('"remover o dente 36 e o dente 46" tira os dois', com('remover o dente 36 e o dente 46', [11, 36, 46]).ficha.dentes.join() === '11' && com('remover dente 36 e dente 46', [11]).ficha.dentes.join() === '11')
  for (const etapa of [undefined, 'idade', 'dentes'] as const) {
    chk(`pedido com cortesia (${etapa ?? 'sem destaque'})`, ['por favor corrigir dente 36 para 46', 'errei, corrigir dente 36 para 46', 'desculpa corrigir dente 36 para 46'].every((f) => com(f, [36], etapa).ficha.dentes.join() === '46')
      && ['agora apagar dente 36', 'pode tirar o dente 36', 'quero apagar dente 36'].every((f) => !com(f, [36], etapa).ficha.dentes.length))
  }
  for (const fala of ['remover dente 50 e dente 46', 'remover dente 30 e 6 e dente 46'])
    chk(`"${fala}" nao acrescenta o 46`, com(fala, [11]).ficha.dentes.join() === '11' && com(fala, [11]).naoReconhecidos.length > 0)
  const doisTextos = interpretar('apagar descrição e apagar observações, apagar dente 36', { ...vazia, dentes: [36], descricao_didatica: 'Um.', observacoes_internas: 'Dois.' }, vocab, {}).ficha
  chk('pedidos de apagar em sequencia valem todos', !doisTextos.descricao_didatica && !doisTextos.observacoes_internas && !doisTextos.dentes.length)
  chk('"cisto: periapical" e a mesma frase: nao troca o tipo', interpretar('cisto: periapical', { ...vazia, tipo_radiografia: 'panoramica' }, [{ id: 9, termo: 'Periapical', sinonimos: [] }], {}).ficha.tipo_radiografia === 'panoramica')
  chk('frase nova: "indicação de cirurgia. remover dente 36" tira', !com('indicação de cirurgia. remover dente 36', [36]).ficha.dentes.length)
  chk('"dente 46 e 25 anos" guarda o 46', com('dente 46 e 25 anos').ficha.dentes.join() === '46' && com('dentes 46 e 47 e 30 anos').ficha.dentes.join() === '46,47')
  chk('"idade 30 e seis anos": uma duvida so', com('idade 30 e seis anos').naoReconhecidos.length === 1)
  chk('"não apagar descrição" nao apaga', interpretar('não apagar descrição', { ...vazia, descricao_didatica: 'Texto.' }, vocab, {}).ficha.descricao_didatica === 'Texto.')
  chk('"por favor, retirar o dente 36" tira', com('por favor, retirar o dente 36', [36]).ficha.dentes.length === 0 && com('deletar dente 36', [36]).ficha.dentes.length === 0)
  chk('"corrigir idade 35, dente 46" preenche os dois', com('corrigir idade 35, dente 46').ficha.dentes.join() === '46' && idade('corrigir idade 35, dente 46') === '35-35')
  chk('"dente 46, 25 e 30 anos": so o 46', com('dente 46, 25 e 30 anos').ficha.dentes.join() === '46')
  for (const fala of ['remover também o dente 36', 'remover ele, o dente 36', 'corrigir dente 46 para 30. E6']) {
    const r = com(fala, [11])
    chk(`"${fala}" nao acrescenta: pergunta`, r.ficha.dentes.join() === '11' && r.naoReconhecidos.length > 0)
  }
  chk('"prótese removível. dente 36" acrescenta', com('prótese removível. dente 36').ficha.dentes.join() === '36' && com('prótese removível dente 36').ficha.dentes.join() === '36')
  chk('"remover dente 36" na Descricao continua texto', com('Remover dente 36 foi indicado', [36], 'descricao').ficha.descricao_didatica.includes('Remover dente 36') && com('Remover dente 36 foi indicado', [36], 'descricao').ficha.dentes.join() === '36')
  chk('"dente 36, 25 a 30 anos": so o 36', com('dente 36, 25 a 30 anos').ficha.dentes.join() === '36' && com('dente 36, 25 anos').ficha.dentes.join() === '36')
  chk('"dentes 36, 37 e 38, idade 25": lista inteira', com('dentes 36, 37 e 38, idade 25').ficha.dentes.join() === '36,37,38')
}
// RDX-267, das revisoes dos PRs 838, 841 e 843
{
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  const comTermo = [...vocab, { id: 9, termo: 'Periapical', sinonimos: [] }]
  const ler = (fala: string, etapa?: OpcoesInterpretar['etapa']) => interpretar(fala, { ...vazia, tipo_radiografia: '' }, comTermo, { etapa })
  for (const fala of ['exame periapical', 'raio x periapical', 'raio-x: periapical', 'exame: periapical', 'incidência periapical', 'radiografia digital periapical'])
    for (const etapa of [undefined, 'tipo'] as const) {
      const r = ler(fala, etapa)
      chk(`"${fala}" e o tipo (${etapa ?? 'sem destaque'})`, r.ficha.tipo_radiografia === 'periapical' && !r.ficha.termos.length && !r.naoReconhecidos.length)
    }
  for (const fala of ['cisto no exame periapical', 'lesão no raio x periapical', 'achado no exame periapical'])
    chk(`"${fala}" nao troca o tipo`, ler(fala).ficha.tipo_radiografia === '')
  chk('"impressão digital" continua duvida', ler('impressão digital').naoReconhecidos[0]?.texto === 'impressão digital')
  chk('"dente 36 x" continua duvida', ler('dente 36 x').naoReconhecidos.length === 1)
  chk('os dentes falados vao na alteracao, e os tirados nao', ler('dente 36').alteracoes[0].dentes?.join() === '36' && !ler('remover dente 36').alteracoes[0].dentes)
  chk('"dentário 36" pode ser outra coisa: repetir o dente nao a responde', ler('dentário 36').naoReconhecidos[0]?.dentes === undefined)
  const i = ler('idade 30 e 6 periapical')
  chk('"idade 30 e 6 periapical": pergunta a idade e preenche o tipo', i.ficha.tipo_radiografia === 'periapical' && !i.ficha.termos.length && i.naoReconhecidos[0]?.sugestoes[0]?.rotulo === 'Idade: 36 anos')
  for (const [fala, certo] of [['dentes 46, 47 e 30 anos', '46,47'], ['dente 46, 47 e 30 anos', '46,47'], ['dentes 46, 25 e 30 anos', '46'], ['dentes 36, 12 e 14 anos', '36'], ['dente 46, 25 e 30 anos', '46'],
    ['dentes 46, 47, 25 e 30 anos', '46,47'], ['dentes 46, 47, 25 a 30 anos', '46,47']])
    chk(`"${fala}" guarda ${certo}`, ler(fala).ficha.dentes.join() === certo)
  chk('com Dentes em destaque, "46, 25 e 30 anos" guarda so o 46', ler('46, 25 e 30 anos', 'dentes').ficha.dentes.join() === '46')
  for (const [fala, dentes] of [['dentino 36', '36'], ['gente trinta e seis', '36'], ['do dentino 36 e 37', '36,37'], ['dente 30. E6', '36'], ['fratura dentino 36', undefined], ['dentino 36 fraturado', undefined], ['imagem estranha', undefined]] as const)
    chk(`duvida "${fala}": ${dentes ? `so sobre ${dentes}` : 'tem mais que o dente'}`, ler(fala).naoReconhecidos.length === 1 && ler(fala).naoReconhecidos[0].dentes?.join() === dentes)
}
// RDX-279, teste da v220: a frase inteira do tipo era sinonimo de um termo (aprendida com "Lembrar") e virava achado
{
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  for (const sinonimos of [[], ['Radiografia periapical'], ['Radiografia periapical do dente']]) {
    const comTermo = [...vocab, { id: 9, termo: 'Periapical', sinonimos: sinonimos.map((sinonimo) => ({ sinonimo })) }, { id: 10, termo: 'Oclusal', sinonimos: [] }]
    const ler = (fala: string, etapa?: OpcoesInterpretar['etapa']) => interpretar(fala, { ...vazia, tipo_radiografia: 'oclusal' }, comTermo, { etapa })
    const nome = sinonimos[0] ?? 'sem sinonimo'
    for (const etapa of [undefined, 'tipo', 'dentes', 'achados'] as const)
      for (const fala of ['Radiografia periapical do dente. 30 e 6.', 'Rádio grafia periapical do dente 36']) {
        const r = ler(fala, etapa)
        chk(`[${nome}] "${fala}" (${etapa ?? 'sem destaque'}): tipo e dente`, r.ficha.tipo_radiografia === 'periapical' && r.ficha.dentes.join() === '36' && !r.ficha.termos.length && !r.naoReconhecidos.length)
      }
    chk(`[${nome}] com Achados em destaque, "periapical" sozinho e o termo`, ler('periapical', 'achados').ficha.termos.join() === '9' && ler('periapical', 'achados').ficha.tipo_radiografia === 'oclusal')
    chk(`[${nome}] "radiografia com cisto periapical" nao troca o tipo`, ler('radiografia com cisto periapical', 'tipo').ficha.tipo_radiografia === 'oclusal')
  }
  const rotulos = (etapa?: OpcoesInterpretar['etapa']) =>
    interpretar('Ocluso', { ...vazia, tipo_radiografia: '' }, vocab, { etapa }).naoReconhecidos[0]?.sugestoes.map((s) => s.rotulo) ?? []
  chk('com o Tipo em destaque, "Ocluso" sugere primeiro Oclusal', rotulos('tipo')[0] === 'Tipo: Oclusal')
  chk('com Achados em destaque, "Ocluso" sugere primeiro o dente incluso', /incluso/i.test(rotulos('achados')[0]))
}
// RDX-282, fotos do teste da v220
{
  const chk = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? 'OK  ' : 'FALHA', nome) }
  const ler = (fala: string, etapa?: OpcoesInterpretar['etapa']) => interpretar(fala, { ...vazia, tipo_radiografia: '' }, vocab, { etapa })
  for (const [fala, rotulo, valor] of [['Ótima', 'Qualidade: Ótima', 'otima'], ['boa', 'Qualidade: Boa', 'boa'], ['Ruim.', 'Qualidade: Insatisfatória', 'insatisfatoria']] as const)
    for (const etapa of [undefined, 'tipo', 'idade', 'dentes', 'achados'] as const) {
      const r = ler(fala, etapa)
      const sug = r.naoReconhecidos[0]?.sugestoes[0]
      chk(`"${fala}" (${etapa ?? 'sem destaque'}): pergunta se e a qualidade, sem preencher`, r.naoReconhecidos.length === 1 && r.ficha.qualidade_tecnica === vazia.qualidade_tecnica && sug?.rotulo === rotulo && sug.aplicar(r.ficha).qualidade_tecnica === valor)
    }
  chk('com Qualidade em destaque, "Ótima" preenche', ler('Ótima', 'qualidade').ficha.qualidade_tecnica === 'otima')
  for (const [fala, etapa] of [['Obrigado', 'dentes'], ['99', 'dentes'], ['Obrigado', 'idade'], ['Obrigado', 'genero'], ['ruído', 'qualidade'], ['19 e 12', 'dentes']] as const)
    chk(`"${fala}" (${etapa}): a duvida mostra so o que foi falado`, ler(fala, etapa).naoReconhecidos.map((n) => n.texto).join('|') === fala)
  chk('"dentes 99" falado inteiro continua inteiro', ler('dentes 99', 'dentes').naoReconhecidos[0]?.texto === 'dentes 99')
  chk('com Dentes em destaque, numero que nao e dente nao sugere achado', ler('19 e 12', 'dentes').naoReconhecidos[0].sugestoes.length === 0)
}
process.exit(falhas ? 1 : 0)
