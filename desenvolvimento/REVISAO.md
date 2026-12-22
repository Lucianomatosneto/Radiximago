# Revisão separada

Todo PR é revisado por um agente que não escreveu o código. Ele lê as mudanças reais, não a descrição do autor.

## O que avaliar

Cada item recebe uma frase com o que foi conferido e onde. "Ok" não serve.

| Critério | Pergunta |
|---|---|
| `requisitos` | Faz o que a tarefa pede, e só isso? |
| `arquitetura` | Segue a organização atual? Repete algo que já existe? |
| `seguranca` | Abre acesso, expõe dado ou segredo? Afeta anonimização ou LGPD? |
| `desempenho` | Piora consulta, memória ou tempo de tela? |
| `qualidade` | Está claro e trata os erros? |
| `testes` | O teste falha sem a mudança? Cobre os casos de erro? |
| `regressoes` | O que mais usa este código e pode quebrar? |

**Reprovar** quando houver erro, risco a dados ou segurança, requisito não atendido, ou teste que não prova a mudança. Observações menores entram em `achados` sem reprovar.

O revisor não altera o código. Se nada foi executado, ele diz isso.

## Formato do registro

```json
{
  "pr": 0,
  "sha": "os 40 caracteres do commit revisado",
  "autor": "quem escreveu",
  "revisor": "quem revisou",
  "veredito": "aprovado",
  "criterios": {
    "requisitos": "", "arquitetura": "", "seguranca": "", "desempenho": "",
    "qualidade": "", "testes": "", "regressoes": ""
  },
  "achados": []
}
```
