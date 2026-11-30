# Avaliação local: tudo ligado no computador (30/11/2026)

Pedido do Luciano: *"preciso ter tudo ativado enquanto está localhost, vamos testar. O Radix só estará disponível para usuários depois de validado tudo, mas precisamos ter as funções inseridas para eu avaliar e depois, se precisarmos desligar, desligamos."*

## O que já funciona sem mudar nada

Na instalação local (`ENVIRONMENT=development`) já ficam ligados:
- curadoria, inclusive por voz;
- tomografia, reconstruções e MPR;
- grupos, compartilhamento e marcações locais;
- dados do paciente no envio do estudante (sem chave própria, usa uma chave derivada só para desenvolvimento);
- auditoria.

## O que precisa ser ligado no `.env` para a avaliação

| Função | Por que vem desligada | Como ligar só no computador | Como desligar |
|---|---|---|---|
| **Guardar os resultados do modo desafio** (para a pesquisa) | São dados de estudantes. Em uso real, só com o TCLE aprovado pelo CEP | `DESAFIO_REGISTRO_ATIVO=true` e `TCLE_PESQUISA_VERSAO=0-teste-local` | Apagar as duas linhas (ou `false`) e reiniciar a API |
| **E-mails** (convites, pranchas, confirmação de cadastro, aprovação de acesso) | Sem servidor de e-mail, o Radix não envia nada | Caixa falsa: `docker compose --profile avaliacao up -d` e `SMTP_HOST=radix-mailpit`, `SMTP_PORT=1025`, `SMTP_USE_TLS=false`, `SMTP_USER=`, `SMTP_PASSWORD=`. Os e-mails aparecem em http://localhost:8025 e **nada sai do computador** | Voltar o `SMTP_*` anterior e `docker compose stop radix-mailpit` |

Depois de mudar o `.env`: `docker compose up -d radix-api radix-frontend` (para recarregar as configurações).

## Regras de segurança desta avaliação

1. **Versão de teste do TCLE.** O nome da versão precisa conter "teste" (ex.: `0-teste-local`). Com isso:
   - o estudante vê no modo desafio o aviso "TEXTO PROVISÓRIO, SÓ PARA TESTE LOCAL";
   - a tela de resultados avisa que esses dados devem ser apagados;
   - cada resultado fica gravado com essa versão, então dá para separar e apagar tudo o que veio do teste.
2. **Só usuários de demonstração ou de teste.** Nenhum dado real de paciente ou de estudante enquanto não houver CEP, RIPD e Política de Privacidade.
3. **Os resultados aparecem por código.** Em Relatórios, o administrador vê os estudantes como `P-xxxxxxxx` (pseudônimo), nunca pelo nome, e cada consulta vai para a auditoria.
4. **Nada disso vai para o servidor.** O `env-producao.example` continua com tudo desligado. Para usar em produção, é preciso trocar a versão do TCLE pela aprovada (sem "teste").

## Antes da coleta real (checklist)

- Apagar os resultados e consentimentos de teste (versão com "teste").
- Configurar `TCLE_PESQUISA_VERSAO` com a versão aprovada pelo CEP e trocar o texto do termo pelo texto aprovado.
- Desligar a caixa falsa de e-mail e configurar o servidor de e-mail real.

## Como justificar na dissertação

As funções sensíveis são **desligadas por padrão** e só ligam por configuração (*privacy by default*, LGPD art. 46, § 2º). A avaliação local usa uma versão de teste rastreável, e a coleta real só começa com o termo aprovado. Assim, testar não produz dado de pesquisa sem consentimento válido.
