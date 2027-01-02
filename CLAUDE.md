# Radix Imago: regras para agentes

Plataforma de ensino e pesquisa com imagens radiológicas anonimizadas. Não é sistema clínico nem de diagnóstico. O responsável é Luciano de Matos Neto, que não é programador: fale com ele em português simples.

## Antes de mexer

- Pegue uma tarefa na fila: [`desenvolvimento/README.md`](desenvolvimento/README.md). Só a conversa coordenadora, ou uma tarefa agendada por ela, desenvolve por conta própria.
- Ramo sempre a partir de `redesign-ui`. Nunca gravar direto nele.
- Testes nunca usam o banco nem as imagens de produção.

## Só com autorização do Luciano

Publicar, criar ramo `producaoNNN`, mexer em dados, senhas ou serviços de produção, domínio, visibilidade do repositório, ou qualquer ação sem volta comprovada.

## Código

- Servidor: FastAPI, SQLAlchemy e Alembic em `backend/`. Migrações só acrescentam.
- Telas: Next.js e TypeScript em `frontend/`. Textos nos 4 idiomas, em `frontend/messages/`.
- Todo defeito corrigido ganha um teste que falha sem a correção.
- Função nova, ou método que não deu certo e vai ser refeito: é OBRIGATÓRIO procurar antes código aberto que resolva e levar a comparação ao Luciano, que decide entre usar pronto, adaptar ou fazer o nosso. O PR registra o que foi achado, a licença e a decisão. Não vale para correção pequena. Passos em [`desenvolvimento/README.md`](desenvolvimento/README.md#código-aberto-primeiro).
- Não usar IA dentro do sistema nesta etapa. Não criar dependência nova do OHIF: o visualizador nativo o está substituindo.

## Testes

- Servidor: `cd backend && pytest -q`, com `DATABASE_URL` de um banco cujo nome contenha "test".
- Telas: `cd auditoria/ferramentas/frontend-testes && npx vitest run`, e `npx tsc --noEmit` em `frontend/`.

## Integrar

Só quando `python desenvolvimento/fila.py pode-integrar N` responder "pode integrar". Não declare teste, revisão ou publicação que não aconteceu.

## Repositório público

Nada de senha, dado pessoal, conteúdo licenciado do DeCS ou detalhe de falha de segurança aberta.
