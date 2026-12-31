"""
ENSAIO DA TROCA DO ORTHANC (RDX-314): o que o ensaio faz por dentro do sistema.

Roda dentro do container da API da homologacao, chamado pelo ensaio.sh. Usa o caminho de
verdade do Radix (receber_dicom, anonimizacao, portaria das imagens) com exames inventados.

    enviar LOTE    manda um exame novo pela tela de envio e outro por um aparelho da rede
    reenviar LOTE  manda de novo o que ja chegou: nada pode mudar
    anonimizar     anonimiza sempre os mesmos arquivos e descreve o resultado, campo a campo
    retrato        resumo (SHA-256) de tudo o que esta guardado
    banco          quantas imagens o banco e o Orthanc tem em comum
    conferir LOTE  busca e visualizacao de um lote, como as telas pedem
    comparar A B   tudo o que esta em A precisa estar igual em B (roda fora do container tambem)

A resposta sai em JSON na ultima linha. Recusa rodar fora da homologacao.
"""

from __future__ import annotations

import hashlib
import io
import json
import sys
import zipfile

CORTES = range(30, 42)
APARELHO, AET_APARELHO = "ensaio-troca", "ENSAIOTROCA"
# o que identifica a pessoa no arquivo de entrada, e nao pode sobrar em nada guardado
SEGREDOS = ("SOBRENOMEFICTICIO", "PRONTUARIO-7788", "CLINICAFICTICIA", "DOUTORFICTICIO", "SERIEAPARELHO-55", "PRIVADOFICTICIO", "19310517")

ASSINATURA = ("(0002,0012) ImplementationClassUID", "(0002,0013) ImplementationVersionName")


def resumo(dados: bytes) -> str:
    return hashlib.sha256(dados).hexdigest()


# ------------------------------------------------------------------ comparar
def diferencas(antes, depois, onde: str = "") -> list[str]:
    """O que havia antes e sumiu ou mudou. Sobra em `depois` nao e diferenca: chegaram exames novos."""
    if isinstance(antes, dict) and isinstance(depois, dict):
        achadas = []
        for chave, valor in antes.items():
            lugar = f"{onde}/{chave}"
            achadas += diferencas(valor, depois[chave], lugar) if chave in depois else [f"{lugar}: sumiu"]
        return achadas
    return [] if antes == depois else [f"{onde}: {str(antes)[:120]} -> {str(depois)[:120]}"]


def comparar(antes: dict, depois: dict, exato: bool) -> list[str]:
    achadas = diferencas(antes, depois)
    if exato:
        achadas += [f"(a mais) {d}" for d in diferencas(depois, antes) if d.endswith(": sumiu")]
    return achadas


# ------------------------------------------------------------------ exames inventados
def _uid(*partes: str) -> str:
    from pydicom.uid import generate_uid

    return generate_uid(entropy_srcs=["radix-troca-orthanc", *partes])


def _identificar(ds, lote: str, exame: str, n: int):
    """Dados de uma pessoa inventada, nos campos em que um aparelho de verdade os escreve."""
    from pydicom.dataset import Dataset

    ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.FrameOfReferenceUID = (_uid(lote, exame, p) for p in ("estudo", "serie", "espaco"))
    ds.SOPInstanceUID = ds.file_meta.MediaStorageSOPInstanceUID = _uid(lote, exame, f"corte {n}")
    ds.SpecificCharacterSet = "ISO_IR 100"
    ds.PatientName, ds.PatientID = "SOBRENOMEFICTICIO^JOÃO", "PRONTUARIO-7788"
    ds.PatientBirthDate, ds.PatientSex, ds.PatientAge = "19310517", "F", "095Y"
    ds.StudyDate = ds.SeriesDate = ds.AcquisitionDate = ds.ContentDate = "20261103"
    ds.StudyTime = ds.SeriesTime = "101530"
    ds.InstitutionName, ds.ReferringPhysicianName = "CLINICAFICTICIA", "DOUTORFICTICIO^ANA"
    ds.StudyDescription, ds.AccessionNumber = "Exame de SOBRENOMEFICTICIO", "PRONTUARIO-7788"
    ds.StudyID, ds.SeriesNumber = "1", 1
    ds.Manufacturer, ds.DeviceSerialNumber = "Inventado", "SERIEAPARELHO-55"
    aparelho = Dataset()
    aparelho.InstitutionName, aparelho.DeviceSerialNumber, aparelho.Manufacturer = "CLINICAFICTICIA", "SERIEAPARELHO-55", "Inventado"
    ds.ContributingEquipmentSequence = [aparelho]
    ds.private_block(0x0099, "RADIX ENSAIO", create=True).add_new(0x01, "LO", "PRIVADOFICTICIO")
    return ds


