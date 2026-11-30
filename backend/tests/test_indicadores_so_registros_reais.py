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
