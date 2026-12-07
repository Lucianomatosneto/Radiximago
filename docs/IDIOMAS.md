# Idiomas do Rádix Imago

Atualizado em 07/12/2026 (integração DeCS, fase F5b: francês como idioma completo do site).

## O que existe

O Rádix Imago funciona em **português (padrão), inglês, espanhol e francês**.

| Item | Como funciona |
|---|---|
| Escolha do idioma | 1) o que a pessoa escolheu no seletor PT/EN/ES/FR (cookie `idioma`, 1 ano); 2) o idioma do navegador (`Accept-Language`); 3) português. Não usa localização por IP. |
| Textos das telas | `frontend/messages/pt.json`, `en.json`, `es.json`, `fr.json` — mesmas chaves. |
| Texto novo sem tradução | Aparece em português no lugar (mesclagem em `frontend/src/i18n/request.ts`), a tela não quebra. |
| Datas e números | `frontend/src/lib/idioma.ts` (`pt-BR`, `en-US`, `es-ES`, `fr-FR`). |
| Letras de orientação (Estação) | Português: D/E/A/P/S/I. Inglês, espanhol e francês: R/L/A/P/S/I (padrão DICOM). |
| Testes | `auditoria/ferramentas/frontend-testes/telas/i18n.test.tsx`: chaves iguais ao português, mesmas variáveis em cada texto, seletor com ES e FR e reserva em português (as mesmas conferências para o espanhol e o francês). |

## Limites conhecidos (registrar na dissertação)

1. **Comandos de voz** da curadoria continuam em português: o reconhecimento
   (Whisper local + regras) foi feito para frases em português. As telas em
   espanhol e francês explicam isso e mostram os comandos em português.
2. **Textos livres** escritos pelo curador (descrição didática, achados
   detalhados, observações) ficam no idioma em que foram escritos. Traduzir
   exige campos por idioma revisados pelo curador (decisão pendente).
3. **Vocabulário controlado (DeCS)**: o DeCS 2026 (licença BIREME) foi
   importado com inglês, espanhol, português e francês (fases F1–F4); a busca
   multilíngue já usa esses rótulos. A exibição dos termos no idioma da tela
   depende das telas da fase F5 (em revisão).
4. **Central de Ajuda** (`lib/ajuda/conteudoEs.ts` e `conteudoFr.ts`) e
   **nomes das ações da Auditoria** (`lib/acoesAuditoria.ts`, partes em
   espanhol e francês) também estão traduzidos. Ao criar um tópico ou uma
   ação nova, acrescente as versões em espanhol e francês; o teste
   `ajuda-conteudo.test.tsx` avisa se faltar (e a tela mostra o português
   no lugar).
5. **Revisão do francês**: a tradução (07/12/2026) foi feita por IA a partir
   do inglês e do espanhol, com conferência automática de chaves, variáveis e
   formato ICU. Precisa de leitura por um falante nativo antes de uso público
   (registrar como limitação na dissertação).

## Como acrescentar outro idioma

Ver o comentário no topo de `frontend/src/i18n/config.ts`.
