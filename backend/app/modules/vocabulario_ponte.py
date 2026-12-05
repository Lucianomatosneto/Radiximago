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

LIGACOES POR TIPO DE RELACAO (29/11/2026, recomendacao aceita pelo Luciano):
termos do VTRI que NAO tem o mesmo nome de um achado da ficha (ex.:
"Granuloma Periapical") ficam ligados ao que o curador marca pela tabela
app/assets/vocabulario/ligacoes_vtri.json (proposta a revisar por
especialista), com o tipo de relacao:
- sinonimo        -> mesmo conceito;
- mais_amplo      -> o termo cobre varias opcoes da ficha (ex.: Carie Dentaria
                     -> todas as caries);
- mais_especifico -> diagnostico que a radiografia sozinha nao confirma (ex.:
                     Granuloma Periapical -> Lesao periapical): a busca mostra
                     o achado da ficha COM UM AVISO na tela;
- anatomia        -> estrutura -> regiao (ex.: Apice Dentario -> Regiao
                     periapical);
- sem_ligacao     -> nao vira filtro.
Sinonimo e "termo mais especifico" sao relacoes diferentes de proposito: e o
que permite medir a busca com rigor (precisao/revocacao) na dissertacao.
"""

import json
from pathlib import Path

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


ARQUIVO_LIGACOES = Path(__file__).resolve().parents[1] / "assets" / "vocabulario" / "ligacoes_vtri.json"
RELACOES = ("sinonimo", "mais_amplo", "mais_especifico", "anatomia", "sem_ligacao")
CAMPOS_ALVO = ("achados", "regioes", "grupos", "situacoes", "estruturas")


def _ligacoes() -> dict[str, dict]:
    """Le a tabela a cada pedido (e pequena) - sem cache no servidor (ASVS
    14.2.2); trocar o arquivo vale na hora."""
    try:
        dados = json.loads(ARQUIVO_LIGACOES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    tabela = {}
    for item in dados.get("ligacoes") or []:
        if not isinstance(item, dict) or item.get("relacao") not in RELACOES:
            continue
        nome = normalizar(item.get("termo"))
        if nome:
            tabela[nome] = item
    return tabela


def ligacao_do_termo(termo_normalizado: str) -> dict | None:
    """O que o termo do vocabulario encontra na ficha:
    {"relacao", "achados", "regioes", "grupos", "situacoes", "estruturas"}.
    Mesmo nome de achado/regiao da ficha: relacao "mesmo_nome". Sem ligacao: None."""
    alvo: dict[str, list[str]] = {campo: [] for campo in CAMPOS_ALVO}
    achado = achado_do_termo(termo_normalizado)
    regiao = regiao_do_termo(termo_normalizado)
    if achado or regiao:
        if achado:
            alvo["achados"].append(achado)
        if regiao:
            alvo["regioes"].append(regiao)
        return {"relacao": "mesmo_nome", **alvo}
    item = _ligacoes().get(termo_normalizado)
    if not item or item["relacao"] == "sem_ligacao":
        return None
    for campo in CAMPOS_ALVO:
        alvo[campo] = [v for v in item.get(campo) or [] if isinstance(v, str)]
    return {"relacao": item["relacao"], **alvo}
