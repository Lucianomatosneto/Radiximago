// TEXTOS QUE FALTAM NAS TRADUCOES (30/11/2026). Quando uma tela pede uma
// chave que nao existe em messages/pt.json, o next-intl so escreve um aviso e
// MOSTRA A CHAVE CRUA na tela (ex.: "CadastroInstituicao.termo.rascunho") -
// os testes passavam mesmo assim. Agora montarTela anota cada chave que
// faltou e preparar.ts faz o teste falhar no fim.
export const textosFaltando: string[] = []
