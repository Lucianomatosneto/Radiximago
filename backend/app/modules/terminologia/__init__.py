"""
Terminologias de referencia do Radix Imago (06/12/2026 - DeCS 2026, fase F1).

Camada de REFERENCIA, somente leitura: guarda uma edicao oficial de uma
terminologia (hoje, o DeCS 2026 da BIREME/OPAS/OMS, licenca BIR-DIR-317/26)
exatamente como veio, so limpa. A curadoria do Radix NUNCA altera estes
dados: as decisoes do curador ficam nas tabelas do vocabulario do Radix
(fase F3). Ver docs/TERMINOLOGIAS.md.

Modulos:
- leitor_decs: le o XML do DeCS (sem banco; usado pela simulacao e pela carga);
- modelo: tabelas do esquema "terminologia" no PostgreSQL;
- importacao: simulacao (sem gravar), carga (--aplicar) e ativacao da edicao.
"""
