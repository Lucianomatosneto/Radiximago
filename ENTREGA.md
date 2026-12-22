# ENTREGA — Pacote WORKSTATION-2 (sessão 1) — 22/12/2026

Luciano, aqui está o que foi feito de forma autônoma neste pacote. **Nada foi
publicado em produção** (regra do pacote). Tudo está isolado no ramo
`workstation-2` para você decidir **MANTER** ou **REVERTER**.

## Isolamento
- Ramo: `workstation-2` (a partir de `redesign-ui`).
- Base para REVERTER: commit **df1f23aa** (= `origin/redesign-ui` no início).
- Marca local: `antes-workstation-2` (não subiu ao remoto por restrição de tags; use o commit acima).
- Um commit por item; testes rodando; TypeScript sem erros.

## O que ficou PRONTO (corrigido, com teste, verificado)

### N1-01 — pintura some ao reabrir o exame  ⚠️ (era o mais grave: perda de dado)
A ficha com pintura pessoal não é mais apagada quando o exame é "solto" sem
salvar. Causa confirmada: ao soltar uma ficha ainda não salva, ela era apagada,
e o banco apagava em cascata as pinturas pessoais ligadas a ela. Agora há uma
guarda: se existe pintura pessoal, a ficha não é apagada.
- Arquivo: `backend/app/modules/curation/ficha.py`
- Teste novo: `backend/tests/test_curadoria_reserva_salvo_em.py` (10/10 passam)

### N2-05 — propagar sem estrutura ativa não dava retorno
Antes, clicar em "Propagar ±2 cortes" (na TC) sem nenhuma estrutura selecionada
não fazia nada e o botão ficava apagado, sem explicação. Agora o botão é
clicável e o clique mostra o aviso: "Selecione a estrutura que você quer
propagar…".
- Arquivos: `PintorSegmentacao.tsx` + chave `propagar.faltaEstrutura` (pt/en/es/fr)
- Teste novo: `pintor-segmentacao.test.tsx` → "N2-05"

### N2-10 — "Apagar todas" e o medo de perder pinturas
Investigado a fundo: "Apagar todas" apaga só medidas/anotações do visor; as
**pinturas e estruturas são máscaras guardadas no servidor, não anotações — e
nunca foram afetadas** por esse botão. Para tirar a dúvida do usuário, o botão
agora tem um aviso (tooltip): "Apaga só as medidas… As pinturas e estruturas
não são afetadas." Nenhuma mudança de comportamento.
- Arquivos: `EstacaoTrabalho.tsx` + chave `apagarTodasDica` (pt/en/es/fr)

## O que ficou em PENDENCIAS.md (precisa de você ou do navegador)

Itens cujo "certo" só dá para confirmar vendo a tela renderizada (Cornerstone /
3D) com um exame sintético, ou que dependem de uma decisão sua:
- **N1-02** imagem esticada ~4× após Panorâmica→2×2 (render)
- **N1-03** rótulo "Coronal" sobre axial no carregamento (o conserto limpo
  conflita com o harness de teste; proposta registrada)
- **N1-04** marca "não calibrado" em mm/mm²/mm³ e STL em todas as telas
  (precisa fiar o estado de calibração até cada ponto de exibição, senão
  corre-se o risco de marcar errado uma medida já calibrada — plano registrado)
- **N2-01/02/03** molduras pretas, desfazer da seta, ferramentas da barra (render)
- **N2-10** confirmar se a intenção é também NÃO limpar as crosshairs (seria
  mudança de comportamento + ajuste de teste)

## O que NÃO foi iniciado (e por quê)

Os demais itens da Etapa 1 (N2-04 qualidade da propagação/Dice, N2-06 numeração
dos cortes, N2-07 a N2-13, acabamento), a **Etapa 2** (nova organização de tela
atrás da chave `workstation_v2`) e a **Etapa 3** (recursos R-01..R-17) não foram
feitos nesta sessão: eles precisam do **critério de aceite exato** de cada item
(o texto detalhado do WORKSTATION-2.md) e, na maioria, de **validação visual no
navegador com um exame sintético carregado** — nenhum dos dois estava
disponível para fazer de forma autônoma e segura aqui. Preferi parar do que
"adivinhar" regra (ex.: numeração de corte, reconstrução padrão) e arriscar
comportamento errado.

## Como validar localmente (sem tocar em produção)
1. `git checkout workstation-2`
2. Backend: aplicar migrações e rodar `pytest tests/test_curadoria_reserva_salvo_em.py`.
3. Frontend: `tsc` + os testes do visor e do pintor passam.
4. Subir o ambiente local e abrir um exame sintético para ver N2-05 e N2-10 na tela.

## MANTER ou REVERTER
- **MANTER**: mesclar `workstation-2` em `redesign-ui` (as 3 correções são
  pequenas e isoladas; N1-01 é a que mais importa).
- **REVERTER**: não mesclar; `redesign-ui` continua exatamente em `df1f23aa`.
  Nada em produção foi tocado de qualquer forma.

Diga **MANTER** ou **REVERTER** quando decidir. Se quiser, me passe o texto
detalhado dos itens que faltam (N2-06 em diante) e eu sigo com eles.
