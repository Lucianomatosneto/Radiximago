"""
FICHA DE CADA ACHADO NO "?" DAS MARCACOES (29/11/2026 - pedido do Luciano).

Quando o curador marca um achado (ex.: "Carie em dentina"), o "?" daquela
marcacao mostra AUTOMATICAMENTE, junto com a anatomia do dente:
- a definicao do achado em portugues;
- os "principais achados radiograficos" (lista);
- uma imagem ilustrativa do achado.

O conteudo fica em app/assets/descritores/conteudo.json (versionado no git:
cada mudanca de texto fica rastreavel - argumento de governanca/curadoria na
dissertacao) e as imagens na mesma pasta, pelo codigo (carie.png,
carie_dentina.png...). Sem banco, sem migracao: e material didatico fixo,
como a anatomia dos dentes (anatomia_dentaria.py).

Regras:
- so aparece o que estiver "aprovado": true (rascunhos ficam no arquivo ate
  a validacao do Luciano/especialista - nada e inventado na tela);
- o especifico tem preferencia (carie_dentina); sem ele, vale o do grupo
  (carie - todas as caries); nunca o de outro achado;
- a imagem e achada pelo codigo, nunca por caminho enviado pelo usuario
  (lista fechada de codigos - OWASP ASVS 5.3/12.3: sem leitura fora da pasta).
"""

import json
from pathlib import Path

from app.modules.busca_termos import GRUPOS_ACHADO
from app.modules.prancha import ALTERACOES as NOMES_PT_ACHADOS
from app.modules.vocabulario import normalizar

PASTA = Path(__file__).resolve().parents[1] / "assets" / "descritores"
ARQUIVO = PASTA / "conteudo.json"
EXTENSOES_IMAGEM = ("png", "jpg", "jpeg", "webp")

# nomes em portugues dos grupos que podem aparecer como rotulo da marcacao
NOMES_PT_GRUPOS = {
    "carie": "Cárie",
    "lesao_periapical": "Lesão periapical",
    "perda_ossea": "Perda óssea",
    "dente_incluso": "Dente incluso",
    "tratamento_endodontico": "Tratamento endodôntico",
    "reabsorcao": "Reabsorção radicular",
}

_ACHADO_POR_NOME = {normalizar(nome): codigo for codigo, nome in NOMES_PT_ACHADOS.items()}
_GRUPO_POR_NOME = {normalizar(nome): codigo for codigo, nome in NOMES_PT_GRUPOS.items()}
CODIGOS_VALIDOS = frozenset(NOMES_PT_ACHADOS) | frozenset(GRUPOS_ACHADO)


def _conteudo() -> dict:
    """Le o arquivo a cada pedido (pequeno): trocar o texto vale na hora."""
    try:
        return json.loads(ARQUIVO.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _grupo_do_achado(codigo: str) -> str | None:
    """Primeiro grupo (na ordem de GRUPOS_ACHADO) que contem o achado, sem
    contar os grupos amplos 'periodontal', 'restaurador' etc. quando ha um
    mais especifico - a ordem do dicionario ja poe os especificos antes."""
    for grupo, (tipos, _legado) in GRUPOS_ACHADO.items():
        if codigo in tipos:
            return grupo
    return None


def codigo_do_texto(texto: str | None) -> str | None:
    """'Cárie em dentina' -> 'carie_dentina'; 'Cárie' -> 'carie' (grupo).
    Aceita tambem o proprio codigo. Desconhecido: None."""
    if not texto:
        return None
    if texto in CODIGOS_VALIDOS:
        return texto
    n = normalizar(texto)
    return _ACHADO_POR_NOME.get(n) or _GRUPO_POR_NOME.get(n)


def _imagem(codigo: str) -> Path | None:
    for ext in EXTENSOES_IMAGEM:
        caminho = PASTA / f"{codigo}.{ext}"
        if caminho.is_file():
            return caminho
    return None


def _aprovada(entrada) -> bool:
    return isinstance(entrada, dict) and entrada.get("aprovado") is True and bool((entrada.get("definicao") or "").strip())


def ficha_do_achado(codigo: str) -> dict | None:
    """Ficha aprovada do achado (ou do seu grupo). None se nao ha nada
    aprovado - a tela entao mostra so a definicao do Vocabulario."""
    if codigo not in CODIGOS_VALIDOS:
        return None
    dados = _conteudo()
    achados = dados.get("achados") or {}
    grupos = dados.get("grupos") or {}
    grupo = codigo if codigo in GRUPOS_ACHADO else _grupo_do_achado(codigo)

    entrada, origem = None, None
    if _aprovada(achados.get(codigo)):
        entrada, origem = achados[codigo], codigo
    elif grupo and _aprovada(grupos.get(grupo)):
        entrada, origem = grupos[grupo], grupo
    if entrada is None or origem is None:
        return None

    # imagem: a do proprio achado; senao a do grupo
    chave_imagem = next((c for c in (codigo, grupo) if c and _imagem(c)), None)
    nome = entrada.get("nome") or NOMES_PT_ACHADOS.get(origem) or NOMES_PT_GRUPOS.get(origem) or origem
    lista = [str(x).strip() for x in (entrada.get("achados_radiograficos") or []) if str(x).strip()]
    return {
        "codigo": codigo,
        "origem": origem,
        "nome": nome,
        "definicao": entrada["definicao"].strip(),
        "achados_radiograficos": lista,
        "fonte": (entrada.get("fonte") or "").strip() or None,
        "imagem": chave_imagem,
    }


def caminho_imagem(codigo: str) -> Path | None:
    """Imagem pelo codigo (lista fechada de codigos da ficha e grupos)."""
    if codigo not in CODIGOS_VALIDOS:
        return None
    return _imagem(codigo)
