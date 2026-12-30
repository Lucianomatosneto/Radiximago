"""
Rotas dos dados do paciente no envio do estudante (ver dados_paciente.py).

- POST /envios/{id}/dados-paciente        quem enviou informa/atualiza (multipart)
- GET  /envios/{id}/dados-paciente        quem enviou ou o analista escolhido le
- GET  /envios/{id}/dados-paciente/termo  idem, o termo de autorizacao

Qualquer outra pessoa (inclusive o administrador) recebe 404 - nao revela
nem que os dados existem. Leituras e gravacoes vao para a auditoria sem o
conteudo.
"""

from __future__ import annotations

import hashlib
from datetime import date
from typing import cast

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.cabecalhos import disposicao_de_arquivo
from app.core.database import get_db
from app.core.dia_no_brasil import agora_no_brasil
from app.modules import dados_paciente as dp
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.curations import Genero
from app.modules.orthanc_references import DestinoImagem, OrthancReference
from app.modules.users import User

router = APIRouter(prefix="/envios", tags=["Dados do paciente (envio do estudante)"])

NAO_ENCONTRADO = "Dados do paciente nao encontrados."


def _auditar(db: Session, usuario: User, acao: str, ref_id: int, detalhes: str) -> None:
    db.add(AuditLog(usuario_id=usuario.id, acao=acao, entidade="orthanc_reference", entidade_id=ref_id,
                    resultado="sucesso", detalhes=detalhes))


def _ref(db: Session, imagem_id: int) -> OrthancReference:
    ref = db.get(OrthancReference, imagem_id)
    if not ref or not ref.ativo:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    return ref


def _pode_ler(ref: OrthancReference, usuario: User) -> bool:
    if ref.enviado_por_id == usuario.id:
        return True
    return ref.destino == DestinoImagem.ANALISE.value and ref.analise_destinatario_id == usuario.id


def _registro_legivel(db: Session, imagem_id: int, usuario: User) -> tuple[OrthancReference, dp.DadosPacienteEnvio]:
    ref = _ref(db, imagem_id)
    if not _pode_ler(ref, usuario):
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    registro = dp.registro_da_imagem(db, ref.id)
    if not registro or registro.identificacao_cifrada is None:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    return ref, registro


@router.post("/{imagem_id}/dados-paciente")
def informar_dados(
    imagem_id: int,
    nome: str = Form(..., min_length=2, max_length=150),
    nascimento: date = Form(...),
    sexo: Genero = Form(...),
    prontuario: str | None = Form(None, max_length=40),
    queixa: str | None = Form(None, max_length=300),
    termo: UploadFile = File(...),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    ref = _ref(db, imagem_id)
    if ref.enviado_por_id != usuario.id:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    if ref.destino not in (DestinoImagem.PESSOAL.value, DestinoImagem.ANALISE.value):
        raise HTTPException(status_code=409, detail="A imagem ja foi para a curadoria: os dados do paciente nao sao mais aceitos.")
    hoje = agora_no_brasil().date()
    if nascimento > hoje or nascimento.year < 1900:
        raise HTTPException(status_code=422, detail="Data de nascimento invalida.")
    conteudo = termo.file.read(dp.TERMO_MAX_BYTES + 1)
    tipo = dp.tipo_do_termo(conteudo)
    identificacao = {
        "nome": nome.strip(),
        "nascimento": nascimento.isoformat(),
        "sexo": sexo.value,
        "prontuario": (prontuario or "").strip() or None,
        "queixa": (queixa or "").strip() or None,
    }
    idade_min, idade_max = dp.faixa_etaria(nascimento, hoje)
    registro = dp.registro_da_imagem(db, ref.id)
    if registro is None:
        registro = dp.DadosPacienteEnvio(orthanc_reference_id=ref.id, enviado_por_id=usuario.id, criado_em=dp.agora())
        db.add(registro)
    elif registro.anonimizado_em is not None:
        raise HTTPException(status_code=409, detail="Os dados deste envio ja foram anonimizados.")
    cofre = dp.cofre()
    registro.identificacao_cifrada = dp.cifrar_identificacao(identificacao)
    registro.termo_cifrado = cofre.encrypt(conteudo)
    registro.termo_tipo = tipo
    registro.termo_sha256 = hashlib.sha256(conteudo).hexdigest()
    registro.idade_min, registro.idade_max, registro.genero = idade_min, idade_max, sexo.value
    registro.atualizado_em = dp.agora()
    _auditar(db, usuario, "dados_paciente_informados", ref.id,
             f"termo {tipo} sha256={registro.termo_sha256}")  # sem nome, data ou queixa
    db.commit()
    return {"mensagem": "Dados do paciente e termo guardados com seguranca.", "faixa_etaria": [idade_min, idade_max]}


@router.get("/{imagem_id}/dados-paciente")
def ler_dados(imagem_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ref, registro = _registro_legivel(db, imagem_id, usuario)
    dados = dp.decifrar_identificacao(cast(str, registro.identificacao_cifrada))  # conferido em _registro_legivel
    _auditar(db, usuario, "dados_paciente_lidos", ref.id, "leitura da identificacao")
    db.commit()
    return {
        **dados,
        "tem_termo": registro.termo_cifrado is not None,
        "apagados_em": (registro.atualizado_em + dp.timedelta(days=dp.DIAS_GUARDAR_IDENTIFICACAO)).isoformat(),
    }


@router.get("/{imagem_id}/dados-paciente/termo")
def ler_termo(imagem_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ref, registro = _registro_legivel(db, imagem_id, usuario)
    if registro.termo_cifrado is None:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    conteudo = dp.cofre().decrypt(registro.termo_cifrado)
    _auditar(db, usuario, "termo_paciente_lido", ref.id, f"sha256={registro.termo_sha256}")
    db.commit()
    extensao = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg"}.get(registro.termo_tipo or "", "bin")
    return Response(content=conteudo, media_type=registro.termo_tipo or "application/octet-stream",
                    headers={"Content-Disposition": disposicao_de_arquivo(f"termo-autorizacao-envio-{ref.id}.{extensao}"),
                             "Cache-Control": "private, no-store"})
