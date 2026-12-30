"""
Envio de e-mail (SMTP) - usado pelo fluxo de redefinicao de senha.

Se SMTP_HOST nao estiver configurado (.env), o envio real e pulado e o
conteudo (assunto + link) e so registrado no log - permite testar o fluxo
completo em dev sem precisar de credenciais de e-mail reais. Em producao, e
erro (EmailNaoConfigurado): a tela nao pode dizer que enviou. Configurar
SMTP_HOST/SMTP_USER/SMTP_PASSWORD no .env pra envio de verdade.
"""

import logging
from html import escape
import smtplib
import time
from email.mime.application import MIMEApplication
from email.mime.base import MIMEBase
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from app.core.config import settings

logger = logging.getLogger("radix_imago.email")


class EmailNaoConfigurado(smtplib.SMTPException):
    """Em producao, sem servidor de e-mail no .env: nada sai."""


def enviar_email(
    destinatario: str,
    assunto: str,
    corpo_html: str,
    anexo_bytes: Optional[bytes] = None,
    anexo_nome: Optional[str] = None,
    anexos: Optional[list[tuple[bytes, str]]] = None,
) -> None:
    lista_anexos = list(anexos or [])
    if anexo_bytes:
        lista_anexos.append((anexo_bytes, anexo_nome or "imagem.png"))

    if not settings.SMTP_HOST:
        if settings.ENVIRONMENT == "production":
            # o corpo pode ter link com codigo de uso unico (redefinicao de
            # senha, confirmacao): em producao ele NUNCA vai para o registro
            # (OWASP ASVS 16.2.5 - docs/REGISTROS.md)
            logger.error("SMTP_HOST nao configurado em producao - e-mail NAO enviado (assunto=%r).", assunto)
            # RDX-248: quem chamou precisa saber; antes a tela dizia que o e-mail tinha saido
            raise EmailNaoConfigurado("SMTP_HOST nao configurado")
        logger.info(
            "SMTP_HOST nao configurado - e-mail NAO enviado de verdade (so desenvolvimento). "
            "Destinatario=%s Assunto=%r Corpo=%s Anexos=%s",
            destinatario, assunto, corpo_html, [nome for _, nome in lista_anexos],
        )
        return

    mensagem = MIMEMultipart("mixed")
    mensagem["Subject"] = assunto
    mensagem["From"] = settings.SMTP_FROM
    mensagem["To"] = destinatario

    corpo = MIMEMultipart("alternative")
    corpo.attach(MIMEText(corpo_html, "html", "utf-8"))
    mensagem.attach(corpo)

    for conteudo, nome_arquivo in lista_anexos:
        # PDF (prancha) vai como documento; o resto sao imagens (PNG)
        if nome_arquivo.lower().endswith(".pdf"):
            anexo: MIMEBase = MIMEApplication(conteudo, _subtype="pdf")
        else:
            anexo = MIMEImage(conteudo)
        anexo.add_header("Content-Disposition", "attachment", filename=nome_arquivo)
        mensagem.attach(anexo)

    # 01/11/2026 (auditoria do administrador, M4): falha PASSAGEIRA do
    # servidor de e-mail (desconexao, tempo esgotado, "tente mais tarde" 4xx)
    # tenta de novo mais 2 vezes, 1 s e 3 s depois. Senha errada ou endereco
    # recusado (5xx) nao adianta repetir: falha na hora.
    for tentativa, espera in enumerate((*ESPERAS_REENVIO_S, None)):
        try:
            with abrir_conexao_smtp(timeout=15) as servidor:
                if settings.SMTP_USER:
                    servidor.login(settings.SMTP_USER, senha_smtp())
                servidor.sendmail(settings.SMTP_FROM, [destinatario], mensagem.as_string())
            return
        except Exception as erro:  # noqa: BLE001 - decide abaixo se repete
            if espera is None or not erro_passageiro(erro):
                raise
            logger.warning("Envio de e-mail falhou (%s), tentativa %d; tentando de novo.", type(erro).__name__, tentativa + 1)
            time.sleep(espera)


ESPERAS_REENVIO_S = (1, 3)


def erro_passageiro(erro: BaseException) -> bool:
    """Vale tentar de novo? Desconexao/tempo esgotado/4xx sim; senha errada ou 5xx nao."""
    if isinstance(erro, (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError, TimeoutError, ConnectionError)):
        return True
    if isinstance(erro, smtplib.SMTPResponseException):
        return 400 <= erro.smtp_code < 500
    return False


def senha_smtp() -> str:
    """A "senha de app" do Gmail aparece na tela em 4 blocos com espacos
    ("abcd efgh ijkl mnop"); os espacos nao fazem parte dela."""
    return "".join((settings.SMTP_PASSWORD or "").split())


class EmailSemCriptografia(smtplib.SMTPException):
    """A configuracao mandaria e-mail para fora sem criptografia."""


