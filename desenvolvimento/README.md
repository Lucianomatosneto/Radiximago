# Desenvolvimento coordenado

Como as tarefas do Radix são distribuídas, revisadas e integradas. Nada desta pasta entra no sistema.

## As peças

| Peça | Onde fica |
|---|---|
| Regras | Instruções do Projeto no Claude (a versão em vigor é a que está lá; substituíram a Diretriz de Desenvolvimento Autônomo v1.0) e `CLAUDE.md` |
| Fila de tarefas | Ramo `coordenacao/fila`, um arquivo por tarefa |
| Revisões registradas | Mesmo ramo, um arquivo por PR |
| Ferramenta | `desenvolvimento/fila.py` |
| Critérios da revisão | [`REVISAO.md`](REVISAO.md) |
| Vigia do site (avisa por e-mail quando cai) | `.github/workflows/vigia.yml` e `auditoria/scripts/vigiar_site.py` |
| Workstation: decisões e diagnósticos | [`workstation/README.md`](workstation/README.md) |

## Uma rodada

1. `python desenvolvimento/fila.py proxima` mostra a tarefa livre mais importante.
2. `pegar RDX-000 --quem "nome da sessão"` reserva a tarefa por 6 horas. Só uma fica em desenvolvimento por vez.
3. Criar um ramo a partir de `redesign-ui`, escrever o teste, depois o código.
4. `mover RDX-000 em_testes --nota "..." --quem "nome da sessão"` e abrir o PR.
5. `mover RDX-000 em_revisao --pr 000 --nota "..." --quem "nome da sessão"` e pedir a revisão a um agente que **não escreveu o código**.
6. `revisar revisao.json` registra o resultado. Mudou o código, precisa de nova revisão.
7. `pode-integrar 000` confere as 7 verificações e a revisão desta versão exata. Só integrar se responder "pode integrar".
8. `mover RDX-000 concluida --evidencia "..." --nota "..." --quem "nome da sessão"` e voltar ao passo 1. A última revisão do PR precisa ser uma aprovação. Tarefa sem código usa `--sem-pr "motivo"`.

Tarefa nova nasce em `backlog`; mover para `planejada` quando estiver pronta para alguém pegar.

Depois de 3 tentativas a tarefa não pode mais ser pega: mover para `bloqueada`, explicar o motivo e seguir para outra. Quando ela volta de `bloqueada` para `planejada`, a contagem recomeça.

## Código aberto primeiro

Decisão do Luciano de 01/01/2027. É OBRIGATÓRIO antes de desenvolver função nova ou de refazer um método que não deu certo:

1. Procurar código aberto que resolva o mesmo problema.
2. Anotar o que faz, a licença do código, do modelo e dos dados, se permite uso comercial, a última atualização, o peso no notebook e os riscos.
3. Levar ao Luciano três caminhos, com recomendação: usar pronto, adaptar uma parte ou fazer o nosso. Ele decide; enquanto isso, a rodada segue com outra tarefa.
4. Registrar no PR o que foi achado, a licença e a decisão dele, também quando nada serviu.
5. Se usar: registrar origem, versão e licença na lista de componentes (`docs/sbom`) e dar o crédito exigido.

Não vale para correção pequena de código que já existe. Se a tarefa já traz a decisão dele, seguir a decisão.

## O que sempre espera o Luciano

Tarefas de nível 3: publicar, mexer em dados ou senhas de produção, domínio, visibilidade do repositório e tudo o que não tem volta comprovada. A ferramenta recusa essas tarefas até a autorização dele ser registrada, com as palavras dele, por `autorizar`.

Criar ramos `producaoNNN` também espera autorização: o `scripts/atualizar.ps1` publica sozinho o de número mais alto.

## Cuidado: a fila é pública

Não escrever senha, dado pessoal nem o detalhe de uma falha de segurança aberta. O detalhe vai num documento do Projeto e a tarefa só aponta para ele.

## Limites conhecidos

- A ferramenta orienta quem a usa; ela não impede alguém de integrar pelo GitHub. Quem impede é a proteção de ramo.
- O nome em `--quem` é declarado por quem usa. Ele registra, mas não prova, quem fez a revisão. O mesmo vale para o texto de `autorizar`: a prova é a conversa com o Luciano.
