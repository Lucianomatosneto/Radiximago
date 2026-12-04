"""
ENDERECO DO BANCO COM O DRIVER ESCRITO (04/12/2026, SQLAlchemy 2.1).

A partir da 2.1, "postgresql://" usa o driver psycopg 3 por padrao; o Radix
usa o psycopg2. A configuracao escreve o driver no endereco, para que o .env
de quem ja tem o sistema continue valendo sem mudanca.
"""
from app.core.config import Settings
from app.core.database import engine

BASE = {"JWT_SECRET_KEY": "k" * 40, "ORTHANC_PASSWORD": "x"}


def test_postgresql_sem_driver_vira_psycopg2():
    s = Settings(DATABASE_URL="postgresql://u:s@radix-postgres:5432/radix_imago", **BASE)
    assert s.DATABASE_URL == "postgresql+psycopg2://u:s@radix-postgres:5432/radix_imago"


def test_endereco_com_driver_escrito_fica_como_esta():
    for url in ("postgresql+psycopg2://u@h/b", "postgresql+psycopg://u@h/b", "sqlite:///x.db"):
        assert Settings(DATABASE_URL=url, **BASE).DATABASE_URL == url


def test_o_motor_do_sistema_usa_o_psycopg2():
    assert engine.dialect.driver == "psycopg2"
