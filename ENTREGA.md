# ENTREGA — Pacote WORKSTATION-2 (sessões 1 e 2) — 22/12/2026

Luciano, aqui está o que foi feito de forma autônoma neste pacote. **Nada foi
publicado em produção** (regra do pacote). Tudo está isolado no ramo
`workstation-2` para você decidir **MANTER** ou **REVERTER**.

Resumo: **6 itens prontos e testados** (N1-01, N2-05, N2-08, N2-10, N2-11), o
resto triado em `PENDENCIAS.md` com plano. Os itens que faltam dependem do
**exame sintético renderizado no navegador** ou de uma decisão sua.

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

### N2-08 — geometria falhava sem CORS e o painel sumia calado
Duas frentes. **Frontend:** a chamada da geometria da tomografia às vezes falha
por rede/CORS (1 em 5). Antes o painel de lesões sumia sem explicar. Agora ele
**tenta 3 vezes** e, se ainda falhar, mostra um aviso com botão "Tentar de novo".
**Backend:** os erros 500/502/503 eram montados por fora do CORS, então o
navegador via uma "falha opaca" em vez do erro real. Agora esses erros levam o
cabeçalho CORS.
- Arquivos: `LeituraTomografia.tsx` + `erroGeometria` (4 línguas);
  `backend/app/core/cabecalhos.py` (+ `registro_seguranca.py`)
- Testes novos: `tomografia-leitura.test.tsx` → "N2-08" e
  `test_erros_500_explicados.py` → "…leva_cabecalho_cors"

### N2-11 — Esc não fechava a aula
A apresentação da aula só fechava pelo "X", que podia ficar coberto pela ficha de
dentes. Agora **Esc fecha** a apresentação.
- Arquivo: `AulaGuiada.tsx`; teste em `aula-exercicio.test.tsx` → "N2-11"
- (A parte visual do "X coberto pela ficha" depende do z da ficha na página de
  curadoria → ficou em PENDENCIAS, precisa checar no navegador.)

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
- **N2-06** numeração invertida Estação×Pintura (direção oposta das fatias — tem
  de comparar a imagem renderizada; escolher a direção errada pioraria)
- **N2-09** volume com filtro HU lento (cache da série decodificada — mudança de
  desempenho com impacto de memória, precisa medir no stack real)
- **N2-13** reconstrução padrão errada (precisa decisão sua de qual é a "melhor")
- **N2-04** propagação com Dice ≥ 0,90 (meta de algoritmo, precisa do exame sintético)
- **N2-12** tarja da anonimização (sensível, regra 7; visual)
- **N2-10** confirmar se a intenção é também NÃO limpar as crosshairs (seria
  mudança de comportamento + ajuste de teste)

Cada um tem o plano concreto em `PENDENCIAS.md`.

## O que NÃO foi iniciado (e por quê)

A **Etapa 2** (nova organização de tela em 6 modos atrás da chave
`workstation_v2`) e a **Etapa 3** (recursos R-01..R-17) não foram iniciadas:
são entregas grandes, a Etapa 2 é uma reorganização visual que precisa de
validação no navegador, e a Etapa 3 são 17 recursos novos. Fazem sentido como
sessões próprias, depois de você decidir sobre a Etapa 1.

### Habilitador comum
O teste de aceite nº 1 do pacote é **criar um exame sintético** (esferas e
cilindros de tamanho/densidade conhecidos, uma arcada com 4 "dentes" e um exame
com escala errada). Esse exame, carregado no Orthanc local e renderizado no
navegador, é o que destrava a validação de N2-04/06/09/13 e dos itens de render.
É o próximo passo mais útil, e eu posso construí-lo se você quiser.

## Como validar localmente (sem tocar em produção)
1. `git checkout workstation-2`
2. Backend: aplicar migrações e rodar os testes tocados
   (`pytest tests/test_curadoria_reserva_salvo_em.py tests/test_erros_500_explicados.py`).
3. Frontend: `tsc` + os testes do visor, do pintor e da aula passam.
4. Subir o ambiente local e abrir um exame para ver N2-05, N2-08 e N2-11 na tela.

## MANTER ou REVERTER
- **MANTER**: mesclar `workstation-2` em `redesign-ui` (as 6 correções são
  pequenas, isoladas e testadas; N1-01 é a que mais importa).
- **REVERTER**: não mesclar; `redesign-ui` continua exatamente em `df1f23aa`.
  Nada em produção foi tocado de qualquer forma.

Diga **MANTER** ou **REVERTER** quando decidir. Para os itens que faltam, o mais
útil agora é eu construir o exame sintético — é ele que destrava o resto.