def _tomografia(lote: str) -> list:
    from tests.exame_sintetico import cortes_dicom

    cortes = cortes_dicom()
    return [_identificar(cortes[n], lote, "tomografia", n) for n in CORTES]


def _radiografia(lote: str, comprimida: bool = False):
    """Radiografia intraoral de 16 bits, com a moldura branca das placas de fosforo."""
    import numpy as np
    from pydicom.dataset import Dataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, RLELossless

    altura, largura = 320, 240
    y, x = np.mgrid[0:altura, 0:largura]
    pixels = (600 + 5 * y + 3 * x + 400 * (((y - 160) ** 2 + (x - 120) ** 2) < 60 ** 2)).astype(np.uint16)
    pixels[:16] = pixels[-16:] = 4095
    pixels[:, :16] = pixels[:, -16:] = 4095
    ds = Dataset()
    ds.file_meta = FileMetaDataset()
    ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds.SOPClassUID = ds.file_meta.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.1.3"  # intraoral
    ds.Modality, ds.InstanceNumber = "IO", 1
    ds.Rows, ds.Columns, ds.SamplesPerPixel = altura, largura, 1
    ds.PhotometricInterpretation, ds.PixelRepresentation = "MONOCHROME2", 0
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 12, 11
    ds.PixelSpacing = [0.1, 0.1]
    ds.WindowCenter, ds.WindowWidth = 2048, 4096
    ds.PixelData = pixels.tobytes()
    _identificar(ds, lote, "comprimida" if comprimida else "radiografia", 1)
    if comprimida:
        ds.compress(RLELossless, generate_instance_uid=False)
    return ds


def _arquivo(ds) -> bytes:
    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()


# ------------------------------------------------------------------ dentro do container
def _pedir(caminho: str, metodo: str = "GET", **mais):
    from app.core.config import settings
    from app.modules import orthanc_client

    resposta = orthanc_client._client.request(metodo, f"{settings.ORTHANC_URL}{caminho}", timeout=60.0, **mais)
    resposta.raise_for_status()
    return resposta


def _sem_segredo(conteudo: bytes, onde: str) -> None:
    for segredo in SEGREDOS:
        assert segredo.encode() not in conteudo, f"{onde}: sobrou {segredo}"


def _mandar_pelo_aparelho(ds, aet: str) -> bool:
    """O envio de um aparelho da rede (C-STORE na porta 4242), com o nome dado."""
    from pynetdicom import AE

    ae = AE(ae_title=aet)
    ae.add_requested_context(ds.SOPClassUID, ds.file_meta.TransferSyntaxUID)
    ligacao = ae.associate("radix-orthanc", 4242)
    if not ligacao.is_established:
        return False
    try:
        situacao = ligacao.send_c_store(ds)
        return bool(situacao) and situacao.Status == 0x0000
    finally:
        ligacao.release()


