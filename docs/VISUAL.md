# Visual do Rádix Imago — padrão "vidro" (Glass)

Pedido de 05/12/2026: usar em todo o Rádix o padrão do "Glass Sidebar"
(menu com seções, busca, item ativo em cápsula, contadores e trilho de
ícones recolhido). O trabalho foi dividido em três etapas:

| Etapa | O que muda | Situação |
|---|---|---|
| 1 | Menu lateral | feita |
| 2 | Barra do topo e fundo | a fazer |
| 3 | Cartões, botões e painéis das telas | a fazer |

## Etapa 1 — menu lateral (`frontend/src/components/Sidebar.tsx`)

- **Vidro**: o menu é um painel arredondado e "flutuante" (classe
  `.vidro-forte` do `globals.css`), com espaço em volta.
- **Seções com título**: Principal, Minhas imagens, Ensino e colaboração,
  Curadoria e Administração. Cada item tem o campo `secao`; a ordem das
  seções está em `ORDEM_SECOES`. Cada perfil vê só as seções em que tem
  algum item.
- **Busca de telas**: um campo no topo filtra os itens pelo nome.
  **Ctrl+K** (ou **⌘K** no Mac) leva até a busca, abrindo o menu se
  estiver recolhido. **Esc** limpa a busca.
- **Item da tela atual**: aparece numa cápsula com borda e ícone
  verde-água. O mouse só troca a cor de fundo e o item não se mexe
  (assim o clique na borda continua funcionando; pedido A1 de 22/11).
- **Contadores** (convites de grupo, compartilhadas novas, imagens
  recebidas): no menu aberto aparecem como um número verde-água, e no
  recolhido como um ponto no ícone. O leitor de tela ouve o texto
  completo, por exemplo "1 convite".
- **Recolher**: o botão redondo na borda do menu existe em qualquer tela.
  A escolha fica lembrada neste navegador (`localStorage`, chave
  `radix-menu-recolhido`). Em tela estreita (celular), o menu sempre
  começa recolhido.
- **Menu recolhido**: um trilho de ícones redondos, com separadores entre
  as seções. Ao passar o mouse ou focar com o teclado, aparece uma
  etiqueta (pílula) com o nome e o contador. A etiqueta é desenhada fora
  do menu (`createPortal`), para não ser cortada quando a lista rola.
- **Modo claro e escuro**: as bordas e os fundos mudam com o tema (no
  claro, tons de cinza; no escuro, branco translúcido).

### Desempenho

O desfoque do vidro (`backdrop-filter`) custa processamento de vídeo.
Por isso ele fica só nos contêineres grandes (o painel do menu) e não em
cada item. Essa regra vale também para as etapas 2 e 3.

### Testes

Os testes estão em `auditoria/ferramentas/frontend-testes/telas/sidebar.test.tsx`
(33 testes). Eles conferem:

- o que cada perfil vê, na ordem das seções;
- a busca e o atalho Ctrl+K;
- o menu recolhido lembrado;
- a cápsula do item ativo;
- os contadores;
- que toda tradução do menu é usada.
