from pathlib import Path
import warnings

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings

# Tamanho minimo da chave do JWT (HS256): 32 bytes = 256 bits (OWASP ASVS
# 11.2.3; RFC 7518 3.2). Gerar com:
#   python -c "import secrets; print(secrets.token_urlsafe(48))"
JWT_CHAVE_MIN_BYTES = 32
# chave do servico de voz (mesmo minimo do whisper/app.py)
WHISPER_CHAVE_MIN_CARACTERES = 32
# chave dos identificadores das imagens anonimizadas (uids_anonimizados.py)
ANONIMIZACAO_CHAVE_MIN_CARACTERES = 32

class Settings(BaseSettings):
    # Banco de dados
    DATABASE_URL: str

    @field_validator("DATABASE_URL")
    @classmethod
    def _driver_explicito(cls, valor: str) -> str:
        # 04/12/2026 (SQLAlchemy 2.1): "postgresql://" passou a usar o driver
        # psycopg 3 por padrao; o Radix usa o psycopg2. Deixar o driver
        # escrito no endereco evita trocar o .env de quem ja tem o sistema.
        if valor.startswith("postgresql://"):
            return "postgresql+psycopg2://" + valor[len("postgresql://"):]
        return valor

    # JWT - Token de autenticação. Sem default: se faltar no .env, a
    # aplicacao falha ao subir em vez de rodar silenciosamente com uma
    # chave conhecida/previsivel (ver Settings.Config abaixo).
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60
    # sessao renovada enquanto o usuario usa o sistema, mas no maximo por
    # este tempo depois do login (ver app/core/sessao.py - OWASP ASVS 3.3.2)
    SESSAO_MAXIMA_HORAS: int = 12

    # Cotas de download do plano Free (20/12/2026, Fluxo de Acesso v6, Secao 3.1).
    # Reiniciam a cada mes (nao acumulam). Configuraveis por .env.
    COTA_FREE_2D_MES: int = 10          # imagens 2D por mes
    COTA_FREE_TCRM_MES1: int = 3        # exames TC/RM no 1o mes
    COTA_FREE_TCRM_DEMAIS: int = 2      # exames TC/RM nos meses seguintes

    # Precos dos planos (20/12/2026, Fluxo de Acesso v6). SO PARA EXIBICAO na
    # tela de assinatura — a cobranca de verdade sera feita pelo Mercado Pago
    # (PR 2). Em reais (BRL). Configuraveis por .env.
    PLANO_PRECO_INDIVIDUAL_MENSAL: float = 29.90       # publico geral, mensal
    PLANO_PRECO_ESTUDANTE_MENSAL_NO_ANUAL: float = 14.90   # estudante institucional (valor/mes, cobrado no anual)
    PLANO_PRECO_ESTUDANTE_ANUAL: float = 178.80        # 14,90 x 12
    # Plano WORKSTATION (21/12/2026): Estacao profissional (paint completo +
    # volumetria). Instituicao parceira paga metade.
    PLANO_PRECO_WORKSTATION_MENSAL: float = 120.00     # profissional, mensal
    PLANO_PRECO_WORKSTATION_PARCEIRA: float = 60.00    # instituicao parceira (50% off)
    PLANO_PRECO_PROMOCIONAL: bool = True               # mostra "preco promocional de lancamento"
    PLANO_CONTATO_INSTITUCIONAL: str = "contato@radiximago.com.br"  # e-mail do informativo institucional

    # Volumetria/subtracao/extracao 3D de estrutura pintada (20/12/2026, C-3).
    # Recurso que TANGENCIA as finalidades futuras (planejamento/fabricacao) da
    # Diretriz Mestra. Fica atras desta CHAVE para poder ser DESABILITADO no Radix
    # ate a hora certa; por ora habilitado SO PARA TESTES. Uso: ensino e pesquisa.
    RECURSO_VOLUMETRIA_ESTRUTURA: bool = True

    # Orthanc - servidor DICOM
    ORTHANC_URL: str = "http://radix-orthanc:8042"
    ORTHANC_USERNAME: str = "admin"
    # Sem default, mesmo motivo do JWT_SECRET_KEY acima: evita subir o
    # sistema com uma senha fixa e conhecida. Corrigido em 31/07/2026 -
    # o valor anterior (hardcoded) ja estava exposto no historico do Git,
    # foi trocado no Orthanc e removido do codigo-fonte.
    ORTHANC_PASSWORD: str
    DICOMWEB_URL: str = "http://radix-orthanc:8042/dicom-web"
    OHIF_BASE_URL: str = "http://localhost:3001"
    # Endereco do OHIF DENTRO da rede do Docker (ex.: http://radix-ohif), so
    # para a tela Integracoes/Painel conferir se o visualizador responde
    # (B2, 01/11/2026). Vazio = a checagem fica so com o navegador.
    OHIF_URL: str = ""
    # Aparelhos de raio X da rede (etapa D, 08/11/2026): o que a tela
    # "Aparelhos da rede" mostra para configurar o aparelho. ORTHANC_AET e o
    # nome DICOM do Radix (o mesmo do Orthanc, ORTHANC__DICOM_AET no
    # docker-compose); DICOM_ENDERECO_SERVIDOR e o IP deste computador na rede
    # (vazio = a tela pede para o administrador conferir).
    # anexos da curadoria (08/11/2026): pasta FORA de /uploads (que e publica);
    # so a API entrega os arquivos, com login. Volume proprio na producao.
    ANEXOS_DIR: str = str(Path(__file__).resolve().parents[2] / "anexos_curadoria")
    ORTHANC_AET: str = "RADIXIMAGO"
    DICOM_PORTA: int = 4242
    DICOM_ENDERECO_SERVIDOR: str = ""
    # Dominio do cookie de login na internet (ex.: ".radiximago.com.br"): as
    # telas (app.), a API (api.) e o visualizador (viewer.) ficam em
    # subdominios diferentes e todos precisam do mesmo login. Vazio = so o
    # proprio endereco (desenvolvimento, tudo em localhost).
    COOKIE_DOMAIN: str = ""
    # servico de transcricao de voz (container radix-whisper, rede interna)
    WHISPER_URL: str = "http://radix-whisper:9000"
    # chave compartilhada com o servico de voz (cabecalho X-Radix-Chave -
    # OWASP ASVS 13.2.1). O MESMO valor vai para o container radix-whisper
    # pelo docker-compose.yml. Gerar com:
    #   python -c "import secrets; print(secrets.token_hex(32))"
    WHISPER_CHAVE: str = ""
    MAX_UPLOAD_SIZE_MB: int = 50
    # FOTO DO NEGATOSCOPIO PELO CELULAR (Fase 1, 10/11/2026 -
    # app/modules/janela_foto.py): tempo para concluir o envio, folga so para
    # a foto terminar de subir em rede lenta, e tamanho maximo da foto.
    FOTO_JANELA_MINUTOS: int = 5
    FOTO_JANELA_TOLERANCIA_SEGUNDOS: int = 30
    FOTO_TAMANHO_MAX_MB: int = 10
    # LOGIN EM DUAS ETAPAS (OWASP ASVS 6.5.5, 12/11/2026): quantos codigos
    # ANTERIORES do aplicativo ainda valem. 0 (padrao) = so o codigo do
    # momento, vale no maximo 30 s, como pede o ASVS. 1 = vale tambem o
    # anterior (ate 60 s), para celular com relogio atrasado. Nunca se aceita
    # o codigo do intervalo seguinte. Valores fora de 0-1 impedem de ligar.
    MFA_TOTP_JANELA: int = 0

    # E-mail (SMTP) - usado pra redefinicao de senha. Se SMTP_HOST ficar
    # vazio (default), o envio real e pulado e o conteudo do e-mail (com o
    # link) e so impresso no log - util em dev/teste sem precisar de
    # credenciais reais. Preencher no .env pra envio de verdade.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "Radix Imago <nao-responda@radiximago.local>"
    SMTP_USE_TLS: bool = True
    FRONTEND_URL: str = "http://localhost:3000"

    # Ambiente
    ENVIRONMENT: str = "development"
    # Intervalo (segundos) da anonimizacao automatica das imagens que chegam
    # do aparelho pela porta 4242 (app/modules/anonimizacao_automatica.py).
    # 0 desliga.
    ANONIMIZACAO_AUTOMATICA_SEGUNDOS: int = 60
    # Chave secreta que calcula os identificadores (UIDs) das imagens
    # anonimizadas (app/modules/uids_anonimizados.py, 18/11/2026): mantem os
    # cortes de uma tomografia no mesmo exame e reconhece arquivo repetido.
    # Gerar UMA VEZ e guardar junto com as copias de seguranca - trocar a
    # chave faz o Radix deixar de reconhecer imagens ja recebidas. Vazia: em
    # desenvolvimento so avisa (UIDs voltam a ser sorteados); em producao o
    # sistema nao liga.
    ANONIMIZACAO_CHAVE_UID: str = ""
    # MODO DESAFIO - RESULTADOS PARA A PESQUISA (24/11/2026, pedido do
    # Luciano: "nao vou rodar ate que consigamos o TCLE"). Duas travas: o
    # registro so liga com DESAFIO_REGISTRO_ATIVO=true E com a versao do TCLE
    # aprovado em TCLE_PESQUISA_VERSAO (ex.: "1.0"), e cada estudante ainda
    # precisa aceitar ESSA versao. Padrao: desligado, sem TCLE.
    DESAFIO_REGISTRO_ATIVO: bool = False
    TCLE_PESQUISA_VERSAO: str = ""

    # Chave dos DADOS DO PACIENTE no envio do estudante (29/11/2026, ponto 14;
    # app/modules/dados_paciente.py): nome, nascimento, prontuario, queixa e
    # o termo de autorizacao ficam CIFRADOS no banco com esta chave. Gerar
    # UMA VEZ e guardar FORA do repositorio e separada do backup comum.
    # Vazia: em desenvolvimento usa uma chave derivada da JWT_SECRET_KEY (com
    # aviso); em producao a funcao fica desligada (503) ate configurar.
    DADOS_PACIENTE_CHAVE: str = ""
    
    @model_validator(mode="after")
    def _janela_do_codigo_valida(self):
        if self.MFA_TOTP_JANELA not in (0, 1):
            raise ValueError("MFA_TOTP_JANELA deve ser 0 (so o codigo do momento) ou 1 (tambem o anterior).")
        return self

    @model_validator(mode="after")
    def _chave_jwt_forte(self):
        """Producao NAO liga com chave curta; em desenvolvimento so avisa (docs/CRIPTOGRAFIA.md)."""
        if len(self.JWT_SECRET_KEY.encode("utf-8")) < JWT_CHAVE_MIN_BYTES:
            mensagem = (
                f"JWT_SECRET_KEY tem menos de {JWT_CHAVE_MIN_BYTES} bytes (256 bits). Gere uma nova com: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
            if self.ENVIRONMENT == "production":
                raise ValueError(mensagem)
            warnings.warn(mensagem, stacklevel=2)
        if len(self.ANONIMIZACAO_CHAVE_UID) < ANONIMIZACAO_CHAVE_MIN_CARACTERES:
            mensagem = (
                f"ANONIMIZACAO_CHAVE_UID ausente ou com menos de {ANONIMIZACAO_CHAVE_MIN_CARACTERES} caracteres: "
                "os cortes de uma tomografia ficarao separados e arquivos repetidos nao serao reconhecidos. "
                'Gere com: python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
            if self.ENVIRONMENT == "production":
                raise ValueError(mensagem)
            warnings.warn(mensagem, stacklevel=2)
        if self.ENVIRONMENT == "production" and len(self.WHISPER_CHAVE) < WHISPER_CHAVE_MIN_CARACTERES:
            raise ValueError(
                f"WHISPER_CHAVE ausente ou com menos de {WHISPER_CHAVE_MIN_CARACTERES} caracteres "
                "(comunicacao com o servico de voz precisa ser autenticada - docs/COMUNICACOES.md)."
            )
        return self

    class Config:
        env_file = ".env"
        case_sensitive = True

# os campos obrigatorios vem das variaveis de ambiente / .env (pydantic-settings),
# por isso o Mypy nao os ve na chamada
settings = Settings()  # type: ignore[call-arg]