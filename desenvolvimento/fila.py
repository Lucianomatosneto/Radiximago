#!/usr/bin/env python3
"""
Fila persistente de desenvolvimento do Radix Imago.

As tarefas ficam no ramo `coordenacao/fila` do GitHub, um arquivo JSON por
tarefa. Assim elas sobrevivem ao fim de qualquer conversa e o historico de cada
mudanca e o proprio historico do Git. Nada disso entra no sistema.

Duas sessoes nao pegam a mesma tarefa: quem grava primeiro ganha, porque o
GitHub recusa o segundo envio; o segundo le de novo e reavalia.

O repositorio e PUBLICO: nunca escrever aqui senha, endereco interno ou o
detalhe de uma falha de seguranca aberta. O detalhe vai num documento do
Projeto, e a tarefa so aponta para ele.

Uso: python desenvolvimento/fila.py --help   (guia: desenvolvimento/README.md)
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Optional

RAMO = "coordenacao/fila"
REPOSITORIO = "Lucianomatosneto/Radiximago"
RAMO_PRINCIPAL = "redesign-ui"

PRIORIDADES = ("P0", "P1", "P2", "P3", "P4")
TRANSICOES = {
    "backlog": {"planejada", "aguardando_autorizacao", "bloqueada"},
    "planejada": {"backlog", "aguardando_autorizacao", "bloqueada"},  # em_desenvolvimento: so por `pegar`
    "em_desenvolvimento": {"em_testes", "planejada", "aguardando_autorizacao", "bloqueada"},
    "em_testes": {"em_desenvolvimento", "em_revisao", "bloqueada"},
    "em_revisao": {"em_desenvolvimento", "aguardando_autorizacao", "concluida", "bloqueada"},
    "aguardando_autorizacao": {"planejada", "em_revisao", "concluida", "bloqueada"},
    "bloqueada": {"backlog", "planejada", "aguardando_autorizacao"},
    "concluida": set(),
}
COM_TRABALHO = {"em_desenvolvimento", "em_testes", "em_revisao", "concluida"}  # nivel 3 so entra aqui autorizado
HORAS_RESERVA = 6  # sessao que sumiu: depois disso outra pode retomar
MAXIMO_TENTATIVAS = 3  # evita ciclo sem fim na mesma tarefa

# As 7 verificacoes do GitHub que precisam estar verdes (Diretriz, regra 4)
VERIFICACOES = (
    "Frontend (TypeScript bloqueia; ESLint informa)",
    "Python (Ruff + Mypy) - informativo",
    "seguranca",
    "Testes do projeto, Vitest e build de produção",
    "pytest (suíte do projeto) + auditoria da API",
    "Bancada do visualizador (OHIF de verdade)",
    "playwright",
)
CRITERIOS_REVISAO = ("requisitos", "arquitetura", "seguranca", "desempenho", "qualidade", "testes", "regressoes")


class Recusado(Exception):
    """A regra da fila nao permite a operacao."""


def agora() -> datetime:
    return datetime.now(timezone.utc)


def _git(pasta: Path, *args: str, confere: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(pasta), *args], check=confere, capture_output=True, text=True)


# --- Regras (funcoes puras, sem Git) ---------------------------------------


def nova_tarefa(existentes: dict, titulo: str, prioridade: str, categoria: str, criterios: list[str],
                nivel: int = 1, depende: Optional[list[str]] = None, descricao: str = "") -> dict:
    if prioridade not in PRIORIDADES:
        raise Recusado(f"prioridade invalida: {prioridade}")
    if nivel not in (1, 2, 3):
        raise Recusado("nivel de risco deve ser 1, 2 ou 3")
    if not criterios:
        raise Recusado("toda tarefa precisa de pelo menos um criterio de conclusao")
    faltam = [d for d in depende or [] if d not in existentes]
    if faltam:
        raise Recusado(f"dependencia inexistente: {', '.join(faltam)}")
    numero = max((int(i.split("-")[1]) for i in existentes), default=0) + 1
    return {
        "id": f"RDX-{numero:03d}", "titulo": titulo, "descricao": descricao, "prioridade": prioridade,
        "categoria": categoria, "nivel": nivel, "estado": "backlog", "depende_de": depende or [],
        "criterios": criterios, "responsavel": None, "reservada_em": None, "tentativas": 0,
        "autorizacao": None, "pr": None, "evidencias": [], "proxima_acao": "", "historico": [],
    }


def anotar(tarefa: dict, quem: str, texto: str) -> None:
    tarefa["historico"].append({"quando": agora().isoformat(timespec="seconds"), "quem": quem, "o_que": texto})


def reserva_vencida(tarefa: dict) -> bool:
    if not tarefa["reservada_em"]:
        return True
    return agora() - datetime.fromisoformat(tarefa["reservada_em"]) > timedelta(hours=HORAS_RESERVA)


def outra_em_desenvolvimento(tarefa: dict, todas: dict) -> Optional[str]:
    return next((t["id"] for t in todas.values() if t["id"] != tarefa["id"]
                 and t["estado"] == "em_desenvolvimento" and not reserva_vencida(t)), None)


def motivo_para_nao_pegar(tarefa: dict, todas: dict) -> Optional[str]:
    retomada = tarefa["estado"] == "em_desenvolvimento" and reserva_vencida(tarefa)
    if tarefa["estado"] != "planejada" and not retomada:
        return f"esta em '{tarefa['estado']}'"
    if tarefa["nivel"] == 3 and not tarefa["autorizacao"]:
        return "e de nivel 3 e nao tem autorizacao do Luciano"
    if tarefa["tentativas"] >= MAXIMO_TENTATIVAS:
        return f"ja teve {MAXIMO_TENTATIVAS} tentativas; precisa ser reavaliada"
    pendentes = [d for d in tarefa["depende_de"] if todas[d]["estado"] != "concluida"]
    if pendentes:
        return f"depende de {', '.join(pendentes)}"
    outra = outra_em_desenvolvimento(tarefa, todas)
    if outra:
        return f"{outra} ja esta em desenvolvimento (uma por vez)"
    return None


def proxima(todas: dict) -> Optional[dict]:
    livres = [t for t in todas.values() if motivo_para_nao_pegar(t, todas) is None]
    return min(livres, key=lambda t: (t["prioridade"], t["id"]), default=None)


def pegar(tarefa: dict, todas: dict, quem: str) -> None:
    motivo = motivo_para_nao_pegar(tarefa, todas)
    if motivo:
        raise Recusado(f"{tarefa['id']} {motivo}")
    texto = "retomou (a reserva anterior venceu)" if tarefa["estado"] == "em_desenvolvimento" else "pegou a tarefa"
    tarefa.update(estado="em_desenvolvimento", responsavel=quem, tentativas=tarefa["tentativas"] + 1,
                  reservada_em=agora().isoformat(timespec="seconds"))
    anotar(tarefa, quem, texto)


def mover(tarefa: dict, todas: dict, estado: str, quem: str, nota: str, revisoes: list[dict], evidencia: str = "",
          pr: Optional[int] = None, proxima_acao: str = "", sem_pr: str = "") -> None:
    if estado not in TRANSICOES[tarefa["estado"]]:
        raise Recusado(f"{tarefa['id']}: nao pode ir de '{tarefa['estado']}' para '{estado}'")
    if tarefa["nivel"] == 3 and estado in COM_TRABALHO and not tarefa["autorizacao"]:
        raise Recusado(f"{tarefa['id']}: e de nivel 3 e nao tem autorizacao do Luciano")
    if tarefa["estado"] == "em_desenvolvimento" and not reserva_vencida(tarefa) and quem != tarefa["responsavel"]:
        raise Recusado(f"{tarefa['id']}: esta reservada por '{tarefa['responsavel']}'")
    outra = outra_em_desenvolvimento(tarefa, todas) if estado == "em_desenvolvimento" else None
    if outra:
        raise Recusado(f"{tarefa['id']}: {outra} ja esta em desenvolvimento (uma por vez)")
    if evidencia:
        tarefa["evidencias"].append(evidencia)
    if pr:
        tarefa["pr"] = pr
    if estado == "concluida":
        if not tarefa["evidencias"]:
            raise Recusado(f"{tarefa['id']}: para concluir e preciso registrar a evidencia")
        if tarefa["pr"]:
            if not revisoes or revisoes[-1]["veredito"] != "aprovado":
                raise Recusado(f"{tarefa['id']}: a ultima revisao do PR {tarefa['pr']} nao e uma aprovacao")
        elif not sem_pr:
            raise Recusado(f"{tarefa['id']}: informe --pr ou, se nao houve codigo, --sem-pr com o motivo")
        else:
            nota = f"{nota} (sem PR: {sem_pr})"
    if tarefa["estado"] == "bloqueada" and estado == "planejada":
        tarefa["tentativas"] = 0  # foi reavaliada: a nota diz o que mudou
    tarefa["proxima_acao"] = proxima_acao
    tarefa["estado"] = estado
    if estado == "em_desenvolvimento":
        tarefa["responsavel"] = quem
    if estado != "em_desenvolvimento":
        tarefa["reservada_em"] = None
    else:
        tarefa["reservada_em"] = agora().isoformat(timespec="seconds")
    anotar(tarefa, quem, f"{estado}: {nota}")


def nova_revisao(pr: int, sha: str, autor: str, revisor: str, veredito: str, criterios: dict, achados: list[str]) -> dict:
    # o numero vira o nome do arquivo: "7" e 7 dariam o mesmo arquivo e um apagaria o outro
    if type(pr) is not int or pr < 1:
        raise Recusado("o campo 'pr' deve ser um numero, sem aspas")
    if not isinstance(criterios, dict) or not isinstance(achados, list):
        raise Recusado("'criterios' deve ser um objeto e 'achados' uma lista")
    if autor.strip().lower() == revisor.strip().lower():
        raise Recusado("quem escreveu o codigo nao pode registrar a propria revisao")
    if veredito not in ("aprovado", "reprovado"):
        raise Recusado("veredito deve ser 'aprovado' ou 'reprovado'")
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise Recusado("informe o SHA completo (40 caracteres) do codigo revisado")
    faltam = [c for c in CRITERIOS_REVISAO if not str(criterios.get(c, "")).strip()]
    if faltam:
        raise Recusado(f"faltou avaliar: {', '.join(faltam)}")
    return {"pr": pr, "sha": sha, "autor": autor, "revisor": revisor, "veredito": veredito,
            "criterios": criterios, "achados": achados, "quando": agora().isoformat(timespec="seconds")}


def impedimentos(pr: dict, verificacoes: dict[str, Optional[str]], revisoes: list[dict]) -> list[str]:
    """O que ainda impede integrar o PR. Lista vazia = pode integrar."""
    problemas = []
    if pr["state"] != "open":
        problemas.append("o PR nao esta aberto")
    if pr.get("draft"):
        problemas.append("o PR e um rascunho")
    if pr["base"]["ref"] != RAMO_PRINCIPAL:
        problemas.append(f"o PR aponta para '{pr['base']['ref']}', nao para '{RAMO_PRINCIPAL}'")
    if pr.get("mergeable") is not True:
        problemas.append("o GitHub nao confirmou que o PR integra sem conflito")
    problemas += [f"verificacao nao esta verde: {v} ({verificacoes.get(v) or 'sem resultado'})"
                  for v in VERIFICACOES if verificacoes.get(v) != "success"]
    deste_codigo = [r for r in revisoes if r["sha"] == pr["head"]["sha"]]
    if not deste_codigo:
        problemas.append("falta revisao separada desta versao exata do codigo")
    elif deste_codigo[-1]["veredito"] != "aprovado":
        problemas.append("a ultima revisao desta versao reprovou o PR")
    return problemas


# --- Armazenamento no ramo do GitHub ----------------------------------------


class Fila:
    def __init__(self, repo: Path):
        self.repo = repo

    def _abrir(self, pasta: Path) -> None:
        _git(self.repo, "fetch", "-q", "origin", f"+refs/heads/{RAMO}:refs/remotes/origin/{RAMO}")
        _git(self.repo, "worktree", "add", "-q", "--detach", str(pasta), f"origin/{RAMO}")

    @staticmethod
    def _ler(pasta: Path) -> tuple[dict, dict]:
        tarefas = {a.stem: json.loads(a.read_text(encoding="utf-8")) for a in sorted((pasta / "tarefas").glob("RDX-*.json"))}
        revisoes = {int(a.stem.split("-")[1]): json.loads(a.read_text(encoding="utf-8"))
                    for a in (pasta / "revisoes").glob("PR-*.json")}
        return tarefas, revisoes

    @staticmethod
    def _gravar(pasta: Path, tarefas: dict, revisoes: dict) -> None:
        for subpasta, itens in (("tarefas", tarefas), ("revisoes", {f"PR-{n}": r for n, r in revisoes.items()})):
            (pasta / subpasta).mkdir(exist_ok=True)
            for nome, dados in itens.items():
                texto = json.dumps(dados, ensure_ascii=False, indent=2) + "\n"
                (pasta / subpasta / f"{nome}.json").write_text(texto, encoding="utf-8")

    def ler(self) -> tuple[dict, dict]:
        return self.alterar(None, "")

    def alterar(self, operacao: Optional[Callable[[dict, dict], None]], mensagem: str) -> tuple[dict, dict]:
        """Le a versao mais nova, aplica a operacao e envia. Se outra sessao enviou antes, repete com os dados novos."""
        for _ in range(5):
            with tempfile.TemporaryDirectory() as temporaria:
                pasta = Path(temporaria) / "fila"
                self._abrir(pasta)
                try:
                    tarefas, revisoes = self._ler(pasta)
                    if operacao is None:
                        return tarefas, revisoes
                    operacao(tarefas, revisoes)
                    self._gravar(pasta, tarefas, revisoes)
                    _git(pasta, "add", "tarefas", "revisoes")
                    _git(pasta, "commit", "-q", "-m", mensagem)
                    envio = _git(pasta, "push", "-q", "origin", f"HEAD:refs/heads/{RAMO}", confere=False)
                    if envio.returncode == 0:
                        return tarefas, revisoes
                    recusa_do_github = re.search(r"GH\d{3}|protected|hook declined|rule violation", envio.stderr)
                    if recusa_do_github or not re.search(r"rejected|fetch first|non-fast-forward|cannot lock ref", envio.stderr):
                        raise RuntimeError(f"nao consegui enviar a fila ao GitHub: {envio.stderr.strip()}")
                finally:
                    _git(self.repo, "worktree", "remove", "--force", str(pasta), confere=False)
        raise RuntimeError("outras sessoes estao gravando a fila sem parar; tente de novo")


def _gh(caminho: str) -> dict:
    return json.loads(subprocess.run(["gh", "api", caminho], check=True, capture_output=True, text=True).stdout)


def consultar_pr(numero: int) -> tuple[dict, dict[str, Optional[str]]]:
    pr = _gh(f"repos/{REPOSITORIO}/pulls/{numero}")
    execucoes = _gh(f"repos/{REPOSITORIO}/commits/{pr['head']['sha']}/check-runs?filter=latest&per_page=100")["check_runs"]
    # nome repetido no mesmo codigo: vale a execucao mais nova
    return pr, {e["name"]: e["conclusion"] for e in sorted(execucoes, key=lambda e: e["id"])}


# --- Linha de comando -------------------------------------------------------


def _achar(tarefas: dict, identificador: str) -> dict:
    if identificador not in tarefas:
        raise Recusado(f"tarefa inexistente: {identificador}")
    return tarefas[identificador]


def _linha(t: dict) -> str:
    return f"{t['id']}  {t['prioridade']}  N{t['nivel']}  {t['estado']:<23} {t['titulo']}"


def montar_argumentos() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Fila persistente de desenvolvimento do Radix Imago")
    sub = p.add_subparsers(dest="comando", required=True)
    c = sub.add_parser("listar", help="tarefas em ordem de prioridade")
    c.add_argument("--estado", choices=TRANSICOES)
    c = sub.add_parser("mostrar", help="tudo sobre uma tarefa")
    c.add_argument("id")
    sub.add_parser("proxima", help="a proxima tarefa que pode ser pega")
    c = sub.add_parser("nova", help="cria uma tarefa no backlog")
    c.add_argument("--titulo", required=True)
    c.add_argument("--descricao", default="")
    c.add_argument("--prioridade", required=True, choices=PRIORIDADES)
    c.add_argument("--categoria", required=True)
    c.add_argument("--nivel", type=int, default=1, choices=(1, 2, 3))
    c.add_argument("--criterio", action="append", default=[])
    c.add_argument("--depende", action="append", default=[])
    c = sub.add_parser("pegar", help="reserva a tarefa para esta sessao")
    c.add_argument("id")
    c = sub.add_parser("mover", help="muda o estado")
    c.add_argument("id")
    c.add_argument("estado", choices=TRANSICOES)
    c.add_argument("--nota", required=True)
    c.add_argument("--evidencia", default="")
    c.add_argument("--pr", type=int)
    c.add_argument("--sem-pr", default="", help="para concluir tarefa sem codigo: o motivo")
    c.add_argument("--proxima-acao", default="")
    c = sub.add_parser("autorizar", help="registra a autorizacao que o Luciano deu (nivel 3)")
    c.add_argument("id")
    c.add_argument("--texto", required=True, help="as palavras dele e a data")
    c = sub.add_parser("revisar", help="registra a revisao separada de um PR")
    c.add_argument("arquivo", type=Path, help="JSON com pr, sha, autor, revisor, veredito, criterios e achados")
    c = sub.add_parser("pode-integrar", help="confere as 7 verificacoes e a revisao")
    c.add_argument("pr", type=int)
    for nome in ("nova", "pegar", "mover", "autorizar"):
        sub.choices[nome].add_argument("--quem", required=True, help="nome desta sessao")
    return p


def executar(a: argparse.Namespace, fila: Fila) -> int:
    if a.comando in ("listar", "mostrar", "proxima", "pode-integrar"):
        tarefas, revisoes = fila.ler()
        if a.comando == "listar":
            for t in sorted(tarefas.values(), key=lambda t: (t["prioridade"], t["id"])):
                if not a.estado or t["estado"] == a.estado:
                    print(_linha(t))
        elif a.comando == "mostrar":
            print(json.dumps(_achar(tarefas, a.id), ensure_ascii=False, indent=2))
        elif a.comando == "proxima":
            t = proxima(tarefas)
            print(_linha(t) if t else "Nenhuma tarefa livre.")
        else:
            problemas = impedimentos(*consultar_pr(a.pr), revisoes.get(a.pr, []))
            print("\n".join(f"- {x}" for x in problemas) if problemas else f"PR {a.pr}: pode integrar.")
            return 1 if problemas else 0
        return 0

    feito: dict = {}

    def operacao(tarefas: dict, revisoes: dict) -> None:
        if a.comando == "nova":
            t = nova_tarefa(tarefas, a.titulo, a.prioridade, a.categoria, a.criterio, a.nivel, a.depende, a.descricao)
            anotar(t, a.quem, "criou a tarefa")
            tarefas[t["id"]] = t
        elif a.comando == "revisar":
            r = nova_revisao(**json.loads(a.arquivo.read_text(encoding="utf-8")))
            revisoes.setdefault(r["pr"], []).append(r)
            feito["linha"] = f"PR {r['pr']}: revisao registrada ({r['veredito']})"
            return
        else:
            t = _achar(tarefas, a.id)
            if a.comando == "pegar":
                pegar(t, tarefas, a.quem)
            elif a.comando == "autorizar":
                t["autorizacao"] = a.texto
                anotar(t, a.quem, f"registrou a autorizacao: {a.texto}")
            else:
                pr = a.pr or t["pr"]
                mover(t, tarefas, a.estado, a.quem, a.nota, revisoes.get(pr, []), a.evidencia, a.pr, a.proxima_acao, a.sem_pr)
        feito["linha"] = _linha(t)

    fila.alterar(operacao, f"fila: {a.comando} {getattr(a, 'id', '')}".strip())
    print(feito["linha"])
    return 0


def principal(argumentos: Optional[list[str]] = None) -> int:
    a = montar_argumentos().parse_args(argumentos)
    repo = Path(os.environ.get("RADIX_REPO", Path(__file__).resolve().parents[1]))
    try:
        return executar(a, Fila(repo))
    except Recusado as motivo:
        print(f"RECUSADO: {motivo}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(principal())