def enviar(lote: str) -> dict:
    import socket

    from app.core.database import SessionLocal
    from app.modules import images_router, orthanc_client
    from app.modules.users import User
    from scripts.semear_usuarios_teste import DOMINIO

    saida = {}
    with SessionLocal() as db:
        curador = db.query(User).filter(User.email == f"curador@{DOMINIO}").one()
        arquivos = [*_tomografia(lote), _radiografia(lote), _radiografia(lote, comprimida=True)]
        for ds in arquivos:
            situacao = images_router.receber_dicom(db, curador, _arquivo(ds))["status"]
            assert situacao == "importada", situacao
        saida["pela tela"] = len(arquivos)

        # pelo aparelho da rede: so entra quem esta na lista, e a origem fica registrada
        orthanc_client.gravar_modalidade(APARELHO, AET_APARELHO, socket.gethostbyname(socket.gethostname()), 104)
        do_aparelho = _identificar(_radiografia(lote), lote, "aparelho", 1)
        assert not _mandar_pelo_aparelho(do_aparelho, "DESCONHECIDO"), "aceitou um aparelho fora da lista"
        assert _mandar_pelo_aparelho(do_aparelho, AET_APARELHO), "recusou o aparelho da lista"
        original = [i["ID"] for i in _pedir("/tools/lookup", "POST", content=do_aparelho.SOPInstanceUID).json()]
        assert len(original) == 1, original
        ref, nova = images_router._registrar_referencia_se_nova(db, original[0])
        assert nova and ref.origem == "aparelho", (nova, ref.origem)
        saida["pelo aparelho"] = 1
    for orthanc_id in orthanc_client.listar_instancias():
        _sem_segredo(_pedir(f"/instances/{orthanc_id}/file").content, orthanc_id)
    return saida


def _campos(ds, prefixo: str = "") -> dict[str, str]:
    saida = {}
    for e in ds:
        nome = f"{prefixo}{e.tag} {e.keyword}"
        if e.VR == "SQ":
            for n, item in enumerate(e.value):
                saida.update(_campos(item, f"{nome}[{n}]."))
        else:
            valor = e.value
            saida[nome] = f"{e.VR} {resumo(valor) if isinstance(valor, bytes) else valor}"
    return saida


def anonimizar() -> dict:
    """O arquivo que o Orthanc devolve, para as mesmas entradas e a mesma chave. Nada fica guardado."""
    import pydicom

    from app.core.config import settings
    from app.modules import orthanc_client

    entradas = {"tomografia": _tomografia("fixo")[0], "radiografia": _radiografia("fixo"), "comprimida": _radiografia("fixo", True)}
    saida = {}
    for nome, ds in entradas.items():
        enviado = orthanc_client.enviar_instancia(_arquivo(ds))
        try:
            regras = orthanc_client.regras_de_anonimizacao(
                orthanc_client.obter_tags_simplificadas_instancia(enviado["ID"]), settings.ANONIMIZACAO_CHAVE_UID)
            arquivo = _pedir(f"/instances/{enviado['ID']}/anonymize", "POST", json={"Synchronous": True, **regras}).content
        finally:
            orthanc_client.excluir_instancia(enviado["ID"])
        _sem_segredo(arquivo, nome)
        lido = pydicom.dcmread(io.BytesIO(arquivo))
        assert lido.PixelData == ds.PixelData, f"{nome}: a anonimizacao mudou os pixels"
        cabecalho = _campos(lido.file_meta)
        # quem gravou o arquivo: muda com a versao do Orthanc, e nao diz nada da imagem nem da pessoa
        print("gravado por", *(cabecalho.pop(c, "?") for c in ASSINATURA), file=sys.stderr)
        # tudo o que vem depois do cabecalho do arquivo, byte a byte
        inicio = 132 + 12 + lido.file_meta.FileMetaInformationGroupLength
        saida[nome] = {"conteudo": resumo(arquivo[inicio:]), "cabecalho": cabecalho, "campos": _campos(lido)}
    return saida


