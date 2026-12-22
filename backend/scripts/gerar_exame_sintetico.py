"""
Gera o EXAME SINTÉTICO de tomografia (WORKSTATION-2, teste de aceite nº 1) como
arquivos DICOM numa pasta, para carregar no Orthanc LOCAL e validar as telas no
navegador (numeração dos cortes, volume, "não calibrado" etc.).

NÃO envia nada a produção e não mexe em dados reais. Só escreve arquivos.

Uso (a partir de backend/):
    python -m scripts.gerar_exame_sintetico [pasta]

Depois, suba os .dcm no seu Orthanc local — pela tela do Orthanc (botão
"Upload") ou por linha de comando, por exemplo:
    for f in <pasta>/*.dcm; do \\
      curl -s -u <usuario>:<senha> -X POST <ORTHANC_URL>/instances \\
        --data-binary @"$f" -H "Content-Type: application/dicom" >/dev/null; done

Há duas variantes:
  - <pasta>/calibrado/        exame normal (com tamanho de pixel);
  - <pasta>/escala_errada/    SEM tamanho de pixel -> o app deve marcar as
                              medidas como "não calibrado".
"""

import os
import sys

from tests.exame_sintetico import CILINDRO, ESFERA, salvar_dicom


def main() -> None:
    base = sys.argv[1] if len(sys.argv) > 1 else "exame_sintetico"
    calibrado = os.path.join(base, "calibrado")
    errada = os.path.join(base, "escala_errada")
    n1 = salvar_dicom(calibrado, com_escala=True)
    n2 = salvar_dicom(errada, com_escala=False)
    print(f"Exame sintético gerado em: {os.path.abspath(base)}")
    print(f"  calibrado/      {len(n1)} cortes (com tamanho de pixel)")
    print(f"  escala_errada/  {len(n2)} cortes (sem tamanho de pixel)")
    print()
    print("Objetos de volume conhecido (para conferir as medidas):")
    print(f"  esfera:   raio {ESFERA.raio:.0f} mm, {ESFERA.hu:.0f} HU, "
          f"volume ≈ {ESFERA.volume_mm3:.1f} mm³ ({ESFERA.volume_mm3 / 1000:.3f} cm³)")
    print(f"  cilindro: raio {CILINDRO.raio:.0f} mm, altura "
          f"{CILINDRO.z1 - CILINDRO.z0:.0f} mm, {CILINDRO.hu:.0f} HU, "
          f"volume ≈ {CILINDRO.volume_mm3:.1f} mm³ ({CILINDRO.volume_mm3 / 1000:.3f} cm³)")


if __name__ == "__main__":
    main()
