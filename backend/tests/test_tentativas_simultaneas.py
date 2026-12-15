"""
TENTATIVAS ENVIADAS AO MESMO TEMPO (13/12/2026).

Achado da conferencia com os "checklists do Instagram" (audio sobre forca
bruta): um atacante pode mandar 20 a 30 pedidos que chegam juntos. Se o
sistema primeiro le o contador ("ainda esta abaixo do limite?") e so depois
soma, todos leem o mesmo valor baixo e todos passam.

- Login: a trava por conta (10 senhas erradas -> 15 min) contava as falhas
  com uma leitura do banco. Agora cada tentativa reserva a vez da conta no
  PostgreSQL (pg_try_advisory_xact_lock); quem chega com outra em andamento e
  recusado na hora (429), sem fila. No maximo 10 senhas sao conferidas.
- Codigo do aplicativo (segundo fator): o "vale" de 5 tentativas era
  conferido antes e somado depois. Agora a tentativa e contada antes de
  conferir o codigo, numa operacao so: no maximo 5 codigos sao conferidos.
Dados inventados.
"""

from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from app.modules import mfa
from app.modules.users import UserRole

PEDIDOS_JUNTOS = 25


def test_senhas_erradas_juntas_nao_furam_a_trava_da_conta(criar_usuario, monkeypatch):
    from app.main import app
    import app.modules.auth as auth

    monkeypatch.setattr(auth, "enviar_email", lambda *a, **k: None)
    app.state.limiter.enabled = False  # isola a trava POR CONTA do limite por endereco
    try:
        usuario = criar_usuario(perfil=UserRole.estudante)

        def tentar(_):
            with TestClient(app) as cliente:
                return cliente.post("/auth/login", data={"username": usuario.email, "password": "senha-errada-123"}).status_code

        with ThreadPoolExecutor(max_workers=PEDIDOS_JUNTOS) as grupo:
            respostas = list(grupo.map(tentar, range(PEDIDOS_JUNTOS)))
        # depois da rajada, a conta continua travada (tambem para quem vier
        # sozinho e com calma)
        respostas_depois = [tentar(0) for _ in range(5)]
    finally:
        app.state.limiter.enabled = True

    # nenhuma resposta de erro do servidor, e no maximo 10 senhas chegaram a
    # ser conferidas (401); as demais foram recusadas (429: conta travada ou
    # outra tentativa em andamento)
    assert set(respostas) <= {401, 429}
    assert 1 <= respostas.count(401) <= auth.LIMITE_FALHAS_POR_CONTA
    falhas = respostas.count(401)
    assert respostas_depois.count(401) <= auth.LIMITE_FALHAS_POR_CONTA - falhas


def test_codigos_juntos_nao_furam_as_5_tentativas_do_vale():
    jti = mfa.novo_identificador_desafio()
    with ThreadPoolExecutor(max_workers=PEDIDOS_JUNTOS) as grupo:
        aceitas = list(grupo.map(lambda _: mfa.reservar_tentativa(jti), range(PEDIDOS_JUNTOS)))
    assert aceitas.count(True) == mfa.TENTATIVAS_POR_DESAFIO
    assert mfa.tentativas_restantes(jti) == 0


def test_vale_usado_nao_aceita_mais_tentativas():
    jti = mfa.novo_identificador_desafio()
    assert mfa.reservar_tentativa(jti)
    mfa.consumir_desafio(jti)
    assert not mfa.reservar_tentativa(jti)
