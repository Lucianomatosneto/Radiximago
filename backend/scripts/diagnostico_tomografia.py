"""
DIAGNOSTICO DAS TOMOGRAFIAS (06/12/2026 - relatorio de teste da Estacao,
BUG-02 "escala das medidas" e BUG-03 "Serie nao encontrada").

SO LEITURA: nao grava nada no banco nem no Orthanc. Mostra, para cada estudo
com varios cortes:
- as series do Orthanc (numero, modalidade, quantos cortes);
- o espacamento gravado no DICOM do primeiro corte de cada serie
  (PixelSpacing, ImagerPixelSpacing, SliceThickness, SpacingBetweenSlices) e
  a distancia real entre os dois primeiros cortes (ImagePositionPatient);
- quantos registros o Radix tem para cada serie (e se estao ativos).
Nao mostra NENHUM dado de paciente (nome, ID, data de nascimento...).

Como rodar (PowerShell, na pasta do projeto, com o Radix ligado):
    Get-Content backend\\scripts\\diagnostico_tomografia.py | docker compose exec -T radix-api python -
"""
from collections import Counter

import httpx

from app.core.config import settings
import app.main  # noqa: F401,E402 - carrega TODAS as tabelas (sem isso: "failed to locate 'Curation'")
from app.core.database import SessionLocal
from app.modules.orthanc_references import OrthancReference

cliente = httpx.Client(auth=(settings.ORTHANC_USERNAME, settings.ORTHANC_PASSWORD), timeout=30.0)
BASE = settings.ORTHANC_URL
TAGS = ["Modality", "Rows", "Columns", "PixelSpacing", "ImagerPixelSpacing", "SliceThickness",
        "SpacingBetweenSlices", "RescaleSlope", "RescaleIntercept", "BitsStored", "ImageType",
        "PhotometricInterpretation", "NumberOfFrames"]


def get(caminho, **kw):
    r = cliente.get(f"{BASE}{caminho}", **kw)
    r.raise_for_status()
    return r.json()


def posicao(instancia):
    try:
        v = get(f"/instances/{instancia}/tags", params={"simplify": ""}).get("ImagePositionPatient")
        return [float(x) for x in str(v).split("\\")] if v else None
    except Exception:  # noqa: BLE001 - diagnostico: segue
        return None


db = SessionLocal()
try:
    por_estudo = Counter(uid for (uid,) in db.query(OrthancReference.study_instance_uid).filter(
        OrthancReference.study_instance_uid.isnot(None)).all())
    estudos = [uid for uid, n in por_estudo.items() if n > 20]
    print(f"Estudos com mais de 20 imagens no Radix: {len(estudos)}")
    for k, estudo_uid in enumerate(estudos, 1):
        print("\n" + "=" * 70)
        print(f"ESTUDO {k} (final do UID ...{estudo_uid[-12:]}) - registros no Radix: {por_estudo[estudo_uid]}")
        achados = cliente.post(f"{BASE}/tools/lookup", content=estudo_uid).json()
        ids = [a["ID"] for a in achados if a.get("Type") == "Study"]
        if not ids:
            print("  !! estudo NAO encontrado no Orthanc")
            continue
        series = get(f"/studies/{ids[0]}/series", params={"expand": ""})
        refs = db.query(OrthancReference.series_instance_uid, OrthancReference.ativo).filter(
            OrthancReference.study_instance_uid == estudo_uid).all()
        no_radix = Counter((s, bool(a)) for s, a in refs)
        for s in sorted(series, key=lambda x: int(x.get("MainDicomTags", {}).get("SeriesNumber") or 0)):
            mdt = s.get("MainDicomTags", {})
            uid_dicom = mdt.get("SeriesInstanceUID", "")
            inst = s.get("Instances", [])
            print(f"\n  SERIE nº {mdt.get('SeriesNumber', '?')} · {mdt.get('Modality', '?')} · {len(inst)} cortes"
                  f" · descricao: {mdt.get('SeriesDescription', '-')[:40]}")
            print(f"    UID DICOM ...{uid_dicom[-12:]} · ID interno Orthanc {s['ID'][:12]}...")
            ativos = no_radix.get((s["ID"], True), 0) + no_radix.get((uid_dicom, True), 0)
            inativos = no_radix.get((s["ID"], False), 0) + no_radix.get((uid_dicom, False), 0)
            print(f"    registros no Radix: {ativos} ativos, {inativos} inativos"
                  f" (gravados pelo ID interno: {no_radix.get((s['ID'], True), 0) + no_radix.get((s['ID'], False), 0)})")
            if not inst:
                continue
            try:
                ordem = get(f"/series/{s['ID']}/ordered-slices").get("Dicom", [])
            except Exception:  # noqa: BLE001
                ordem = []
            primeiro = ordem[0].split("/")[-2] if ordem else inst[0]
            tags = get(f"/instances/{primeiro}/tags", params={"simplify": ""})
            for t in TAGS:
                if t in tags:
                    print(f"    {t}: {tags[t]}")
            for t in ("PixelSpacing", "ImagerPixelSpacing", "SliceThickness"):
                if t not in tags:
                    print(f"    {t}: (AUSENTE)")
            if len(ordem) >= 2:
                p1, p2 = posicao(ordem[0].split("/")[-2]), posicao(ordem[1].split("/")[-2])
                if p1 and p2:
                    d = sum((a - b) ** 2 for a, b in zip(p1, p2)) ** 0.5
                    print(f"    distancia entre os 2 primeiros cortes (ImagePositionPatient): {d:.3f} mm")
                else:
                    print("    ImagePositionPatient: (AUSENTE em algum dos 2 primeiros cortes)")
    print("\nFim do diagnostico (nada foi alterado).")
finally:
    db.close()
