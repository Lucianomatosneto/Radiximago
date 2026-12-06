from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from app.core.config import settings

engine = create_engine(settings.DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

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