def no_proprio_computador(host: str) -> bool:
    """localhost, ou o nome de um container (sem ponto: nao existe na internet; numero sozinho e um IP disfarcado)."""
    return host in ("127.0.0.1", "::1") or ("." not in host and ":" not in host and not host[:1].isdigit())


def abrir_conexao_smtp(timeout: int = 15) -> smtplib.SMTP:
    """Conecta ao servidor de e-mail.
    - porta 465: conexao ja criptografada desde o inicio (SMTP_SSL) - util
      quando antivirus/firewall do computador interrompe o STARTTLS da 587;
    - outras portas (587): conexao comum + STARTTLS (SMTP_USE_TLS);
    - sem criptografia, so a caixa falsa da avaliacao, no proprio computador
      (docs/AVALIACAO_LOCAL.md). Para fora, a senha e o e-mail iriam abertos."""
    if settings.SMTP_PORT == 465:
        return smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout)
    if not settings.SMTP_USE_TLS:
        if not no_proprio_computador(settings.SMTP_HOST):
            raise EmailSemCriptografia("SMTP_USE_TLS=false so vale para a caixa de teste local. Use SMTP_USE_TLS=true.")
        return smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout)  # NOSONAR(S5332) nao sai do computador
    servidor = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout)  # NOSONAR(S5332) o STARTTLS vem logo abaixo; sem ele, fecha
    try:
        servidor.ehlo()
        servidor.starttls()
        servidor.ehlo()
    except Exception:
        servidor.close()
        raise
    return servidor


def enviar_email_redefinicao_senha(destinatario: str, nome: str, link_reset: str, idioma: str = "pt") -> None:
    if idioma == "en":
        assunto = "Password reset - Radix Imago"
        corpo_html = f"""
        <p>Hello, {escape(nome)}.</p>
        <p>We received a request to reset the password for your Radix Imago account.</p>
        <p><a href="{escape(link_reset, quote=True)}">Click here to set a new password</a></p>
        <p>This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
        """
    else:
        assunto = "Redefinição de senha - Rádix Imago"
        corpo_html = f"""
        <p>Olá, {escape(nome)}.</p>
        <p>Recebemos uma solicitação para redefinir a senha da sua conta no Rádix Imago.</p>
        <p><a href="{escape(link_reset, quote=True)}">Clique aqui para definir uma nova senha</a></p>
        <p>Esse link expira em 1 hora. Se você não solicitou isso, pode ignorar este e-mail.</p>
        """
    enviar_email(destinatario, assunto, corpo_html)


def enviar_email_confirmacao_cadastro(
    destinatario: str, nome: str, link_confirmacao: str, validade_horas: int
) -> None:
    """Primeira etapa do cadastro: prova de que a pessoa e dona do e-mail."""
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Recebemos um pedido de acesso ao Rádix Imago usando este e-mail.</p>
    <p>Para continuar, confirme seu e-mail. Na página que abrir, digite a
    <strong>mesma senha</strong> que você definiu no formulário.</p>
    <p><a href="{escape(link_confirmacao, quote=True)}">Confirmar meu e-mail</a></p>
    <p>O link vale por {validade_horas} horas e só pode ser usado uma vez.</p>
    <p>Se não foi você quem fez esse pedido, ignore este e-mail: sem a
    confirmação, nenhum acesso é liberado.</p>
    """
    enviar_email(destinatario, "Confirme seu e-mail - Rádix Imago", corpo_html)


def enviar_email_cadastro_repetido(destinatario: str, nome: str, ja_tem_conta: bool) -> None:
    """Alguem preencheu o cadastro com um e-mail que ja tem conta, ou pedido em analise. `nome` e o do
    cadastro existente: o que veio no formulario nao entra, porque qualquer pessoa pode te-lo escrito."""
    if ja_tem_conta:
        texto = f"""Este e-mail já tem conta. Para entrar, use a senha que você já tem ou
        <a href="{escape(settings.FRONTEND_URL, quote=True)}/esqueci-senha">peça uma nova</a>. Se não conseguir, fale com o administrador."""
    else:
        texto = "O seu pedido anterior já foi confirmado e está em análise. Não é preciso pedir de novo."
    enviar_email(destinatario, "Cadastro no Rádix Imago", f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Recebemos um pedido de cadastro no Rádix Imago com este e-mail. Nada mudou.</p>
    <p>{texto}</p>
    <p>Se não foi você quem fez esse pedido, ignore este e-mail.</p>
    """)


def enviar_email_solicitacao_recebida(destinatario: str, nome: str) -> None:
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Seu e-mail foi confirmado e sua solicitação de acesso ao Rádix Imago foi
    encaminhada. Um administrador vai revisar o pedido em breve, e você será
    avisado por e-mail quando ele for aprovado.</p>
    """
    enviar_email(destinatario, "Solicitação de acesso recebida - Rádix Imago", corpo_html)


def enviar_email_acesso_aprovado(destinatario: str, nome: str) -> None:
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Sua solicitação de acesso ao Rádix Imago foi aprovada. Você já pode entrar
    usando o e-mail e a senha que definiu na solicitação.</p>
    <p><a href="{escape(settings.FRONTEND_URL, quote=True)}/login">Acessar o Rádix Imago</a></p>
    """
    enviar_email(destinatario, "Acesso aprovado - Rádix Imago", corpo_html)