def reenviar(lote: str) -> dict:
    """Mandar de novo o que ja chegou nao cria copia nem troca o arquivo guardado."""
    from app.core.database import SessionLocal
    from app.modules import images_router, orthanc_client
    from app.modules.users import User
    from scripts.semear_usuarios_teste import DOMINIO

    antes = sorted(orthanc_client.listar_instancias())
    with SessionLocal() as db:
        curador = db.query(User).filter(User.email == f"curador@{DOMINIO}").one()
        for ds in (_tomografia(lote)[0], _radiografia(lote), _radiografia(lote, comprimida=True)):
            situacao = images_router.receber_dicom(db, curador, _arquivo(ds))["status"]
            assert situacao == "ja_existente", situacao
    assert sorted(orthanc_client.listar_instancias()) == antes
    return {"repetidos": 3}


def retrato() -> dict:
    from app.modules import orthanc_client

    saida: dict = {"arquivos": {}, "indice": {}, "aparelhos": orthanc_client.listar_modalidades()}
    for i in sorted(orthanc_client.listar_instancias()):
        arquivo = _pedir(f"/instances/{i}/file").content
        assert hashlib.md5(arquivo).hexdigest() == _pedir(f"/instances/{i}/attachments/dicom/md5").text, i  # noqa: S324
        saida["arquivos"][i] = resumo(arquivo)
    for nivel, pai in (("patients", None), ("studies", "ParentPatient"), ("series", "ParentStudy"), ("instances", "ParentSeries")):
        for r in _pedir(f"/{nivel}?expand").json():
            saida["indice"][f"{nivel}/{r['ID']}"] = {
                "campos": r["MainDicomTags"], "dentro de": r.get(pai or ""),
                "anotado": _pedir(f"/{nivel}/{r['ID']}/metadata?expand").json(),
            }
    return saida


def banco() -> dict:
    """O banco e o Orthanc falam das mesmas imagens?"""
    from app.core.database import SessionLocal
    from app.modules import orthanc_client
    from app.modules.orthanc_references import OrthancReference

    guardadas = set(orthanc_client.listar_instancias())
    with SessionLocal() as db:
        fichas = {r.orthanc_id for r in db.query(OrthancReference)}
    return {"imagens": len(guardadas), "no banco, sem arquivo": len(fichas - guardadas), "arquivo sem registro": len(guardadas - fichas)}


def _entrar() -> dict[str, str]:
    """O login de verdade do administrador, com o codigo de 6 numeros e o termo de ciencia.
    Um so para o ensaio inteiro: o sistema recusa muitos logins seguidos."""
    from pathlib import Path

    guardada = Path("/tmp/ensaio-sessao.json")  # noqa: S108 - dentro do container, descartado no fim
    if guardada.exists():
        return json.loads(guardada.read_text())
    import httpx
    import pyotp

    from app.core.database import SessionLocal
    from scripts.semear_homologacao import contas

    with SessionLocal() as db:
        conta = contas(db)["ADMIN"]
    with httpx.Client(base_url="http://localhost:8000", headers={"Origin": "http://localhost:3100"}, timeout=30.0) as site:
        r = site.post("/auth/login", data={"username": conta["email"], "password": conta["senha"]}).raise_for_status()
        site.post("/auth/login/segundo-fator", json={"desafio": r.json()["desafio"], "codigo": pyotp.TOTP(conta["totp"]).now()}).raise_for_status()
        termo = site.get("/auth/termo-ciencia").raise_for_status().json()
        site.post("/auth/termo-ciencia/aceitar", json={"versao": termo["versao"], "ciente": True}).raise_for_status()
        sessao = {"Cookie": "; ".join(f"{c.name}={c.value}" for c in site.cookies.jar)}
    guardada.write_text(json.dumps(sessao))
    return sessao


