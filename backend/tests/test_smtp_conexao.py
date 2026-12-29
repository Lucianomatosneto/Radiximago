"""
Conexao com o servidor de e-mail (27/10/2026):
- a "senha de app" do Gmail vale com ou sem os espacos dos 4 blocos;
- porta 465 usa conexao criptografada desde o inicio (SMTP_SSL); a 587 usa
  STARTTLS.
"""

import re
import smtplib
from pathlib import Path

import pytest

from app.core import email as modulo_email
from app.core.config import settings


def test_senha_de_app_sem_espacos(monkeypatch):
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "abcd efgh ijkl mnop")
    assert modulo_email.senha_smtp() == "abcdefghijklmnop"


def test_porta_465_usa_ssl_e_587_usa_starttls(monkeypatch):
    chamadas = []

    class Falso:
        def __init__(self, host, porta, timeout=None):
            chamadas.append((type(self).__name__, porta))

        def ehlo(self):
            chamadas.append("ehlo")

        def starttls(self):
            chamadas.append("starttls")

        def close(self):
            pass

    class SSL(Falso):
        pass

    class Comum(Falso):
        pass

    monkeypatch.setattr(smtplib, "SMTP_SSL", SSL)
    monkeypatch.setattr(smtplib, "SMTP", Comum)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.exemplo-radix.com.br")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)

    monkeypatch.setattr(settings, "SMTP_PORT", 465)
    modulo_email.abrir_conexao_smtp()
    assert chamadas == [("SSL", 465)]

    chamadas.clear()
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    modulo_email.abrir_conexao_smtp()
    assert chamadas == [("Comum", 587), "ehlo", "starttls", "ehlo"]


# RDX-239: sem criptografia, a senha e o link de redefinicao iriam abertos pela internet
@pytest.mark.parametrize("host", ["smtp.exemplo-radix.com.br", "203.0.113.9", "2001:db8::1", "3405803785", "0xCB007109"])
def test_nao_manda_email_para_fora_sem_criptografia(monkeypatch, host):
    monkeypatch.setattr(smtplib, "SMTP", lambda *_a, **_k: pytest.fail("abriu a conexao"))
    monkeypatch.setattr(settings, "SMTP_HOST", host)
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USE_TLS", False)
    with pytest.raises(modulo_email.EmailSemCriptografia):
        modulo_email.abrir_conexao_smtp()


@pytest.mark.parametrize("host", ["radix-mailpit", "localhost", "127.0.0.1"])
def test_a_caixa_de_teste_do_computador_continua_sem_criptografia(monkeypatch, host):
    monkeypatch.setattr(smtplib, "SMTP", lambda h, p, timeout=None: (h, p))
    monkeypatch.setattr(settings, "SMTP_HOST", host)
    monkeypatch.setattr(settings, "SMTP_PORT", 1025)
    monkeypatch.setattr(settings, "SMTP_USE_TLS", False)
    assert modulo_email.abrir_conexao_smtp() == (host, 1025)


def test_a_recusa_aparece_no_cartao_de_email_e_nao_vira_erro_500(monkeypatch):
    from app.modules.integracoes_router import situacao_email

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.exemplo-radix.com.br")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USE_TLS", False)
    achado = situacao_email()
    assert (achado["status"], achado["erro"]) == ("erro", "recusado")
    assert not modulo_email.erro_passageiro(modulo_email.EmailSemCriptografia("x"))  # repetir nao adianta


def test_a_dispensa_do_sonarcloud_esta_na_forma_que_ele_aceita():
    """Com dois-pontos ("NOSONAR: motivo") o SonarCloud ignora a dispensa e o alarme falso volta. Vale "NOSONAR(regra) motivo"."""
    app = Path(modulo_email.__file__).parents[1]
    achadas = [(str(arquivo.relative_to(app)), n, linha) for arquivo in sorted(app.rglob("*.py")) for n, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), 1) if "NOSONAR" in linha]
    assert len([a for a in achadas if a[0].endswith("email.py")]) == 2
    assert [a for a in achadas if not re.search(r"# NOSONAR\(S\d+\) \S", a[2])] == []
