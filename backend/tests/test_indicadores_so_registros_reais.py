"""
Relatorio de auditoria, ponto 25 (29/11/2026): os numeros dos paineis contam
so registros REAIS e do contexto certo.

- imagens "so para mim" e "em analise" dos estudantes NAO entram no total do
  acervo nem em "aguardando curadoria" (vao para "fora_do_acervo");
- contas de DEMONSTRACAO (@radiximago.example.com) e EXCLUIDAS nao contam
  como usuarios ativos/bloqueados/alunos.
"""
from app.modules.orthanc_references import DestinoImagem
from app.modules.users import User, UserRole
from tests.conftest import cabecalho_auth, obter_token


def _stats(client, admin):
    return client.get("/admin/stats", headers=cabecalho_auth(obter_token(client, admin.email))).json()


def test_envios_pessoais_e_em_analise_ficam_fora_do_acervo(client, criar_usuario, criar_referencia, db):
    admin = criar_usuario(perfil=UserRole.administrador)
    antes = _stats(client, admin)["imagens"]
    pessoal, analise, fila = criar_referencia(), criar_referencia(), criar_referencia()
    pessoal.destino = DestinoImagem.PESSOAL.value
    analise.destino = DestinoImagem.ANALISE.value
    db.commit()
    depois = _stats(client, admin)["imagens"]
    assert depois["total"] - antes["total"] == 1                       # so a da fila
    assert depois["aguardando_curadoria"] - antes["aguardando_curadoria"] == 1
    assert depois["fora_do_acervo"] - antes["fora_do_acervo"] == 2
    assert depois["total"] == sum(depois["por_situacao"].values())      # soma continua batendo
    assert fila.id  # usada


def test_contas_demo_e_excluidas_nao_contam_como_usuarios(client, criar_usuario, db):
    admin = criar_usuario(perfil=UserRole.administrador)
    antes = _stats(client, admin)
    demo = criar_usuario()
    excluido = criar_usuario(excluido=True)
    bloqueado_demo = criar_usuario(bloqueado=True)
    for u in (demo, bloqueado_demo):
        db.get(User, u.id).email = f"demo-{u.id}@radiximago.example.com"
    db.commit()
    depois = _stats(client, admin)
    assert depois["usuarios_ativos"] == antes["usuarios_ativos"]
    assert depois["alunos_ativos"] == antes["alunos_ativos"]
    assert depois["usuarios_bloqueados"] == antes["usuarios_bloqueados"]
    real = criar_usuario()
    assert _stats(client, admin)["alunos_ativos"] == antes["alunos_ativos"] + 1
    assert excluido.id and real.id


# ------------------------------------------------------------------ 2a parte (30/11/2026)
def test_ficha_de_imagem_fora_do_acervo_nao_conta_nos_paineis(client, criar_usuario, criar_ficha, db):
    """Ficha-sugestao do professor numa imagem que ele guardou so para si
    (destino "pessoal") nao e do acervo: fica fora de "Fichas por status"
    e do total de fichas."""
    from app.modules.orthanc_references import OrthancReference

    admin = criar_usuario(perfil=UserRole.administrador)
    antes = _stats(client, admin)
    ficha = criar_ficha(status="pendente")
    db.get(OrthancReference, ficha.orthanc_reference_id).destino = DestinoImagem.PESSOAL.value
    db.commit()
    depois = _stats(client, admin)
    assert depois["total_fichas_curadoria"] == antes["total_fichas_curadoria"]
    assert depois["por_status"].get("pendente", 0) == antes["por_status"].get("pendente", 0)
    db.get(OrthancReference, ficha.orthanc_reference_id).destino = DestinoImagem.FILA.value
    db.commit()
    assert _stats(client, admin)["total_fichas_curadoria"] == antes["total_fichas_curadoria"] + 1


def test_curador_de_demonstracao_fora_do_detalhe_por_curador(client, criar_usuario, criar_ficha, db):
    from app.modules.curations import Curation

    admin = criar_usuario(perfil=UserRole.administrador)
    demo = criar_usuario(perfil=UserRole.curador)
    db.get(User, demo.id).email = f"demo-{demo.id}@radiximago.example.com"
    ficha = criar_ficha(status="aprovada")
    db.get(Curation, ficha.id).curador_id = demo.id
    db.commit()
    stats = _stats(client, admin)
    assert str(demo.id) not in stats["por_curador"]
    assert str(demo.id) not in stats["por_curador_detalhe"]


def test_ficha_reaprovada_conta_uma_vez_no_mes(client, criar_usuario, criar_referencia):
    """A mesma ficha aprovada, reaberta e aprovada de novo e UMA curadoria."""
    curador = criar_usuario(perfil=UserRole.curador)
    cab = cabecalho_auth(obter_token(client, curador.email))
    ref = criar_referencia()
    ficha = client.post(f"/curation/{ref.id}", headers=cab, json={"tipo_radiografia": "periapical"}).json()["curation_id"]
    corpo = {"dentes": [36], "alteracoes_observadas": ["carie_dentina"], "qualidade_tecnica": "boa", "descricao_didatica": "Teste."}
    client.patch(f"/curation/{ficha}", headers=cab, json=corpo)
    assert client.post(f"/curation/{ficha}/approve", headers=cab, json={"anonimizacao_validada": True}).status_code == 200
    reaberta = client.post(f"/curation/{ficha}/reabrir", headers=cab, json={"motivo": "corrigir a descricao"})
    assert reaberta.status_code == 200, reaberta.text
    client.patch(f"/curation/{ficha}", headers=cab, json=corpo)
    assert client.post(f"/curation/{ficha}/approve", headers=cab, json={"anonimizacao_validada": True}).status_code == 200
    estat = client.get("/curation/minhas-estatisticas", headers=cab).json()
    assert estat["aprovadas_no_mes"] == 1 and estat["curadorias_no_mes"] == 1
