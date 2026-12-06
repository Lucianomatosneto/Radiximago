from logging.config import fileConfig
from sqlalchemy import engine_from_config
from sqlalchemy import pool
from alembic import context
from app.core.database import Base
from app.modules.users import User
from app.modules.orthanc_references import OrthancReference
from app.modules.curations import Curation, CurationHistory, CurationReview
from app.modules.audit_logs import AuditLog
from app.modules.achados import Achado, ErroTecnico
from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia  # noqa: F401
from app.modules.pasta import PastaItem  # noqa: F401
from app.modules.convites import ConviteCadastro  # noqa: F401
from app.modules.momentos import MelhorMomento  # noqa: F401
from app.modules.aulas import RoteiroAula, RoteiroAulaGrupo  # noqa: F401
from app.modules.instituicoes import IndicacaoAdministrador, Instituicao, PedidoInstituicao  # noqa: F401
from app.modules.desafio import ConsentimentoPesquisa, ResultadoDesafio  # noqa: F401
from app.modules.dados_paciente import DadosPacienteEnvio  # noqa: F401
from app.modules.terminologia import modelo as _terminologia  # noqa: F401  (esquema terminologia - DeCS)
from app.modules.vocabulario_ligacao import VocabularioMapeamento  # noqa: F401  (ligacoes ao DeCS - F3)

from app.core.config import settings

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Endereco e senha do banco vem do .env (DATABASE_URL), o mesmo usado pelo
# backend - nunca do alembic.ini, que vai para o Git (OWASP ASVS 13.3.1).
# "%" e duplicado porque o configparser do alembic trata "%" como especial
# (senhas com caracteres codificados, ex.: %40, quebrariam sem isso).
config.set_main_option("sqlalchemy.url", settings.DATABASE_URL.replace("%", "%%"))

target_metadata = Base.metadata

def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()

def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata
        )
        with context.begin_transaction():
            context.run_migrations()

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()