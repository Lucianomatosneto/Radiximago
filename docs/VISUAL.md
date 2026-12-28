# Visual do Rádix Imago — padrão "vidro" (Glass)

Pedido de 05/12/2026: usar em todo o Rádix o padrão do "Glass Sidebar"
(menu com seções, busca, item ativo em cápsula, contadores e trilho de
ícones recolhido). O trabalho foi dividido em três etapas:

| Etapa | O que muda | Situação |
|---|---|---|
| 1 | Menu lateral | feita |
| 2 | Barra do topo e fundo | feita |
| 3 | Cartões, botões e painéis das telas | feita |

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

## Etapa 2 — barra do topo e fundo

- **Barra do topo** (`Topbar.tsx`): flutua arredondada, em vidro, com
  espaço em volta, alinhada ao menu lateral. Quando a tela pede, continua
  presa no topo ao rolar (`fixa`).
- **Sem o logo azul** (pedido de 05/12/2026): a marca já está no menu
  lateral, e é ela que leva à página inicial do perfil, tanto no menu
  aberto quanto no recolhido. No lugar do logo, a barra mostra o nome da
  tela atual, por exemplo "Banco de imagens" ou "Grupos" (função
  `telaDaRota` em `lib/navegacao.ts`).
- **Botões da barra** (tema, Ajuda, pessoa): todos viraram cápsulas de
  vidro iguais. A foto ou o ícone do perfil fica num círculo verde-água.
- **Menu da pessoa** (Meu perfil, Sair): painel de vidro arredondado.
- **Trilha de navegação** (Voltar · Início › tela): sem a linha
  divisória; fica solta logo abaixo da barra.
- **Fundo das telas internas** (`FundoMapaMundi.tsx`, modo discreto): duas
  luzes suaves, uma verde-água no canto de cima à esquerda e uma lilás à
  direita, para o vidro ter cor por trás. Ficam bem fracas e nunca
  aparecem atrás da radiografia (o visualizador tem fundo preto próprio).
  As telas de entrada e o login não mudam.

## Etapa 3 — cartões, botões e painéis das telas

Feita por **regras centrais** no fim de `frontend/src/app/globals.css`
(bloco "PADRAO VIDRO NAS TELAS"), sem editar tela por tela. As regras
valem para tudo dentro de `<main>`, ou seja, as telas internas, e mudam
só a aparência:

1. **Botões com borda**: viram cápsula, como os itens do menu.
2. **Botão principal** (cor da marca): cápsula com brilho suave.
3. **Campos** (texto, número, data, lista, área de texto): cantos macios,
   fundo de vidro e anel verde-água ao focar. As telas que têm cores
   próprias nos campos, como a Busca avançada, continuam com elas.
4. **Painéis e cartões** (caixas arredondadas com borda): borda de vidro,
   brilho no alto, sombra suave e cantos mais redondos.
5. **Tabelas**: cabeçalho em faixa de vidro e linha destacada ao passar o
   mouse.

**Ficam de fora:**
- a Estação de trabalho (`[data-estacao]`), que mantém o visual de
  visualizador;
- a borda de quem já muda de cor ao passar o mouse, para não perder esse
  aviso visual;
- a impressão, que sai sem sombras.

**Como voltar atrás**: basta apagar esse bloco do `globals.css`. Nenhuma
tela depende dele.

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

## Login (RDX-162)

A tela de login é escura nos dois temas. O grupo `.tela-login`, em `globals.css`, repete as cores do modo escuro; sem isso, campos e links vinham do tema claro.
No celular e no tablet o globo passa por trás dos textos, e por isso eles têm um fundo escuro próprio (`fundoNoCelular`).
O contraste é medido nos pontos da tela (`ilegiveisNaFoto`, na bancada): 4,5, ou 3 em texto grande, na entrada, no código, no cadastro do aplicativo e nos códigos de recuperação, fora 5% dos pontos, por causa das estrelas do fundo. O nome RADIX IMAGO, que é degradê, e botão desligado não entram na conta.