def enviar_email_imagem_pesquisa(
    destinatario: str, nome: str, descricao: str, anexo_bytes: bytes, anexo_nome: str
) -> None:
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Segue em anexo a imagem que você selecionou na Pesquisa avançada do Rádix Imago.</p>
    <p><strong>{escape(descricao)}</strong></p>
    """
    enviar_email(
        destinatario, "Imagem da Pesquisa - Rádix Imago", corpo_html,
        anexo_bytes=anexo_bytes, anexo_nome=anexo_nome,
    )


def enviar_email_imagens_pesquisa_lote(
    destinatario: str, nome: str, itens: list[tuple[str, bytes, str]]
) -> None:
    """
    Envia varias imagens selecionadas (ex.: em "Minhas imagens") num unico
    e-mail, uma anexada por vez.

    itens: lista de (descricao, anexo_bytes, anexo_nome), uma entrada por
    imagem selecionada. O chamador e responsavel por garantir que nenhuma
    delas seja uma serie com varios cortes (ex.: tomografia) - series nao
    sao enviadas por e-mail, so por download em ZIP.
    """
    linhas_descricao = "".join(f"<li>{escape(descricao)}</li>" for descricao, _, _ in itens)
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Seguem em anexo as {len(itens)} imagens que você selecionou no Rádix Imago.</p>
    <ul>{linhas_descricao}</ul>
    """
    enviar_email(
        destinatario, "Imagens selecionadas - Rádix Imago", corpo_html,
        anexos=[(anexo_bytes, anexo_nome) for _, anexo_bytes, anexo_nome in itens],
    )


def enviar_email_prancha(
    destinatario: str, nome: str, total_imagens: int, total_folhas: int, anexo_pdf: bytes, anexo_nome: str,
    remetente: str | None = None,
    links_volume: list[tuple[str, str]] | None = None,
) -> None:
    """Prancha (folhas com as imagens e as informacoes ao lado) em PDF.

    Para exames volumetricos (tomografia/RM), o volume e grande demais para
    anexo de e-mail; entao vai so a prancha (melhores momentos) em PDF, e o
    volume completo por um LINK protegido (exige login) em `links_volume`.
    """
    de_quem = f"<p>{escape(remetente)} enviou esta prancha para você pelo Rádix Imago.</p>" if remetente else ""
    baixar = ""
    if links_volume:
        itens = "".join(
            f'<li><a href="{escape(url, quote=True)}">{escape(rotulo)}</a></li>'
            for rotulo, url in links_volume
        )
        baixar = (
            "<p>Para baixar o volume completo (tomografia/ressonância) — grande demais "
            "para anexo de e-mail — acesse o link abaixo. É preciso estar logado no Rádix:</p>"
            f"<ul>{itens}</ul>"
        )
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    {de_quem}
    <p>Segue em anexo (PDF) a prancha com {total_imagens} imagem(ns) em {total_folhas} folha(s),
    com as informações da curadoria ao lado de cada imagem.</p>
    {baixar}
    <p>Material de ensino e pesquisa. Imagens anonimizadas. Não destinado a diagnóstico.</p>
    """
    enviar_email(
        destinatario, "Prancha de imagens - Rádix Imago", corpo_html,
        anexo_bytes=anexo_pdf, anexo_nome=anexo_nome,
    )


def enviar_email_link_prancha(destinatario: str, nome: str, remetente: str, total_imagens: int, link: str) -> None:
    """Prancha enviada por OUTRA pessoa (etapa E, 08/11/2026): so o LINK, que
    exige login - a imagem nao vai no e-mail. O recado de quem enviou fica so
    dentro do Radix."""
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>{escape(remetente)} enviou para você uma prancha com {total_imagens} imagem(ns) pelo Rádix Imago.</p>
    <p><a href="{escape(link, quote=True)}">Abrir a prancha no Rádix Imago</a></p>
    <p>Para ver, entre com o seu login. A imagem não vem anexada a este e-mail.</p>
    <p>Material de ensino e pesquisa. Imagens anonimizadas. Não destinado a diagnóstico.</p>
    """
    enviar_email(destinatario, "Prancha recebida - Rádix Imago", corpo_html)


def enviar_email_acesso_rejeitado(destinatario: str, nome: str, motivo: str) -> None:
    corpo_html = f"""
    <p>Olá, {escape(nome)}.</p>
    <p>Sua solicitação de acesso ao Rádix Imago não foi aprovada.</p>
    <p><strong>Motivo:</strong> {escape(motivo)}</p>
    """
    enviar_email(destinatario, "Solicitação de acesso não aprovada - Rádix Imago", corpo_html)
