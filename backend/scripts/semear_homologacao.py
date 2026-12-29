"""
PREPARA A HOMOLOGACAO (RDX-014, 29/12/2026): contas de teste e um exame inventado.

Quem chama e o scripts/homologacao.ps1, dentro do container da copia:
    python -m scripts.semear_homologacao preparar   contas e o exame (uma vez so)
    python -m scripts.semear_homologacao acesso     sorteia senhas novas e as mostra
    python -m scripts.semear_homologacao codigo     o codigo de 6 numeros do momento

Recusa rodar fora dela: exige ENVIRONMENT=test E um banco com "homologacao" no
nome. Mostrar senha e codigo na tela so e aceitavel porque nao ha dado real ali
e as portas so abrem no proprio computador.
"""

from __future__ import annotations

import sys
import time

import pyotp
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.modules import mfa
from app.modules.images_router import receber_dicom
from app.modules.orthanc_references import OrthancReference
from app.modules.users import User
from scripts.semear_usuarios_teste import DOMINIO, PERFIS, AmbienteNaoPermitido, _usuario, conferir_ambiente


def conferir_homologacao(banco: str | None = None, ambiente: str | None = None) -> None:
    conferir_ambiente(ambiente)
    nome = (settings.DATABASE_URL if banco is None else banco).rsplit("/", 1)[-1].split("?")[0]
    if "homologacao" not in nome:
        raise AmbienteNaoPermitido("Recusado: o banco nao e o da homologacao.")


def contas(db: Session) -> dict[str, dict]:
    criadas = {chave: _usuario(db, chave, *conf) for chave, conf in PERFIS.items()}
    db.commit()
    return criadas


def enviar_exame(db: Session, dono: User) -> int:
    """O exame inventado, pelo mesmo caminho da tela de envio. Devolve quantos cortes entraram (0 = ja havia imagem)."""
    from io import BytesIO

    from tests.exame_sintetico import cortes_dicom  # so a homologacao monta esta pasta

    if db.query(OrthancReference).first() is not None:
        return 0
    cortes = cortes_dicom()
    for ds in cortes:
        arquivo = BytesIO()
        ds.save_as(arquivo, write_like_original=False)
        receber_dicom(db, dono, arquivo.getvalue())
    return len(cortes)


def mostrar(criadas: dict[str, dict]) -> None:
    for chave, conta in criadas.items():
        print(f"{chave.lower():<10} e-mail: {conta['email']:<30} senha: {conta['senha']}")


def codigos(db: Session) -> dict[str, str]:
    achados = {}
    for chave in PERFIS:
        conta = db.query(User).filter(User.email == f"{chave.lower()}@{DOMINIO}").first()
        segredo = mfa.decifrar(conta.totp_segredo_cifrado) if conta else None
        if segredo:
            achados[chave] = pyotp.TOTP(segredo).now()
    return achados


def main(argv: list[str] | None = None) -> int:
    acao = (sys.argv[1:] if argv is None else argv)[:1]
    if acao not in (["preparar"], ["acesso"], ["codigo"]):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        conferir_homologacao()
    except AmbienteNaoPermitido as erro:
        print(erro, file=sys.stderr)
        return 2
    with SessionLocal() as db:
        if acao == ["codigo"]:
            for chave, codigo in codigos(db).items():
                print(f"{chave.lower():<10} codigo: {codigo}   (vale mais {30 - int(time.time()) % 30} segundos)")
            return 0
        if acao == ["preparar"]:
            curador = db.query(User).filter(User.email == f"curador@{DOMINIO}").first()
            if curador is None:
                curador = contas(db)["CURADOR"]["usuario"]
            cortes = enviar_exame(db, curador)
            print(f"Exame inventado enviado: {cortes} cortes." if cortes else "Ja havia imagens de ensaio: nada foi enviado de novo.")
            return 0
        mostrar(contas(db))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
