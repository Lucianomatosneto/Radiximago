import { CATEGORIAS_ALTERACOES } from './alteracoesObservadas'

// Nome EM PORTUGUES de cada achado e regiao da ficha (29/11/2026, VTRI):
// e por ele que um termo do vocabulario com o mesmo nome ("Cárie em
// dentina") se liga ao achado que o curador marca - independente do idioma
// da tela. Regioes: os mesmos nomes de messages/pt.json
// (Curadoria.achadosEstruturados.regioes); o teste
// backend/tests/test_busca_sinonimos_vtri.py confere que continuam iguais.
export const NOMES_PT_REGIOES: Record<string, string> = {
  coroa: 'Coroa',
  raiz: 'Raiz',
  regiao_periapical: 'Região periapical',
  periodonto: 'Periodonto',
  osso_alveolar: 'Osso alveolar',
  canal_mandibular: 'Canal mandibular',
  seio_maxilar: 'Seio maxilar',
  atm: 'ATM',
  maxila: 'Maxila',
  mandibula: 'Mandíbula',
  palato: 'Palato',
  outras_estruturas: 'Outras estruturas',
}

/** token da busca ("achado:carie_dentina", "regiao:coroa") -> nome em portugues */
export const NOMES_PT_ACHADOS_REGIOES: Record<string, string> = {
  ...Object.fromEntries(CATEGORIAS_ALTERACOES.flatMap((c) => c.itens.map((i) => [`achado:${i.valor}`, i.label]))),
  ...Object.fromEntries(Object.entries(NOMES_PT_REGIOES).map(([valor, nome]) => [`regiao:${valor}`, nome])),
}
