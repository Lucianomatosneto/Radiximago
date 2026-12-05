# Idiomas do Rádix Imago

Atualizado em 05/12/2026 (Documento Mestre, Parte 9).

## O que existe

O Rádix Imago funciona em **português (padrão), inglês e espanhol**.

| Item | Como funciona |
|---|---|
| Escolha do idioma | 1) o que a pessoa escolheu no seletor PT/EN/ES (cookie `idioma`, 1 ano); 2) o idioma do navegador (`Accept-Language`); 3) português. Não usa localização por IP. |
| Textos das telas | `frontend/messages/pt.json`, `en.json`, `es.json` — mesmas chaves. |
| Texto novo sem tradução | Aparece em português no lugar (mesclagem em `frontend/src/i18n/request.ts`), a tela não quebra. |
| Datas e números | `frontend/src/lib/idioma.ts` (`pt-BR`, `en-US`, `es-ES`). |
| Letras de orientação (Estação) | Português: D/E/A/P/S/I. Inglês e espanhol: R/L/A/P/S/I (padrão DICOM). |
| Testes | `auditoria/ferramentas/frontend-testes/telas/i18n.test.tsx`: chaves iguais ao português, mesmas variáveis em cada texto, seletor com ES e reserva em português. |

## Limites conhecidos (registrar na dissertação)

1. **Comandos de voz** da curadoria continuam em português: o reconhecimento
   (Whisper local + regras) foi feito para frases em português. A tela em
   espanhol explica isso e mostra os comandos em português.
2. **Textos livres** escritos pelo curador (descrição didática, achados
   detalhados, observações) ficam no idioma em que foram escritos. Traduzir
   exige campos por idioma revisados pelo curador (decisão pendente).
3. **Vocabulário controlado (DeCS)**: os termos aparecem em português;
   o DeCS tem versões em inglês e espanhol, a serem ligadas na importação
   licenciada da BIREME.
4. **Central de Ajuda** (`lib/ajuda/conteudoEs.ts`) e **nomes das ações da
   Auditoria** (`lib/acoesAuditoria.ts`, parte em espanhol) também estão em espanhol. Ao
   criar um tópico ou uma ação nova, acrescente a versão em espanhol; o
   teste `ajuda-conteudo.test.tsx` avisa se faltar (e a tela mostra o
   português no lugar).

## Como acrescentar outro idioma

Ver o comentário no topo de `frontend/src/i18n/config.ts`.
