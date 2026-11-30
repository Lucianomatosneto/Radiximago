"""
DADOS DO PACIENTE NO ENVIO DO ESTUDANTE (29/11/2026 - relatorio, ponto 14;
decisoes do Luciano em claude/lgpd/PROPOSTA_dados_paciente_envio_estudante).

Confere:
- so quem enviou e o analista escolhido leem; outro estudante, outro
  professor e o ADMINISTRADOR recebem 404;
- tudo fica CIFRADO no banco (nome nao aparece em texto claro);
- o conteudo nunca vai para a auditoria;
- ao ir para a fila da curadoria, a identificacao some; ficam faixa etaria,
  sexo e o termo cifrado com o resumo SHA-256 na auditoria;
- a ficha da curadoria nasce com a faixa etaria e o sexo;
- retirada pelo dono e 30 dias sem movimento tambem anonimizam;
- o termo so aceita PDF/JPG/PNG de verdade (pelos bytes).
"""
import hashlib
from datetime import timedelta

from sqlalchemy import text

from app.modules import dados_paciente as dp
from app.modules.audit_logs import AuditLog
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_envios_imagens import _enviar, orthanc_falso  # noqa: F401 (fixture)

PDF = b"%PDF-1.4\n% termo de autorizacao assinado (teste)\n%%EOF"
NOME = "Maria Paciente Teste da Silva"


_TOKENS: dict[str, dict] = {}


def _cab(client, usuario):
    # um login por pessoa (o limite de tentativas de login vale nos testes)
    if usuario.email not in _TOKENS:
        _TOKENS[usuario.email] = cabecalho_auth(obter_token(client, usuario.email))
    return _TOKENS[usuario.email]


def _informar(client, cab, ref_id, termo=PDF, **extra):
    dados = {"nome": NOME, "nascimento": "1990-03-15", "sexo": "feminino",
             "prontuario": "PR-777", "queixa": "dor no dente 36", **extra}
    return client.post(f"/envios/{ref_id}/dados-paciente", headers=cab, data=dados,
                       files={"termo": ("termo.pdf", termo, "application/pdf")})


def _cenario(client, criar_usuario):
    aluno, outro_aluno = criar_usuario(), criar_usuario()
    prof, outro_prof = criar_usuario(perfil=UserRole.professor), criar_usuario(perfil=UserRole.professor)
    admin = criar_usuario(perfil=UserRole.administrador)
    r = _enviar(client, _cab(client, aluno), "analise", analista_id=prof.id)
    assert r.status_code == 200, r.text
    return aluno, outro_aluno, prof, outro_prof, admin, r.json()["orthanc_reference_id"]


def test_so_quem_enviou_e_o_analista_leem_e_tudo_fica_cifrado(client, criar_usuario, orthanc_falso, db):
    aluno, outro_aluno, prof, outro_prof, admin, ref_id = _cenario(client, criar_usuario)
    r = _informar(client, _cab(client, aluno), ref_id)
    assert r.status_code == 200, r.text
    assert r.json()["faixa_etaria"][0] % 5 == 0

    for leitor in (aluno, prof):
        dados = client.get(f"/envios/{ref_id}/dados-paciente", headers=_cab(client, leitor)).json()
        assert dados["nome"] == NOME and dados["prontuario"] == "PR-777" and dados["tem_termo"] is True
        termo = client.get(f"/envios/{ref_id}/dados-paciente/termo", headers=_cab(client, leitor))
        assert termo.status_code == 200 and termo.content == PDF
    for intruso in (outro_aluno, outro_prof, admin):
        cab = _cab(client, intruso)
        assert client.get(f"/envios/{ref_id}/dados-paciente", headers=cab).status_code == 404
        assert client.get(f"/envios/{ref_id}/dados-paciente/termo", headers=cab).status_code == 404
        assert _informar(client, cab, ref_id).status_code == 404

    linha = db.execute(text("SELECT identificacao_cifrada, termo_cifrado FROM dados_paciente_envio "
                            "WHERE orthanc_reference_id = :r"), {"r": ref_id}).one()
    assert NOME not in linha[0] and "PR-777" not in linha[0] and PDF not in bytes(linha[1])

    detalhes = " ".join(d or "" for (d,) in db.query(AuditLog.detalhes).filter(AuditLog.entidade_id == ref_id))
    assert NOME not in detalhes and "PR-777" not in detalhes and "dente 36" not in detalhes
    acoes = {a for (a,) in db.query(AuditLog.acao).filter(AuditLog.entidade_id == ref_id)}
    assert {"dados_paciente_informados", "dados_paciente_lidos", "termo_paciente_lido"} <= acoes


