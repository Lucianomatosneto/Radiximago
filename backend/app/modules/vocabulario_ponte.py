"""
PONTE ENTRE O VOCABULARIO (VTRI) E O QUE O CURADOR MARCA (29/11/2026 -
pedido do Luciano).

Regra: o curador so marca termos EM PORTUGUES (os achados e regioes da
ficha). Ingles e espanhol entram como SINONIMOS desses termos. Quem
pesquisa "dentin caries" ou "caries de dentina" tem de achar as imagens que
o curador marcou como "Cárie em dentina".

Como: o termo do vocabulario cujo nome (normalizado: sem acento e
maiusculas) e IGUAL ao nome em portugues de um achado ou regiao da ficha e
o mesmo conceito. Ao pesquisar esse termo (por qualquer sinonimo), a busca
inclui as fichas com aquele achado/regiao. Nada muda na ficha nem na
classificacao do curador - a ponte so existe na hora da busca (relatorio de
auditoria, item 10.3: "nao alterar a classificacao original").
"""

from app.modules.prancha import ALTERACOES as NOMES_PT_ACHADOS
from app.modules.vocabulario import normalizar

# Nomes em portugues das regioes anatomicas (os mesmos da tela -
# frontend/messages/pt.json, Curadoria.achadosEstruturados.regioes; um
# teste confere que continuam iguais).
NOMES_PT_REGIOES = {
    "coroa": "Coroa",
    "raiz": "Raiz",
    "regiao_periapical": "Região periapical",
    "periodonto": "Periodonto",
    "osso_alveolar": "Osso alveolar",
    "canal_mandibular": "Canal mandibular",
    "seio_maxilar": "Seio maxilar",
    "atm": "ATM",
    "maxila": "Maxila",
    "mandibula": "Mandíbula",
    "palato": "Palato",
    "outras_estruturas": "Outras estruturas",
}

_ACHADO_POR_NOME = {normalizar(nome): tipo for tipo, nome in NOMES_PT_ACHADOS.items()}
_REGIAO_POR_NOME = {normalizar(nome): regiao for regiao, nome in NOMES_PT_REGIOES.items()}


def achado_do_termo(termo_normalizado: str) -> str | None:
    """Tipo de achado da ficha que tem o mesmo nome do termo (ou None)."""
    return _ACHADO_POR_NOME.get(termo_normalizado)


def regiao_do_termo(termo_normalizado: str) -> str | None:
    """Regiao anatomica da ficha que tem o mesmo nome do termo (ou None)."""
    return _REGIAO_POR_NOME.get(termo_normalizado)
