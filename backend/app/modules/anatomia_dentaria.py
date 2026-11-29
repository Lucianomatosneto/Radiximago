"""
ANATOMIA DE CADA DENTE NO "?" DAS MARCACOES (29/11/2026 - pedido do
Luciano; Relatorio de auditoria, pontos 09 e 34).

Ao clicar no "?" de uma marcacao, o usuario ve, AUTOMATICAMENTE:
1) a ANATOMIA do dente que o curador ligou ao achado (ex.: dente 11) - vem
   daqui;
2) a DESCRICAO da alteracao marcada (ex.: carie) - vem do Vocabulario
   (GET /vocabulario/definicao), como ja era.

O curador nao escreve nada a mais: o dente ja e escolhido no achado da
ficha (tabela achados, coluna dentes) e a marcacao ligada ao achado
herda esse(s) dente(s).

De onde vem o texto anatomico: do arquivo app/assets/anatomia_dentes/
conteudo.json (versionado, revisavel, sem migracao de banco). So entra la
material ENVIADO E APROVADO pelo responsavel do projeto - nada e inventado.
Dente sem entrada: a resposta diz "pendente" e a tela mostra "descricao
anatomica em preparacao". A carga dos demais dentes so acontece depois da
aprovacao do piloto do dente 11 (ponto 34).
"""

import json
import re
from pathlib import Path

from app.modules.curations import DENTES_FDI

PASTA = Path(__file__).resolve().parents[1] / "assets" / "anatomia_dentes"
ARQUIVO = PASTA / "conteudo.json"
IMAGEM_VALIDA = re.compile(r"^[0-9]{2}\.(png|jpg|jpeg|webp)$", re.IGNORECASE)


def _conteudo() -> dict:
    """Le o arquivo a cada pedido (e pequeno) - sem cache no servidor
    (OWASP ASVS 14.2.2) e trocar o arquivo vale na hora, sem reiniciar."""
    try:
        dados = json.loads(ARQUIVO.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    dentes = dados.get("dentes")
    return dentes if isinstance(dentes, dict) else {}


def dente_valido(fdi: int) -> bool:
    return fdi in DENTES_FDI


EXTENSOES_IMAGEM = ("png", "jpg", "jpeg", "webp")


def caminho_imagem(fdi: int) -> Path | None:
    """Imagem anatomica do dente: basta SALVAR NA PASTA um arquivo com o
    numero do dente (11.png, 12.jpg, 46.webp...). Nao precisa cadastrar em
    lugar nenhum - o "?" da marcacao do dente 11 acha sozinho o 11.png
    (pedido do Luciano, 29/11/2026). Se o conteudo.json indicar outro nome
    para o dente, vale o nome indicado."""
    if not dente_valido(fdi):
        return None
    entrada = _conteudo().get(str(fdi)) or {}
    nome = entrada.get("imagem")
    candidatos = [nome] if isinstance(nome, str) else []
    candidatos += [f"{fdi}.{ext}" for ext in EXTENSOES_IMAGEM]
    for candidato in candidatos:
        # so nome simples "11.png" - nunca caminho (evita ler fora da pasta)
        if not IMAGEM_VALIDA.match(candidato) or not candidato.startswith(str(fdi)):
            continue
        caminho = PASTA / candidato
        if caminho.is_file():
            return caminho
    return None


def anatomia_do_dente(fdi: int) -> dict:
    entrada = _conteudo().get(str(fdi)) or {}
    descricao = entrada.get("descricao") if isinstance(entrada.get("descricao"), str) else None
    descricao = (descricao or "").strip() or None
    fonte = entrada.get("fonte") if isinstance(entrada.get("fonte"), str) else None
    return {
        "dente": fdi,
        "deciduo": fdi >= 51,
        "descricao": descricao,
        "fonte": ((fonte or "").strip() or None) if descricao else None,
        "tem_imagem": caminho_imagem(fdi) is not None,
        "pendente": descricao is None,
    }