def test_fila_anonimiza_na_hora_e_ficha_nasce_com_faixa_e_sexo(client, criar_usuario, orthanc_falso, db):
    aluno, _o, prof, _op, _adm, ref_id = _cenario(client, criar_usuario)
    curador = criar_usuario(perfil=UserRole.curador)
    assert _informar(client, _cab(client, aluno), ref_id).status_code == 200
    assert client.post(f"/envios/{ref_id}/decidir", headers=_cab(client, prof), json={"acao": "fila"}).status_code == 200

    for leitor in (aluno, prof):
        assert client.get(f"/envios/{ref_id}/dados-paciente", headers=_cab(client, leitor)).status_code == 404
    registro = dp.registro_da_imagem(db, ref_id)
    db.refresh(registro)
    assert registro.identificacao_cifrada is None and registro.motivo_anonimizacao == "fila_curadoria"
    assert registro.termo_cifrado is not None and registro.termo_sha256 == hashlib.sha256(PDF).hexdigest()
    assert registro.genero == "feminino" and registro.idade_max - registro.idade_min == 4
    auditoria = [d for (d,) in db.query(AuditLog.detalhes).filter(
        AuditLog.entidade_id == ref_id, AuditLog.acao == "dados_paciente_anonimizados")]
    assert len(auditoria) == 1 and registro.termo_sha256 in auditoria[0]
    # depois da fila nao aceita mais dados
    assert _informar(client, _cab(client, aluno), ref_id).status_code == 409

    ficha = client.post(f"/curation/{ref_id}", headers=_cab(client, curador), json={"tipo_radiografia": "periapical"})
    assert ficha.status_code in (200, 201), ficha.text
    from app.modules.curations import Curation
    criada = db.get(Curation, ficha.json()["curation_id"])
    try:
        assert (criada.idade_min, criada.idade_max, criada.genero) == (registro.idade_min, registro.idade_max, "feminino")
    finally:
        db.execute(text("SET LOCAL session_replication_role = replica"))
        db.execute(text("DELETE FROM curation_history WHERE curation_id = :c"), {"c": criada.id})
        db.execute(text("DELETE FROM curations WHERE id = :c"), {"c": criada.id})
        db.commit()


def test_retirada_e_prazo_de_30_dias_anonimizam(client, criar_usuario, orthanc_falso, db):
    aluno, _o, prof, _op, _adm, ref_id = _cenario(client, criar_usuario)
    cab = _cab(client, aluno)
    assert _informar(client, cab, ref_id).status_code == 200
    # prazo: 31 dias sem movimento
    registro = dp.registro_da_imagem(db, ref_id)
    registro.atualizado_em = dp.agora() - timedelta(days=dp.DIAS_GUARDAR_IDENTIFICACAO + 1)
    db.commit()
    assert dp.anonimizar_vencidos(db) >= 1
    db.commit()
    assert client.get(f"/envios/{ref_id}/dados-paciente", headers=cab).status_code == 404
    db.refresh(registro)
    assert registro.motivo_anonimizacao == "prazo_30_dias"

    # retirada pelo dono
    r = _enviar(client, cab, "analise", analista_id=prof.id)
    outro_id = r.json()["orthanc_reference_id"]
    assert _informar(client, cab, outro_id).status_code == 200
    assert client.delete(f"/envios/{outro_id}", headers=cab).status_code == 200
    outro = dp.registro_da_imagem(db, outro_id)
    db.refresh(outro)
    assert outro.identificacao_cifrada is None and outro.motivo_anonimizacao == "retirada_pelo_dono"


def test_termo_obrigatorio_e_so_pdf_jpg_png_de_verdade(client, criar_usuario, orthanc_falso):
    aluno, _o, _p, _op, _adm, ref_id = _cenario(client, criar_usuario)
    cab = _cab(client, aluno)
    assert _informar(client, cab, ref_id, termo=b"MZ\x90\x00 executavel disfarcado").status_code == 422
    assert _informar(client, cab, ref_id, termo=b"").status_code == 422
    assert _informar(client, cab, ref_id, nascimento="2999-01-01").status_code == 422
    assert _informar(client, cab, ref_id, sexo="outro").status_code == 422
    assert _informar(client, cab, ref_id, termo=b"\xff\xd8\xff\xe0 jpg").status_code == 200


def test_faixa_etaria_de_5_anos():
    from datetime import date
    assert dp.faixa_etaria(date(1990, 3, 15), date(2026, 3, 14)) == (35, 39)
    assert dp.faixa_etaria(date(1990, 3, 15), date(2026, 3, 15)) == (35, 39)
    assert dp.faixa_etaria(date(2024, 1, 1), date(2026, 1, 1)) == (0, 4)