def conferir(lote: str) -> dict:
    import httpx
    from PIL import Image

    from app.core.config import settings
    from app.modules import orthanc_client
    from app.modules.uids_anonimizados import paciente_derivado, uid_derivado

    chave = settings.ANONIMIZACAO_CHAVE_UID
    portaria = "http://radix-orthanc-cors/dicom-web"
    sessao = _entrar()
    saida: dict = {}
    with httpx.Client(timeout=60.0) as site:
        for exame, esperado in (("tomografia", len(CORTES)), ("radiografia", 1), ("comprimida", 1), ("aparelho", 1)):
            original = _uid(lote, exame, "estudo")
            estudo = uid_derivado(chave, "StudyInstanceUID", original)
            serie = uid_derivado(chave, "SeriesInstanceUID", _uid(lote, exame, "serie"))
            # busca
            assert orthanc_client.estudos_do_paciente(paciente_derivado(chave, original)) == [estudo], exame
            achadas = [i["ID"] for i in _pedir("/tools/lookup", "POST", content=serie).json() if i["Type"] == "Series"]
            assert len(achadas) == 1, (exame, achadas)
            instancias = _pedir(f"/series/{achadas[0]}").json()["Instances"]
            assert len(instancias) == esperado, (exame, len(instancias))
            # visualizacao, pelo mesmo endereco e a mesma portaria das telas
            endereco = f"{portaria}/studies/{estudo}"
            assert site.get(f"{endereco}/instances").status_code == 401, "abriu sem login"
            lista = site.get(f"{endereco}/instances", headers=sessao).raise_for_status().json()
            assert len(lista) == esperado, (exame, len(lista))
            quadros = {}
            for corte in lista:
                uid = corte["00080018"]["Value"][0]
                r = site.get(f"{endereco}/series/{serie}/instances/{uid}/frames/1", headers=sessao).raise_for_status()
                divisa = r.content[:r.content.index(b"\r\n")]
                corpo = r.content.split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n" + divisa, 1)[0]
                quadros[uid] = resumo(corpo)
            dados = site.get(f"{endereco}/series/{serie}/metadata", headers=sessao).raise_for_status().json()
            miniaturas = {}
            for i in instancias:
                figura = Image.open(io.BytesIO(_pedir(f"/instances/{i}/preview").content))
                miniaturas[i] = f"{figura.size} {resumo(figura.convert('L').tobytes())}"
            pacote = zipfile.ZipFile(io.BytesIO(_pedir(f"/studies/{_pedir(f'/series/{achadas[0]}').json()['ParentStudy']}/archive").content))
            saida[exame] = {
                "quadros": quadros, "miniaturas": miniaturas,
                "ordem dos cortes": _pedir(f"/series/{achadas[0]}/ordered-slices").json().get("Slices") if exame == "tomografia" else None,
                "dados para o visualizador": {d["00080018"]["Value"][0]: {k: v for k, v in d.items() if "BulkDataURI" not in v} for d in dados},
                "arquivos do pacote": dict.fromkeys(sorted(resumo(pacote.read(n)) for n in pacote.namelist()), 1),
            }
    return saida


def main(argv: list[str]) -> int:
    if argv[:1] == ["comparar"]:
        exato = argv[3:] == ["exato"]
        antes, depois = (json.loads(open(a, encoding="utf-8").read()) for a in argv[1:3])
        achadas = comparar(antes, depois, exato)
        for linha in achadas[:60]:
            print("  DIFERENTE", linha)
        print(f"{argv[1]} x {argv[2]}: {'igual' if not achadas else f'{len(achadas)} diferenca(s)'}")
        return 1 if achadas else 0

    from scripts.semear_homologacao import conferir_homologacao

    conferir_homologacao()
    acoes = {"enviar": enviar, "reenviar": reenviar, "anonimizar": anonimizar, "retrato": retrato, "banco": banco, "conferir": conferir}
    if argv[:1] == [] or argv[0] not in acoes:
        print(__doc__, file=sys.stderr)
        return 2
    print(json.dumps(acoes[argv[0]](*argv[1:]), ensure_ascii=False, sort_keys=True, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
