from sqlalchemy import create_engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker
from app.core.config import settings

CONEXOES_FIXAS, CONEXOES_EXTRAS = 5, 10  # os valores de sempre do SQLAlchemy, agora escritos
CONEXOES_MAXIMAS = CONEXOES_FIXAS + CONEXOES_EXTRAS
engine = create_engine(settings.DATABASE_URL, pool_size=CONEXOES_FIXAS, max_overflow=CONEXOES_EXTRAS)


class SessaoDoRadix(Session):
    def begin(self, nested: bool = False):
        """Antes de abrir um savepoint, grava os registros de auditoria que esperam o commit
        (app/modules/audit_logs.py). Eles sao da transacao de fora: gravados dentro do savepoint,
        sumiriam com ele, sem erro (RDX-246). `begin_nested()` tambem passa por aqui."""
        if nested:
            from app.modules.audit_logs import gravar_auditoria_a_espera  # audit_logs importa este modulo

            gravar_auditoria_a_espera(self)
        return super().begin(nested=nested)


SessionLocal = sessionmaker(class_=SessaoDoRadix, autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def devolver_conexao(db) -> None:
    """Devolve a conexao do banco ANTES de um calculo demorado (BUG-15 do
    relatorio de 06/12/2026). Cada pedido segurava sua conexao enquanto
    montava a tomografia (pode passar de 30 s); com muitos cortes pedidos
    juntos, as 15 conexoes acabavam e os pedidos seguintes caiam com erro
    500. Os dados ja lidos continuam valendo; se o pedido consultar o banco
    de novo, pega outra conexao."""
    db.close()
