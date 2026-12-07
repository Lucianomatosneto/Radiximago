"""
PAINEL: PEDIDOS DE SEGUNDA OPINIAO EM ABERTO (decisao D12 do responsavel,
07/12/2026; reconferencia de 06/12, achado N-10).

O painel mostrava "Aguardando segunda opiniao: 0" enquanto a tela Segunda
opiniao mostrava "Para revisar: 3". As duas contas estavam certas, mas sao
contas diferentes:
- o painel conta IMAGENS na situacao "segunda_opiniao";
- desde 22/11/2026, uma ficha APROVADA tambem pode receber pedido de segunda
  opiniao e CONTINUA aprovada - o pedido existe, a situacao da imagem nao muda.

O painel passa a informar tambem os PEDIDOS em aberto (solicitados ou
respondidos, ainda sem decisao final), dizendo quantos sao de imagens
aprovadas. A contagem unica das situacoes (total = soma) nao muda.
Dados inventados.
"""

from app.modules.curations import CurationReview, StatusCuradoria, StatusRevisao
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _imagens(client, token):
    r = client.get("/admin/stats", headers=cabecalho_auth(token))
    assert r.status_code == 200, r.text
    return r.json()["imagens"]


def _pedido(db, ficha, solicitante, status=StatusRevisao.SOLICITADA.value):
    pedido = CurationReview(curation_id=ficha.id, solicitante_id=solicitante.id, motivo="Pedido de teste.", status=status)
    db.add(pedido)
    db.commit()
    return pedido


def test_painel_informa_os_pedidos_em_aberto_inclusive_os_de_imagens_aprovadas(client, criar_usuario, criar_ficha, db):
    admin = criar_usuario(perfil=UserRole.administrador)
    token = obter_token(client, admin.email)
    antes = _imagens(client, token)
    assert set(antes["segunda_opiniao_pedidos"]) == {"abertos", "em_aprovadas"}

    # imagem que saiu da fila para a segunda opiniao: situacao muda E ha pedido
    _pedido(db, criar_ficha(status=StatusCuradoria.SEGUNDA_OPINIAO.value), admin)
    # imagens APROVADAS com pedido: continuam aprovadas (o caso do achado N-10)
    _pedido(db, criar_ficha(status=StatusCuradoria.APROVADA.value), admin)
    _pedido(db, criar_ficha(status=StatusCuradoria.APROVADA.value), admin, StatusRevisao.RESPONDIDA.value)  # respondido, sem decisao: ainda aberto
    # NAO contam: pedido ja finalizado; imagem desativada; imagem aprovada sem pedido
    _pedido(db, criar_ficha(status=StatusCuradoria.APROVADA.value), admin, StatusRevisao.FINALIZADA.value)
    _pedido(db, criar_ficha(status=StatusCuradoria.APROVADA.value, ativo=False), admin)
    criar_ficha(status=StatusCuradoria.APROVADA.value)

    depois = _imagens(client, token)
    pedidos_a, pedidos_d = antes["segunda_opiniao_pedidos"], depois["segunda_opiniao_pedidos"]
    assert pedidos_d["abertos"] - pedidos_a["abertos"] == 3
    assert pedidos_d["em_aprovadas"] - pedidos_a["em_aprovadas"] == 2

    # a contagem unica das situacoes continua como era: cada imagem numa situacao so
    assert depois["total"] == sum(depois["por_situacao"].values())
    assert depois["por_situacao"]["segunda_opiniao"] - antes["por_situacao"]["segunda_opiniao"] == 1
    assert depois["por_situacao"]["aprovada"] - antes["por_situacao"]["aprovada"] == 4  # as 3 com pedido + a sem pedido (a desativada fica fora)


def test_curador_tambem_recebe_os_pedidos_em_aberto_e_estudante_continua_sem_acesso(client, criar_usuario):
    curador = criar_usuario(perfil=UserRole.curador)
    imagens = _imagens(client, obter_token(client, curador.email))
    assert imagens["segunda_opiniao_pedidos"]["abertos"] >= imagens["segunda_opiniao_pedidos"]["em_aprovadas"] >= 0

    estudante = criar_usuario(perfil=UserRole.estudante)
    r = client.get("/admin/stats", headers=cabecalho_auth(obter_token(client, estudante.email)))
    assert r.status_code == 403
