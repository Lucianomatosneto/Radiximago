window.config = {
    routerBasename: '/',
    showStudyList: true,
    // Nao mostrar a faixa azul "for investigational use only" do OHIF por
    // cima da imagem: o RADIX IMAGO ja exibe o proprio aviso (uso
    // exclusivo para ensino e pesquisa, nao destinado a diagnostico) e a
    // faixa cobria a parte de baixo da radiografia na Curadoria.
    investigationalUseDialog: { option: 'never' },
    // BUG-22/31 (06/12/2026): sem o dialogo em ingles "Track measurements
    // for this series?" - as medidas sao do estudo, nao ha relatorio a seguir
    disableConfirmationPrompts: true,
    // ---------------------------------------------------------------
    // IDENTIDADE VISUAL DO RADIX IMAGO DENTRO DO OHIF
    // Logo do Radix no lugar do logo do OHIF (whiteLabeling e o recurso
    // oficial do OHIF para isso). O tema de cores e aplicado mais abaixo,
    // fora deste objeto, por uma folha de estilo injetada pelo proprio
    // app-config.js (que e carregado no <head> antes do OHIF iniciar).
    // ---------------------------------------------------------------
    whiteLabeling: {
    createLogoComponentFn: function (React) {
    return React.createElement(
    'span',
    { style: { display: 'flex', alignItems: 'center', gap: '10px', color: '#F8FAFC', fontWeight: 700, fontSize: '18px', letterSpacing: '.03em', fontFamily: 'Inter, system-ui, sans-serif' } },
    React.createElement('span', { style: { width: '32px', height: '32px', borderRadius: '8px', background: 'linear-gradient(135deg,#3b82f6,#2563eb)', display: 'grid', placeItems: 'center' } },
    React.createElement('svg', { viewBox: '0 0 24 24', width: 20, height: 20, fill: '#fff' },
    React.createElement('rect', { x: 5, y: 5, width: 14, height: 2.6, rx: 1.3 }),
    React.createElement('rect', { x: 5, y: 9.4, width: 14, height: 2.6, rx: 1.3, opacity: 0.85 }),
    React.createElement('rect', { x: 7, y: 13.8, width: 10, height: 2.6, rx: 1.3, opacity: 0.7 }),
    React.createElement('rect', { x: 10, y: 18, width: 4, height: 2.2, rx: 1.1 }))),
    'RÁDIX IMAGO'
    );
    },
    },
    extensions: [],
    modes: [],
    // Pre-carrega em segundo plano os proximos cortes de uma serie (ex.:
    // tomografia/ressonancia com varios cortes) enquanto o usuario ainda
    // esta olhando o corte atual - sem isso, o OHIF so busca cada corte no
    // instante exato em que o usuario chega nele, o que deixa a navegacao
    // (rolar o mouse pra ver os cortes seguintes) mais lenta/travada.
    studyPrefetcher: {
    enabled: true,
    displaySetsCount: 3,
    maxNumPrefetchRequests: 10,
    order: 'closest'
    },
    dataSources: [
    {
    namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
    sourceName: 'dicomweb',
    configuration: {
    friendlyName: 'Radix Imago - Orthanc',
    name: 'orthanc',
    // MESMA ORIGEM do OHIF (porta 3001): o nginx do OHIF repassa /dicom-web
    // e /wado ao proxy do Orthanc (ohif/radix-dicomweb.conf). Assim o
    // navegador manda o cookie de login do Radix junto e a portaria das
    // imagens decide quem ve o que. (O OHIF 3.9.2 NAO manda cookie para
    // outra porta - withCredentials fica desligado no dicomweb-client.)
    wadoUriRoot: window.location.origin + '/wado',
    qidoRoot: window.location.origin + '/dicom-web',
    wadoRoot: window.location.origin + '/dicom-web',
    qidoSupportsIncludeField: false,
    supportsReject: false,
    imageRendering: 'wadors',
    thumbnailRendering: 'wadors',
    enableStudyLazyLoad: true,
    supportsFuzzyMatching: false,
    supportsWildcard: true,
    staticWado: false,
    singlepart: 'bulkdata,video',
    // SEM senha aqui: este arquivo e entregue a qualquer navegador. A senha
    // do Orthanc fica so no proxy (porta 8042), que antes consulta o login
    // do Radix (ver orthanc/cors-proxy.conf.template). O OHIF v3.9.2 nem
    // lia este campo; ele so expunha a senha (OWASP ASVS 13.3.2).
    }
    }
    ],
    defaultDataSourceName: 'dicomweb'
   }

// ---------------------------------------------------------------------
// TEMA RADIX IMAGO PARA O OHIF
// O OHIF roda em outra origem (porta 3001), entao o CSS do Radix nao
// alcanca o que esta dentro do iframe. Este bloco, que roda no proprio
// OHIF (app-config.js e carregado no <head>), injeta uma folha de estilo
// que troca a paleta azul-marinho padrao do OHIF pela paleta do Radix
// (ardosia + turquesa). So cores/bordas: nenhum comportamento muda, e a
// area da imagem continua preta (padrao para leitura de radiografias).
// ---------------------------------------------------------------------
;(function () {
  var css = [
    'html:root{--background:210 30% 8%;--card:210 28% 12%;--popover:212 26% 15%;--muted:210 28% 12%;--muted-foreground:214 25% 78%;',
    '--primary:172 66% 50%;--highlight:171 77% 64%;--secondary:175 77% 30%;--secondary-foreground:171 60% 85%;',
    '--accent:209 27% 18%;--input:213 22% 22%;--ring:172 66% 50%;--border:212 20% 24%}',
    'body,#root{background:#0E141A!important;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
    // fundos (legado do OHIF)
    '.bg-primary-dark,.hover\\:bg-primary-dark:hover,.bg-bkg-med{background-color:#121A22!important}',
    '.bg-secondary-dark,.hover\\:bg-secondary-dark:hover{background-color:#18212B!important}',
    '.bg-bkg-low{background-color:#0B1116!important}',
    '.bg-indigo-dark{background-color:#1A2530!important}',
    '.bg-secondary-main,.hover\\:bg-secondary-main:hover{background-color:#22303C!important}',
    '.bg-secondary-light,.hover\\:bg-secondary-light:hover,.bg-inputfield-main{background-color:#2A3542!important}',
    '.hover\\:bg-secondary-light\\/60:hover{background-color:rgba(42,53,66,.6)!important}',
    '.bg-primary-main,.hover\\:bg-primary-main:hover{background-color:#0F766E!important}',
    '.bg-primary-light,.hover\\:bg-primary-light:hover,.bg-primary-active{background-color:#2DD4BF!important}',
    // textos
    '.text-primary-light,.hover\\:text-primary-light:hover{color:#5EEAD4!important}',
    '.text-primary-active,.hover\\:text-primary-active:hover,.text-actions-primary{color:#2DD4BF!important}',
    '.text-primary-main{color:#14B8A6!important}',
    '.text-aqua-pale{color:#A9BCCF!important}',
    '.text-secondary-light{color:#94A3B8!important}',
    '.text-common-light{color:#C3CEDB!important}',
    // bordas
    '.border-primary-light,.hover\\:border-primary-light:hover,.border-primary-active{border-color:#2DD4BF!important}',
    '.border-primary-main{border-color:#0F766E!important}',
    '.border-primary-dark,.border-secondary-dark{border-color:#121A22!important}',
    '.border-secondary-light,.hover\\:border-secondary-light:hover,.border-inputfield-main,.border-secondary-main{border-color:#2F3B48!important}',
    '.border-secondary-light\\/60{border-color:rgba(47,59,72,.6)!important}',
    // contorno do viewport ativo: turquesa fino em vez do ciano forte
    '.border-primary-light.border-2,.border-primary-light{box-shadow:none}',
    // barras de rolagem discretas
    '*{scrollbar-color:#2F3B48 transparent}',
    // SETA "<" AO LADO DO RADIX IMAGO (pedido de 27/10/2026): some. Ela
    // levava a lista de estudos do proprio OHIF, que nao e usada no Radix
    // (quem escolhe as imagens e o Radix); o nome RADIX IMAGO fica maior.
    '[data-cy="return-to-work-list"]>svg{display:none!important}',
    '[data-cy="return-to-work-list"]{pointer-events:none!important;cursor:default!important}',
    // CIRCULO NO CANTO SUPERIOR DIREITO DA IMAGEM (pedido de 22/11/2026):
    // o menu de janela/cores do OHIF some; o contraste continua na barra
    '[data-cy="viewport-grid"] .right-viewport-scrollbar.top-\\[4px\\]{display:none!important}',
    // cubo (girar em 3D), camera (captura) e layout: somem (22/11/2026)
    '[data-cy="TrackballRotate"],[data-cy="Capture"],[data-cy="Layout"]{display:none!important}'
  ].join('');
  function aplicar() {
    if (document.getElementById('radix-tema')) return;
    var s = document.createElement('style');
    s.id = 'radix-tema';
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }
  aplicar();
  document.addEventListener('DOMContentLoaded', aplicar);
})();

// ---------------------------------------------------------------------
// SEM A COLUNA "STUDIES" E SEM O "LAYOUT" DO OHIF
// 22/11/2026 (video das telas): vale SEMPRE, mesmo sem parametro no
// endereco ("Abrir no visualizador" de Minhas imagens abre o OHIF direto).
// Tambem somem o cubo (TrackballRotate) e a camera (Capture). Quem escolhe
// as imagens e o layout e o Radix.
// Com radixRecolherEstudos=1 na URL (Curadoria e visualizador do Radix), a
// coluna "Studies" da esquerda do OHIF SOME por completo - nem a faixa
// estreita com a seta e a aba "Studies" fica (pedido de 20/10/2026). A
// radiografia ganha essa largura. Quem escolhe as imagens e o Radix.
// Com radixTeclaR=1 (visualizador do Radix, que tem o proprio seletor de
// layout), o botao "Layout" do OHIF tambem some - um seletor so na tela.
// So esconde (display:none): nada e apagado nem muda no OHIF fora do Radix.
// ---------------------------------------------------------------------
;(function () {
  var semEstudos = true;
  var semLayout = true;

  // a coluna da esquerda inteira: sobe do botao da seta ate o bloco que fica
  // AO LADO da area de imagens (o pai dele ja contem a area de imagens)
  function esconderEstudos() {
    var botao = document.querySelector('[data-cy="side-panel-header-left"]');
    var grade = document.querySelector('[data-cy="viewport-grid"]');
    if (!botao || !grade) return false;
    var bloco = botao;
    while (bloco.parentElement && !bloco.parentElement.contains(grade)) bloco = bloco.parentElement;
    if (!bloco.parentElement || bloco === document.body || bloco.contains(grade)) return false;
    if (bloco.style.display !== 'none') bloco.style.setProperty('display', 'none', 'important');
    return true;
  }

  // um botao da barra de ferramentas e o invólucro dele
  function esconderBotao(nome) {
    var botao = document.querySelector('[data-cy="' + nome + '"]');
    if (!botao) return false;
    var alvo = botao;
    // sobe enquanto o pai so tiver este botao dentro (tooltip, moldura...)
    for (var i = 0; i < 4 && alvo.parentElement && alvo.parentElement.children.length === 1; i++) alvo = alvo.parentElement;
    if (alvo.style.display !== 'none') alvo.style.setProperty('display', 'none', 'important');
    return true;
  }
  function esconderLayout() {
    esconderBotao('Layout');
    esconderBotao('TrackballRotate');
    esconderBotao('Capture');
  }

  // o OHIF redesenha a tela algumas vezes ao abrir: confere por ~30 s
  var tentativas = 0;
  var relogio = setInterval(function () {
    tentativas++;
    if (semEstudos) esconderEstudos();
    if (semLayout) esconderLayout();
    if (tentativas > 120) clearInterval(relogio);
  }, 250);
})();

// ---------------------------------------------------------------------
// VARIAS IMAGENS NA MESMA TELA (layout do "Visualizador de imagens
// selecionadas" do Radix)
// Quando o Radix abre o OHIF com varios estudos na URL e o parametro
// radixGrade=LINHASxCOLUNAS (ex.: radixGrade=1x3), este bloco divide a
// area de imagens do PROPRIO OHIF nessa grade e coloca um estudo em cada
// quadro, na mesma ordem da URL. Resultado: um unico visualizador, com uma
// unica barra de ferramentas, mostrando as imagens lado a lado (como nos
// PACS), em vez de varios visualizadores separados.
// Usa apenas os servicos publicos que o proprio OHIF expoe na janela
// (window.services / window.commandsManager). Sem radixGrade na URL, nada
// muda no comportamento normal do OHIF.
// Ao clicar num quadro, avisa a tela do Radix (janela "mae") qual estudo
// ficou ativo, para os dados da imagem embaixo acompanharem. A mensagem so
// e enviada para a origem do proprio Radix (da configuracao, RADIX_ORIGEM_CONFIAVEL) e
// leva apenas o identificador do estudo (anonimizado) - nenhum dado pessoal.
// ---------------------------------------------------------------------
;(function () {
  var params = new URLSearchParams(window.location.search);
  var grade = /^(\d{1,2})x(\d{1,2})$/.exec(params.get('radixGrade') || '');
  var ordem = (params.get('StudyInstanceUIDs') || '').split(',').filter(Boolean);
  if (!grade || ordem.length < 2) return;
  var linhas = Math.min(+grade[1], 4);
  var colunas = Math.min(+grade[2], 5);
  // endereco das telas do Radix, vindo da CONFIGURACAO (RADIX_ORIGEM_CONFIAVEL,
  // trocado por ohif/gerar-config.sh) - nunca de quem emoldurou o OHIF (ASVS 3.5.5)
  var origemRadix = '__RADIX_ORIGEM_CONFIAVEL__';

  function avisarAtivo(servicos) {
    if (!origemRadix || window.parent === window) return;
    try {
      var estado = servicos.viewportGridService.getState();
      var vp = estado.viewports.get(estado.activeViewportId);
      var dsUid = vp && vp.displaySetInstanceUIDs && vp.displaySetInstanceUIDs[0];
      var ds = dsUid && servicos.displaySetService.getDisplaySetByUID(dsUid);
      if (ds) window.parent.postMessage({ tipo: 'radix-estudo-ativo', estudo: ds.StudyInstanceUID }, origemRadix);
    } catch (e) { /* sem aviso: a tela do Radix continua funcionando */ }
  }

  // CORRECAO (27/10/2026 - "as imagens carregam e logo somem, tela escura"):
  // ao trocar a imagem de um quadro logo depois de dividir a tela, o OHIF
  // 3.9 as vezes fica com a "camera" do quadro anterior (imagem fora de
  // vista = quadro preto) ou mostra a imagem que estava antes no quadro
  // (visto com radiografias coloridas, sem orientacao no DICOM). Quando
  // cada quadro ja tem a sua imagem carregada, recarrega a pilha e
  // recentraliza a camera - mesma imagem, sem alterar nada no arquivo.
  function recarregarQuadros(s, pares, tentativa) {
    setTimeout(function () {
      var cs = s.cornerstoneViewportService;
      var prontos = pares.every(function (p) {
        var vp = cs && cs.getCornerstoneViewport(p.viewportId);
        return vp && vp.getImageIds && vp.getImageIds().length && vp.getImageData && vp.getImageData();
      });
      if (!prontos && tentativa < 40) { recarregarQuadros(s, pares, tentativa + 1); return; }
      pares.forEach(function (p) {
        try {
          var vp = cs.getCornerstoneViewport(p.viewportId);
          if (!vp || !vp.setStack) return;
          var ids = vp.getImageIds();
          if (!ids || !ids.length) return;
          Promise.resolve(vp.setStack(ids, vp.getCurrentImageIdIndex() || 0)).then(function () {
            vp.resetCamera();
            vp.render();
          }).catch(function () { /* quadro ficou como estava */ });
        } catch (e) { /* quadro ficou como estava */ }
      });
    }, tentativa === 0 ? 600 : 250);
  }

  function distribuir() {
    var s = window.services;
    var cmd = window.commandsManager;
    var todos = s.displaySetService.getActiveDisplaySets();
    var escolhidos = ordem.map(function (uid) {
      return todos.find(function (d) { return d.StudyInstanceUID === uid && !d.unsupported; });
    }).filter(Boolean);
    cmd.runCommand('setViewportGridLayout', { numRows: linhas, numCols: colunas });
    setTimeout(function () {
      var ids = Array.from(s.viewportGridService.getState().viewports.keys());
      var pares = ids.slice(0, escolhidos.length).map(function (id, i) {
        return { viewportId: id, displaySetInstanceUIDs: [escolhidos[i].displaySetInstanceUID] };
      });
      if (pares.length) {
        s.viewportGridService.setDisplaySetsForViewports(pares);
        recarregarQuadros(s, pares, 0);
      }
      // mais espaco para as imagens: recolhe a coluna "Studies" da esquerda
      // (so clica se a coluna estiver aberta - o mesmo botao abre e fecha)
      var recolher = document.querySelector('[data-cy="side-panel-header-left"]');
      if (recolher && document.querySelector('[data-cy="studyBrowser-panel"]')) recolher.click();
      // o reprodutor de "cine" (play/FPS) nao faz sentido para radiografias
      // de uma imagem so e cobriria parte de cada quadro
      try { if (s.cineService) s.cineService.setIsCineEnabled(false); } catch (e) { /* opcional */ }
    }, 700);
  }

  var tentativas = 0;
  var aplicado = false;
  var relogio = setInterval(function () {
    tentativas++;
    var s = window.services;
    if (!s || !window.commandsManager || !s.displaySetService) { if (tentativas > 120) clearInterval(relogio); return; }
    var carregados = s.displaySetService.getActiveDisplaySets();
    var todosChegaram = ordem.every(function (uid) {
      return carregados.some(function (d) { return d.StudyInstanceUID === uid; });
    });
    // espera todos os estudos (ou ~30 s, e usa os que chegaram)
    if (!todosChegaram && tentativas < 120) return;
    if (!carregados.length) return;
    clearInterval(relogio);
    // pequena folga para o protocolo de exibicao padrao do OHIF terminar
    // antes de reorganizar a grade (senao ele desfaz a nossa)
    setTimeout(function () {
      if (aplicado) return;
      aplicado = true;
      distribuir();
      s.viewportGridService.subscribe(s.viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED, function () { avisarAtivo(s); });
    }, 800);
  }, 250);
})();

// ---------------------------------------------------------------------
// MARCACOES DO CURADOR DESENHADAS DENTRO DO PROPRIO OHIF
// A tela do Radix manda (postMessage) as marcacoes de cada estudo e quais
// devem aparecer. Este bloco desenha as formas (oval, retangulo, seta) por
// cima da imagem, DENTRO do visualizador: a imagem continua exatamente a
// mesma (mesmo tamanho, brilho, zoom) - a unica diferenca sao as formas, que
// acompanham o zoom e o arraste que a pessoa fizer no OHIF.
// As coordenadas das marcacoes sao relativas (0 a 1) a largura/altura da
// imagem; aqui elas sao convertidas para a posicao na tela usando as
// funcoes do proprio motor de imagens do OHIF (cornerstone).
// So aceita mensagens da origem do Radix (da configuracao, RADIX_ORIGEM_CONFIAVEL).
// ---------------------------------------------------------------------
// Estilo (igual as telas do Radix e aos arquivos baixados/impressos):
//  - cor por tipo de achado (paleta Okabe & Ito, para daltonicos);
//  - contorno com "halo" (borda escura fina), sem veu branco por cima;
//  - numero FORA da forma, ligado a ela por uma linha-guia.
// Interacao ("foco + contexto"):
//  - mouse sobre a forma ou o numero: ela fica mais forte, vai para a
//    frente e as outras ficam esmaecidas; abre a descricao dela;
//  - clique: isola a marcacao (so ela aparece); clique de novo ou Esc: todas;
//  - a tela do Radix tambem pode destacar (mouse na linha "Marcação N" da
//    descricao), isolar e ligar o "holofote" (escurece o resto da imagem).
;(function () {
  if (window.parent === window) return;
  // endereco das telas do Radix, vindo da CONFIGURACAO (RADIX_ORIGEM_CONFIAVEL,
  // trocado por ohif/gerar-config.sh) - nunca de quem emoldurou o OHIF (ASVS 3.5.5)
  var origemRadix = '__RADIX_ORIGEM_CONFIAVEL__';
  if (!origemRadix) return;

  var NS = 'http://www.w3.org/2000/svg';
  // mesma tabela de frontend/src/lib/marcacoes.ts (CORES_ACHADO)
  var CORES = {
    carie: '#E69F00', lesao_periapical: '#CC79A7', perda_ossea: '#56B4E9', dente_incluso: '#009E73',
    tratamento_endodontico: '#F0E442', erro_tecnico: '#D55E00', normal: '#FFFFFF', outro: '#C3CEDD'
  };
  var HALO = 'rgba(0,0,0,0.6)';
  var estado = { estudos: {}, visiveis: {}, foco: null, holofote: false, isoladas: {} };
  var rodando = false;

  window.addEventListener('message', function (ev) {
    if (ev.origin !== origemRadix) return;
    var d = ev.data;
    if (!d) return;
    if (d.tipo === 'radix-marcacoes') {
      estado.estudos = d.estudos || {};
      estado.visiveis = {};
      (d.visiveis || []).forEach(function (uid) { estado.visiveis[uid] = true; });
      estado.foco = d.foco && typeof d.foco.uid === 'string' ? d.foco : null;
      estado.holofote = !!d.holofote;
      iniciar();
    } else if (d.tipo === 'radix-isolar' && typeof d.uid === 'string' && typeof d.indice === 'number') {
      estado.isoladas[d.uid] = estado.isoladas[d.uid] === d.indice ? null : d.indice;
      iniciar();
    }
    // botoes do Radix ("R" gira, "I" inverte): os mesmos comandos dos atalhos
    // de teclado do proprio OHIF, so na imagem ativa e so na tela (nao grava)
    // (rotateViewportCCW: o Radix desfaz o giro quando a gravacao falha)
    if (d.tipo === 'radix-comando' && (d.comando === 'rotateViewportCW' || d.comando === 'rotateViewportCCW' || d.comando === 'invertViewport')) {
      try {
        if (typeof d.uid === 'string') ativarEstudo(d.uid);
        window.commandsManager.runCommand(d.comando);
      } catch (e) { /* OHIF ainda carregando */ }
    }
    if (typeof d.espacoDireita === 'number' && isFinite(d.espacoDireita)) {
      estado.espacoDireita = Math.max(0, Math.min(d.espacoDireita, window.innerWidth));
      aplicarEspaco(0);
    }
  });

  // deixa ativo o quadro que mostra o estudo pedido (para o "R" de uma
  // imagem girar ESSA imagem quando ha varias lado a lado)
  function ativarEstudo(uid) {
    var sv = window.services;
    var st = sv.viewportGridService.getState();
    st.viewports.forEach(function (vp, id) {
      var dsUid = vp && vp.displaySetInstanceUIDs && vp.displaySetInstanceUIDs[0];
      var ds = dsUid && sv.displaySetService.getDisplaySetByUID(dsUid);
      if (ds && ds.StudyInstanceUID === uid) sv.viewportGridService.setActiveViewportId(id);
    });
  }

  // TECLA "R" (com radixTeclaR=1 na URL - visualizador da Pesquisa): em vez
  // do giro so na tela do proprio OHIF, avisa o Radix, que decide (a
  // curadoria grava o giro na imagem; os demais giram so na tela).
  if (new URLSearchParams(window.location.search).get('radixTeclaR') === '1') {
    window.addEventListener('keydown', function (ev) {
      if ((ev.key !== 'r' && ev.key !== 'R') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var alvo = ev.target;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      // Shift+R = girar para a esquerda (anti-horario)
      try { window.parent.postMessage({ tipo: 'radix-tecla-girar', sentido: ev.shiftKey ? 'anti' : 'horario' }, origemRadix); } catch (e) { /* ignora */ }
    }, true);
  }

  // QUADROS DAS IMAGENS: avisa o Radix onde fica cada quadro de imagem (com
  // a moldura), para o quadro de informacoes do Radix ficar exatamente
  // alinhado com eles (mesma linha de cima e de baixo).
  var ultimosQuadros = '';
  setInterval(function () {
    var grade = document.querySelector('[data-cy="viewport-grid"]');
    if (!grade) return;
    var quadros = [];
    Array.prototype.forEach.call(grade.children, function (f) {
      var r = f.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        quadros.push({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    var texto = JSON.stringify(quadros);
    if (texto === ultimosQuadros) return;
    ultimosQuadros = texto;
    try { window.parent.postMessage({ tipo: 'radix-quadros', quadros: quadros }, origemRadix); } catch (e) { /* ignora */ }
  }, 400);

  // ESPACO A DIREITA (pedido de 20/10/2026): quando o Radix mostra o quadro
  // de informacoes da imagem na metade direita, o OHIF continua com a largura
  // TODA (a barra de ferramentas inteira, de ponta a ponta), e so a area das
  // imagens encolhe para nao ficar escondida atras do quadro. O Radix manda
  // quantos pixels, a partir da borda direita, o quadro ocupa.
  function aplicarEspaco(tentativa) {
    var grade = document.querySelector('[data-cy="viewport-grid"]');
    if (!grade || !grade.parentElement) {
      if (tentativa < 40) setTimeout(function () { aplicarEspaco(tentativa + 1); }, 250);
      return;
    }
    var pai = grade.parentElement;
    var px = estado.espacoDireita || 0;
    var chave = px + 'x' + window.innerWidth;
    if (pai.__radixEspaco === chave) return;
    pai.__radixEspaco = chave;
    pai.style.boxSizing = 'border-box';
    pai.style.paddingRight = '0px';
    if (!px) return;
    var sobra = grade.getBoundingClientRect().right - (window.innerWidth - px);
    pai.style.paddingRight = Math.max(0, Math.round(sobra)) + 'px';
  }
  window.addEventListener('resize', function () { if (estado.espacoDireita) aplicarEspaco(0); });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') estado.isoladas = {};
  }, true);

  // avisa a tela do Radix que esta pronto para receber as marcacoes
  var avisos = 0;
  var avisar = setInterval(function () {
    avisos++;
    if (window.services) {
      try { window.parent.postMessage({ tipo: 'radix-ohif-pronto' }, origemRadix); } catch (e) { /* ignora */ }
    }
    if (avisos > 40) clearInterval(avisar);
  }, 500);

  function el(nome, attrs, pai) {
    var n = document.createElementNS(NS, nome);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (pai) pai.appendChild(n);
    return n;
  }
  // marcacao SUGERIDA pelo revisor da segunda opiniao (pedido do video,
  // 22/11/2026): sempre rosa e tracejada, para nao confundir com as do curador
  var COR_SUGERIDA = '#F472B6';
  function cor(m) {
    if (m && m.sugerida) return COR_SUGERIDA;
    return (m && m.achado && CORES[m.achado]) || '#FFFFFF';
  }

  // ---------- caixinha com a descricao (fora do SVG, que e redesenhado) ----------
  var dica = null;
  function mostrarDica(texto, x, y) {
    if (!dica) {
      dica = document.createElement('div');
      dica.className = 'radix-dica-marcacao';
      dica.setAttribute('role', 'tooltip');
      dica.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;max-width:280px;padding:6px 10px;border-radius:8px;background:rgba(15,23,42,0.95);color:#f8fafc;font:600 13px/1.35 Inter,Arial,sans-serif;border:1px solid #fbbf24;box-shadow:0 6px 18px rgba(0,0,0,0.45);white-space:normal';
      document.body.appendChild(dica);
    }
    dica.textContent = texto;
    dica.style.display = 'block';
    var larg = dica.offsetWidth, alt = dica.offsetHeight;
    var px = x + 14, py = y + 14;
    if (px + larg > window.innerWidth - 4) px = x - larg - 14;
    if (py + alt > window.innerHeight - 4) py = y - alt - 14;
    dica.style.left = Math.max(4, px) + 'px';
    dica.style.top = Math.max(4, py) + 'px';
  }
  function esconderDica() { if (dica) dica.style.display = 'none'; }

  // ---------- geometria (mesma conta de geometriaMarcacao em lib/marcacoes.ts) ----------
  function geometria(m, tela) {
    if (m.tipo === 'seta') {
      var a = tela(m.x1 || 0, m.y1 || 0), b = tela(m.x2 || 0, m.y2 || 0);
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), tam = 13, ab = 28 * Math.PI / 180;
      var p1 = [b[0] - tam * Math.cos(ang - ab), b[1] - tam * Math.sin(ang - ab)];
      var p2 = [b[0] - tam * Math.cos(ang + ab), b[1] - tam * Math.sin(ang + ab)];
      var dx = a[0] - b[0], dy = a[1] - b[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= len; dy /= len;
      return {
        seta: { a: a, b: b }, pontos: [a, b],
        caminho: 'M' + a[0] + ',' + a[1] + ' L' + b[0] + ',' + b[1],
        ponta: 'M' + p1[0] + ',' + p1[1] + ' L' + b[0] + ',' + b[1] + ' L' + p2[0] + ',' + p2[1],
        ancora: a, selo: [a[0] + dx * 18, a[1] + dy * 18], area: len * 10
      };
    }
    var x = m.x || 0, y = m.y || 0, w = m.largura || 0, h = m.altura || 0, pts = [], k;
    // INCLINACAO (27/10/2026): `angulo` (graus, horario) gira a forma em volta
    // do centro, em PIXELS da imagem - a proporcao da imagem vem da propria
    // conversao para a tela (o giro/espelho do OHIF continua valendo)
    var angulo = +m.angulo || 0, cxr = x + w / 2, cyr = y + h / 2, prop = 1;
    if (angulo) {
      var o0 = tela(0, 0), o1 = tela(1, 0), o2 = tela(0, 1);
      var lw = Math.sqrt((o1[0] - o0[0]) * (o1[0] - o0[0]) + (o1[1] - o0[1]) * (o1[1] - o0[1]));
      var lh = Math.sqrt((o2[0] - o0[0]) * (o2[0] - o0[0]) + (o2[1] - o0[1]) * (o2[1] - o0[1]));
      prop = lh ? lw / lh : 1;
    }
    var rad = angulo * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
    function ponto(rx, ry) {
      if (!angulo) return tela(rx, ry);
      var dx = (rx - cxr) * prop, dy = ry - cyr;
      return tela(cxr + (dx * ca - dy * sa) / prop, cyr + dx * sa + dy * ca);
    }
    if (m.tipo === 'oval') {
      for (k = 0; k < 72; k++) {
        var t = (k / 72) * Math.PI * 2;
        pts.push(ponto(x + w / 2 + (w / 2) * Math.cos(t), y + h / 2 + (h / 2) * Math.sin(t)));
      }
    } else {
      pts = [ponto(x, y), ponto(x + w, y), ponto(x + w, y + h), ponto(x, y + h)];
    }
    var ancora;
    if (m.tipo === 'oval') {
      var rx = w / 2, ry = h / 2;
      ancora = ponto(x + rx - rx * Math.SQRT1_2, y + ry - ry * Math.SQRT1_2);
    } else ancora = ponto(x, y);
    var centro = tela(x + w / 2, y + h / 2);
    var ddx = ancora[0] - centro[0], ddy = ancora[1] - centro[1], l = Math.sqrt(ddx * ddx + ddy * ddy);
    if (l < 0.5) { ddx = -Math.SQRT1_2; ddy = -Math.SQRT1_2; } else { ddx /= l; ddy /= l; }
    var area = 0;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
    return {
      pontos: pts,
      caminho: 'M' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' L') + ' Z',
      ancora: ancora, selo: [ancora[0] + ddx * 24, ancora[1] + ddy * 24], area: Math.abs(area / 2)
    };
  }
  function dentroPoligono(px, py, pts) {
    var dentro = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi)) dentro = !dentro;
    }
    return dentro;
  }
  function distSegmento(px, py, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
    var cx = a[0] + t * dx, cy = a[1] + t * dy;
    return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
  }
  // numero primeiro; depois a seta; depois a MENOR forma que contem o ponto
  function marcacaoSob(geos, px, py) {
    var i, g, achado = null, menor = Infinity;
    for (i = geos.length - 1; i >= 0; i--) {
      g = geos[i];
      if (g && Math.sqrt((px - g.selo[0]) * (px - g.selo[0]) + (py - g.selo[1]) * (py - g.selo[1])) <= 13) return i;
    }
    for (i = 0; i < geos.length; i++) {
      g = geos[i];
      if (g && g.seta && distSegmento(px, py, g.seta.a, g.seta.b) <= 7) return i;
    }
    for (i = 0; i < geos.length; i++) {
      g = geos[i];
      if (g && !g.seta && g.area < menor && dentroPoligono(px, py, g.pontos)) { achado = i; menor = g.area; }
    }
    return achado;
  }
  function caminhoHolofote(g, w, h) {
    var fora = 'M0,0 H' + w + ' V' + h + ' H0 Z';
    if (!g.seta) return fora + ' ' + g.caminho;
    // seta (27/10/2026): ilumina um circulo em volta da PONTA, onde fica a alteracao
    var a = g.seta.a, b = g.seta.b, cx = b[0], cy = b[1];
    var r = Math.max(28, Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])) * 0.5), pts = [];
    for (var k = 0; k < 48; k++) { var t = (k / 48) * Math.PI * 2; pts.push((cx + r * Math.cos(t)) + ',' + (cy + r * Math.sin(t))); }
    return fora + ' M' + pts.join(' L') + ' Z';
  }

  // ---------- mouse: descricao, destaque e clique para isolar ----------
  function ouvirMouse(alvo) {
    if (alvo.__radixOuvindo) return;
    alvo.__radixOuvindo = true;
    var inicio = null;
    function sob(ev) {
      var geos = alvo.__radixGeos || [];
      if (!geos.length) return null;
      var r = alvo.getBoundingClientRect();
      return marcacaoSob(geos, ev.clientX - r.left, ev.clientY - r.top);
    }
    alvo.addEventListener('mousemove', function (ev) {
      var i = sob(ev);
      alvo.__radixFoco = i;
      if (i !== null && alvo.__radixLista && alvo.__radixLista[i]) {
        var m = alvo.__radixLista[i];
        mostrarDica(m.texto || ('Marcação ' + (i + 1)), ev.clientX, ev.clientY);
      } else esconderDica();
    });
    alvo.addEventListener('mouseleave', function () { alvo.__radixFoco = null; esconderDica(); });
    alvo.addEventListener('mousedown', function (ev) { inicio = [ev.clientX, ev.clientY]; }, true);
    alvo.addEventListener('mouseup', function (ev) {
      if (!inicio || ev.button !== 0) return;
      var moveu = Math.abs(ev.clientX - inicio[0]) + Math.abs(ev.clientY - inicio[1]);
      inicio = null;
      if (moveu > 4) return; // foi um arraste (brilho/contraste, mover): nao isola
      var i = sob(ev), uid = alvo.__radixUid;
      if (i === null || !uid) return;
      estado.isoladas[uid] = estado.isoladas[uid] === i ? null : i;
    }, true);
  }

  // ---------- desenho ----------
  function algumVisivel() {
    if (estado.foco) return true;
    for (var k in estado.visiveis) if (estado.visiveis[k]) return true;
    return false;
  }
  function iniciar() {
    if (rodando) return;
    rodando = true;
    requestAnimationFrame(quadro);
  }
  function quadro() {
    try { desenhar(); } catch (e) { /* proximo quadro tenta de novo */ }
    if (algumVisivel()) { requestAnimationFrame(quadro); } else { limparTudo(); rodando = false; }
  }
  function limparTudo() {
    var lista = document.querySelectorAll('svg.radix-marcas');
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].parentNode) { lista[i].parentNode.__radixGeos = []; lista[i].parentNode.__radixFoco = null; }
      lista[i].remove();
    }
    esconderDica();
  }

  function desenharMarcacao(svg, g, m, n, forte, apagada) {
    var c = cor(m);
    var grupo = el('g', { opacity: apagada ? '0.25' : '1' }, svg);
    var larguraHalo = forte ? '3.5' : '2.5', larguraTraco = forte ? '1.75' : '1.25'; // tracos finos: nao cobrem estruturas
    el('path', { d: g.caminho, fill: 'none', stroke: HALO, 'stroke-width': larguraHalo, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, grupo);
    if (g.seta) el('path', { d: g.ponta, fill: 'none', stroke: HALO, 'stroke-width': larguraHalo, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, grupo);
    var traco = { d: g.caminho, stroke: c, 'stroke-width': larguraTraco, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', fill: 'none' };
    if (!g.seta) { traco.fill = c; traco['fill-opacity'] = '0.06'; }
    if (m && m.sugerida) traco['stroke-dasharray'] = '6 4';
    el('path', traco, grupo);
    if (g.seta) el('path', { d: g.ponta, fill: 'none', stroke: c, 'stroke-width': larguraTraco, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, grupo);
    el('line', { x1: g.ancora[0], y1: g.ancora[1], x2: g.selo[0], y2: g.selo[1], stroke: HALO, 'stroke-width': '1.75', 'stroke-linecap': 'round' }, grupo);
    el('line', { x1: g.ancora[0], y1: g.ancora[1], x2: g.selo[0], y2: g.selo[1], stroke: c, 'stroke-width': '0.75', 'stroke-linecap': 'round' }, grupo);
    el('circle', { cx: g.selo[0], cy: g.selo[1], r: forte ? '12' : '11', fill: c, stroke: '#0b1220', 'stroke-width': '2' }, grupo);
    var tx = el('text', { x: g.selo[0], y: g.selo[1], 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': '12', 'font-weight': '800', 'font-family': 'Inter, Arial, sans-serif', fill: '#000000' }, grupo);
    tx.textContent = String(n);
  }

  function desenhar() {
    var s = window.services;
    if (!s || !s.viewportGridService || !s.cornerstoneViewportService) return;
    var grade = s.viewportGridService.getState();
    grade.viewports.forEach(function (vp, id) {
      var cvp = null;
      try { cvp = s.cornerstoneViewportService.getCornerstoneViewport(id); } catch (e) { cvp = null; }
      if (!cvp || !cvp.element) return;
      var alvo = cvp.element;
      var svg = alvo.querySelector('svg.radix-marcas');
      var dsUid = vp.displaySetInstanceUIDs && vp.displaySetInstanceUIDs[0];
      var ds = dsUid && s.displaySetService.getDisplaySetByUID(dsUid);
      var uid = ds && ds.StudyInstanceUID;
      var todas = (uid && estado.estudos[uid]) || [];
      var focoExterno = estado.foco && estado.foco.uid === uid ? estado.foco.indice : null;
      // marcacoes desligadas, mas com o mouse na linha da descricao: mostra so aquela
      var mostrar = uid && estado.visiveis[uid] ? 'todas' : (focoExterno !== null ? 'foco' : '');
      if (!todas.length || !mostrar) {
        if (svg) svg.remove();
        alvo.__radixGeos = []; alvo.__radixFoco = null;
        return;
      }

      var dados = cvp.getImageData && cvp.getImageData();
      if (!dados || !dados.imageData || !dados.dimensions) return;
      var cols = dados.dimensions[0], linhas = dados.dimensions[1];
      function tela(rx, ry) {
        var mundo = dados.imageData.indexToWorld([rx * cols - 0.5, ry * linhas - 0.5, 0]);
        return cvp.worldToCanvas(mundo);
      }

      if (!svg) {
        svg = el('svg', { class: 'radix-marcas' });
        svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:5;overflow:visible';
        if (getComputedStyle(alvo).position === 'static') alvo.style.position = 'relative';
        alvo.appendChild(svg);
      }
      ouvirMouse(alvo);
      alvo.__radixUid = uid;
      alvo.__radixLista = todas;
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      var isolada = estado.isoladas[uid];
      if (isolada === undefined || isolada >= todas.length) isolada = null;
      var geos = todas.map(function (m, i) {
        // a linha da descricao sob o mouse sempre aparece, mesmo isolada outra
        if (i !== focoExterno) {
          if (mostrar === 'foco') return null;
          if (isolada !== null && i !== isolada) return null;
        }
        return geometria(m, tela);
      });
      alvo.__radixGeos = geos;

      var local = alvo.__radixFoco;
      if (local !== null && local !== undefined && !geos[local]) local = null;
      var ativo = local !== null && local !== undefined ? local : (focoExterno !== null && geos[focoExterno] ? focoExterno : isolada);

      // BUG-30 (06/12/2026): sem marcacao em destaque, o holofote escurece
      // fora de TODAS as visiveis (antes, ligado pelo botao, nao fazia nada)
      if (estado.holofote) {
        var r = alvo.getBoundingClientRect();
        var claras = ativo !== null && geos[ativo] ? [geos[ativo]] : geos.filter(Boolean);
        if (claras.length) {
          var buracos = claras.map(function (g) { return caminhoHolofote(g, r.width, r.height).replace(/^M0,0 H[^Z]*Z /, ''); }).join(' ');
          el('path', { d: 'M0,0 H' + r.width + ' V' + r.height + ' H0 Z ' + buracos, fill: 'rgba(0,0,0,0.55)', 'fill-rule': 'evenodd' }, svg);
        }
      }
      var ordem = [];
      geos.forEach(function (g, i) { if (g && i !== ativo) ordem.push(i); });
      if (ativo !== null && geos[ativo]) ordem.push(ativo);
      ordem.forEach(function (i) {
        desenharMarcacao(svg, geos[i], todas[i], i + 1, i === ativo, ativo !== null && i !== ativo);
      });
    });
  }
})();

// ---------------------------------------------------------------------
// MOUSE PRATICO (pedido do Luciano, 23/11/2026): zoom e deslocamento sem ir
// aos icones da barra do OHIF, em todos os visualizadores do Radix.
//  - arrastar com o botao ESQUERDO = mover a imagem (Pan);
//  - arrastar com o DIREITO = brilho/contraste (WindowLevel);
//  - arrastar com o do MEIO = zoom;
//  - RODA = zoom no ponto do cursor (a imagem cresce "em volta" do que se
//    aponta). Tomografia (varios cortes): a roda continua passando os
//    cortes; o zoom fica no Ctrl + roda;
//  - DUPLO CLIQUE = a imagem volta a caber no quadro.
// As ligacoes sao aplicadas UMA vez por grupo de ferramentas: se a pessoa
// escolher outra ferramenta na barra (regua, por exemplo), ela vale.
// ---------------------------------------------------------------------
;(function () {
  var ZOOM_MIN = 0.1;
  var ZOOM_MAX = 40;
  var PASSO = 1.15;
  var configurados = {};

  function configurarGrupos() {
    var s = window.services;
    if (!s || !s.toolGroupService) return;
    var ids = [];
    try { ids = s.toolGroupService.getToolGroupIds() || []; } catch (e) { return; }
    ids.forEach(function (id) {
      if (configurados[id]) return;
      // o quadro 3D da tomografia (grupo "volume3d") fica com o do OHIF:
      // botao esquerdo GIRA o volume (23/11/2026)
      if (id === 'volume3d') return;
      var g = s.toolGroupService.getToolGroup(id);
      if (!g || !g.hasTool || !g.hasTool('Pan') || !g.hasTool('WindowLevel')) return;
      configurados[id] = true;
      try {
        ['Pan', 'WindowLevel', 'Zoom'].forEach(function (n) {
          if (g.hasTool(n)) g.setToolPassive(n, { removeAllBindings: true });
        });
        g.setToolActive('Pan', { bindings: [{ mouseButton: 1 }] });
        g.setToolActive('WindowLevel', { bindings: [{ mouseButton: 2 }] });
        if (g.hasTool('Zoom')) g.setToolActive('Zoom', { bindings: [{ mouseButton: 4 }] });
      } catch (e) { /* fica com as ligacoes do OHIF */ }
    });
  }
  setInterval(configurarGrupos, 1000);

  // os ouvintes da roda e do duplo clique entram uma vez so por pagina
  if (window.__radixMouseOuvindo) return;
  window.__radixMouseOuvindo = true;

  function viewportSob(alvo) {
    var s = window.services;
    var quadro = alvo && alvo.closest ? alvo.closest('[data-viewport-uid]') : null;
    if (!quadro || !s || !s.cornerstoneViewportService) return null;
    var vp = null;
    try { vp = s.cornerstoneViewportService.getCornerstoneViewport(quadro.getAttribute('data-viewport-uid')); } catch (e) { vp = null; }
    return vp ? { vp: vp, quadro: quadro } : null;
  }

  window.addEventListener('wheel', function (ev) {
    var achado = viewportSob(ev.target);
    if (!achado) return;
    var vp = achado.vp;
    var cortes = 1;
    try { cortes = (vp.getImageIds && vp.getImageIds().length) || 1; } catch (e) { cortes = 1; }
    if (cortes > 1 && !ev.ctrlKey) return; // tomografia: a roda passa os cortes
    ev.preventDefault();
    ev.stopPropagation();
    try {
      var r = achado.quadro.getBoundingClientRect();
      var ponto = [ev.clientX - r.left, ev.clientY - r.top];
      var antes = vp.canvasToWorld(ponto);
      var atual = vp.getZoom();
      var novo = ev.deltaY < 0 ? atual * PASSO : atual / PASSO;
      novo = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, novo));
      if (novo === atual) return;
      vp.setZoom(novo);
      // o ponto sob o cursor volta para baixo do cursor
      var depois = vp.canvasToWorld(ponto);
      var cam = vp.getCamera();
      var d = [antes[0] - depois[0], antes[1] - depois[1], antes[2] - depois[2]];
      vp.setCamera({
        focalPoint: [cam.focalPoint[0] + d[0], cam.focalPoint[1] + d[1], cam.focalPoint[2] + d[2]],
        position: [cam.position[0] + d[0], cam.position[1] + d[1], cam.position[2] + d[2]],
      });
      vp.render();
    } catch (e) { /* sem zoom nesta imagem */ }
  }, { capture: true, passive: false });

  window.addEventListener('dblclick', function (ev) {
    // um duplo clique = uma acao, mesmo se o script tiver sido carregado de novo
    // (sem isso, dois ouvintes ampliavam e restauravam no mesmo clique)
    if (ev.__radixTratado) return;
    ev.__radixTratado = true;
    var achado = viewportSob(ev.target);
    if (!achado) return;
    // tomografia com varios planos na tela: o duplo clique AMPLIA aquele
    // plano (relatorio, ponto 32; o painel da tomografia no OHIF foi removido
    // em 05/12/2026 - sem ele, a funcao nao existe e segue o normal)
    try { if (window.__radixAmpliarPlano && window.__radixAmpliarPlano(achado.quadro)) return; } catch (e) { /* segue */ }
    try {
      achado.vp.resetCamera();
      achado.vp.render();
    } catch (e) { /* ignora */ }
  }, true);
})();

// ---------------------------------------------------------------------
// TAMANHO REAL (pedido do Luciano, 23/11/2026), em todos os visualizadores:
// tres botoes no canto de cima da area das imagens, valendo para a imagem
// ativa.
//  - "1:1": um pixel da imagem = um pixel da tela (qualquer imagem);
//  - "Tamanho real": milimetros de verdade na tela. Precisa (a) da medida
//    do pixel no DICOM (PixelSpacing; na falta, ImagerPixelSpacing - a
//    medida no detector: em panoramica ha a ampliacao propria do exame) e
//    (b) da CALIBRACAO da tela, feita uma vez neste navegador: a pessoa
//    ajusta uma barra ate ela ficar do tamanho de um cartao de credito
//    (85,6 mm, padrao ISO/IEC 7810). O navegador nao sabe o tamanho fisico
//    da tela; sem calibrar, nao ha milimetro de verdade;
//  - "Calibrar tela": refaz a calibracao (ex.: outro monitor ou zoom do
//    navegador).
// cornerstone3D: a altura visivel do quadro, em unidades do "mundo", e
// 2 x parallelScale; o "mundo" usa a medida que o OHIF leu da imagem.
// ---------------------------------------------------------------------
;(function () {
  var CHAVE = 'radix-px-por-mm';
  var CARTAO_MM = 85.6;
  var caixa = null;

  function lerCalibracao() {
    try {
      var v = Number(window.localStorage.getItem(CHAVE));
      return v > 0 ? v : 0;
    } catch (e) { return 0; }
  }

  function ativo() {
    var s = window.services;
    if (!s || !s.viewportGridService || !s.cornerstoneViewportService) return null;
    try {
      var st = s.viewportGridService.getState();
      var id = st.activeViewportId;
      var info = st.viewports.get(id);
      var dsUid = info && info.displaySetInstanceUIDs && info.displaySetInstanceUIDs[0];
      var ds = dsUid && s.displaySetService.getDisplaySetByUID(dsUid);
      var inst = ds && ds.instances && ds.instances[0];
      var medida = inst && (inst.PixelSpacing || inst.ImagerPixelSpacing);
      var mm = medida && Number(medida[0]) > 0 ? Number(medida[0]) : 0;
      var vp = s.cornerstoneViewportService.getCornerstoneViewport(id);
      var quadro = document.querySelector('[data-viewport-uid="' + id + '"]');
      if (!vp || !quadro) return null;
      return {
        vp: vp, quadro: quadro, mmPorPixel: mm,
        modalidade: String((inst && inst.Modality) || (ds && ds.Modality) || ''),
        linhas: Number(inst && inst.Rows) || 0,
        colunas: Number(inst && inst.Columns) || 0,
      };
    } catch (e) { return null; }
  }

  function mundoPorPixel(vp) {
    try {
      var d = vp.getImageData();
      var e = d && d.spacing && Number(d.spacing[1]);
      return e > 0 ? e : 1;
    } catch (e) { return 1; }
  }

  function aplicarEscala(a, mundoPorPixelDeTela) {
    var altura = a.quadro.getBoundingClientRect().height;
    if (!altura) return;
    var cam = a.vp.getCamera();
    a.vp.setCamera({ parallelScale: (altura * mundoPorPixelDeTela) / 2, focalPoint: cam.focalPoint, position: cam.position });
    a.vp.render();
  }

  function umPraUm() {
    var a = ativo();
    if (a) aplicarEscala(a, mundoPorPixel(a.vp));
  }

  // 24/11/2026 (pedido do Luciano: imagem enorme, OHIF em 3,86x): as
  // tomografias do acervo (base publica) declaram pixel de 1,0 mm em
  // 512 x 512 = campo de 51 cm, maior que uma cabeca. A conta do "Tamanho
  // real" esta certa, o dado nao. Tomografia com campo acima de 35 cm:
  // medida duvidosa -> botao desligado, explicando (devolve o campo em cm).
  var CAMPO_MAXIMO_TC_MM = 350;
  function campoDuvidosoCm(a) {
    if (!a || a.modalidade !== 'CT' || !a.mmPorPixel) return 0;
    var campo = Math.max(a.linhas, a.colunas) * a.mmPorPixel;
    return campo > CAMPO_MAXIMO_TC_MM ? Math.round(campo / 10) : 0;
  }

  function tamanhoReal() {
    var a = ativo();
    if (!a || !a.mmPorPixel || campoDuvidosoCm(a)) return;
    var pxPorMm = lerCalibracao();
    if (!pxPorMm) { calibrar(tamanhoReal); return; }
    // 1 px de tela = 1/pxPorMm mm; 1 unidade do mundo = mmPorPixel/mundoPorPixel mm
    aplicarEscala(a, (1 / pxPorMm) * (mundoPorPixel(a.vp) / a.mmPorPixel));
  }

  function botao(texto, aoClicar) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = texto;
    b.style.cssText = 'background:#0f172a;color:#e2e8f0;border:1px solid #2dd4bf66;border-radius:6px;padding:3px 8px;font:500 12px Inter,system-ui,sans-serif;cursor:pointer';
    b.addEventListener('click', aoClicar);
    return b;
  }

  // ---- calibracao aprimorada (especificacao do Luciano, 23/11/2026) -----
  // Tres metodos: TAMANHO DA TELA (auxiliar: as polegadas nominais nao
  // garantem a escala), CARTAO guiado (85,6 mm, ISO/IEC 7810) e REGUA
  // (comprimento escolhido em mm). A calibracao fica salva NESTE navegador
  // (localStorage), com o metodo, a data, a resolucao da tela e o zoom
  // (devicePixelRatio); se a tela ou o zoom mudarem, a situacao vira
  // "Calibracao recomendada". So o "Salvar" grava; "Cancelar" nao mexe.
  var CHAVE_DADOS = 'radix-calibracao-tela';
  var TAMANHOS = ['11.6', '12.1', '12.5', '13.3', '13.6', '14', '14.5', '15', '15.6', '16', '16.1', '17.3', '18', '19',
    '21.5', '23.8', '24', '27', '31.5', '32', '34', '49'];
  var METODOS = { tamanho: 'tamanho da tela', cartao: 'cartão', regua: 'régua' };

  function lerDados() {
    try {
      var bruto = window.localStorage.getItem(CHAVE_DADOS);
      if (bruto) {
        var d = JSON.parse(bruto);
        if (d && d.pxPorMm > 0) return d;
      }
    } catch (e) { /* sem dados */ }
    var antigo = lerCalibracao();
    return antigo ? { pxPorMm: antigo, metodo: '', quando: '' } : null;
  }

  function telaAtual() {
    return { largura: window.screen.width || 0, altura: window.screen.height || 0, dpr: window.devicePixelRatio || 1 };
  }

  function situacaoCalibracao() {
    var d = lerDados();
    if (!d) return 'Tela não calibrada';
    var t = telaAtual();
    if (d.tela && (d.tela.largura !== t.largura || d.tela.altura !== t.altura || d.tela.dpr !== t.dpr)) return 'Recalibrar a tela';
    return 'Tela calibrada';
  }

  function salvarCalibracao(pxPorMm, metodo) {
    try {
      window.localStorage.setItem(CHAVE, String(pxPorMm));
      window.localStorage.setItem(CHAVE_DADOS, JSON.stringify({
        pxPorMm: pxPorMm, metodo: metodo, quando: new Date().toISOString(), tela: telaAtual(),
      }));
    } catch (e) { /* navegador sem armazenamento */ }
  }

  function apagarCalibracao() {
    try { window.localStorage.removeItem(CHAVE); window.localStorage.removeItem(CHAVE_DADOS); } catch (e) { /* ignora */ }
  }

  var avisoAte = 0;
  function avisarConcluida() { avisoAte = Date.now() + 4000; montarCaixa(); }

  function el(tag, estilo, texto) {
    var e = document.createElement(tag);
    if (estilo) e.style.cssText = estilo;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  function calibrar(depois) {
    if (document.getElementById('radix-calibrar')) return;
    var dados = lerDados();
    var metodo = 'cartao';
    var fundo = el('div', 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center');
    fundo.id = 'radix-calibrar';
    var janela = el('div', 'background:#0f172a;color:#e2e8f0;border:1px solid #2dd4bf;border-radius:12px;padding:18px;width:min(780px,94vw);max-height:92vh;overflow:auto;font:14px Inter,system-ui,sans-serif');
    janela.setAttribute('role', 'dialog');
    janela.setAttribute('aria-modal', 'true');
    janela.setAttribute('aria-labelledby', 'radix-calibrar-titulo');
    var titulo = el('h2', 'margin:0 0 6px;font-size:16px', 'Calibrar a tela');
    titulo.id = 'radix-calibrar-titulo';
    var sit = situacaoCalibracao();
    var linhaSit = el('p', 'margin:0 0 10px;font-size:12px;color:#94a3b8',
      'Situação: ' + sit + (dados && dados.metodo ? ' (' + METODOS[dados.metodo] + (dados.quando ? ', ' + new Date(dados.quando).toLocaleDateString('pt-BR') : '') + ')' : ''));
    var texto = el('p', 'margin:0 0 12px;color:#cbd5e1;font-size:13px',
      'Escolha um jeito. O cartão e a régua são os mais precisos; o tamanho da tela é só uma ajuda, porque as polegadas anunciadas nem sempre batem com a tela visível. Vale para este navegador e esta tela; refaça se mudar de monitor ou o zoom do navegador.');

    // botoes dos metodos
    var abas = el('div', 'display:flex;gap:6px;margin-bottom:12px');
    abas.setAttribute('role', 'group');
    abas.setAttribute('aria-label', 'Jeito de calibrar');
    var botoesMetodo = {};
    [['tamanho', 'Tamanho da tela'], ['cartao', 'Cartão'], ['regua', 'Régua']].forEach(function (m) {
      var b = botao(m[1], function () { metodo = m[0]; mostrar(); });
      botoesMetodo[m[0]] = b;
      abas.appendChild(b);
    });

    // barra comum (cartao e regua)
    var barra = el('div', 'height:54px;border-radius:6px;background:linear-gradient(90deg,#2dd4bf,#3b82f6);margin:6px 0 4px;border-right:2px solid #fff;border-left:2px solid #fff');
    var leitura = el('p', 'margin:0 0 6px;font-size:12px;color:#94a3b8;font-variant-numeric:tabular-nums');
    var ajusteFino = el('div', 'display:flex;gap:6px;align-items:center;margin:4px 0');
    var menos = botao('−1 px', function () { mudarBarra(-1); });
    menos.setAttribute('aria-label', 'Diminuir 1 px');
    var mais = botao('+1 px', function () { mudarBarra(1); });
    mais.setAttribute('aria-label', 'Aumentar 1 px');
    ajusteFino.appendChild(menos);
    ajusteFino.appendChild(mais);

    // --- cartao ---
    var secCartao = el('div');
    var passos = el('ol', 'margin:0 0 8px 18px;padding:0;font-size:13px;color:#cbd5e1');
    passos.setAttribute('aria-label', 'Passos com o cartão');
    ['Pegue um cartão bancário (crédito ou débito) - todos têm 85,6 mm de largura.',
      'Encoste o lado comprido do cartão na tela, sobre a barra colorida, alinhado à esquerda.',
      'Ajuste a barra (arrastando ou com −1 px / +1 px) até ela terminar exatamente onde o cartão termina.',
      'Confira e clique em Salvar.'].forEach(function (t) { passos.appendChild(el('li', '', t)); });
    var INICIO_CARTAO = dados ? Math.round(dados.pxPorMm * CARTAO_MM) : 324;
    var faixaCartao = el('input', 'width:100%');
    faixaCartao.type = 'range';
    faixaCartao.min = '150';
    faixaCartao.max = '900';
    faixaCartao.value = String(INICIO_CARTAO);
    faixaCartao.setAttribute('aria-label', 'Largura da barra');
    secCartao.appendChild(passos);
    secCartao.appendChild(faixaCartao);

    // --- regua ---
    var secRegua = el('div');
    secRegua.appendChild(el('p', 'margin:0 0 6px;font-size:13px;color:#cbd5e1',
      'Encoste uma régua na tela, sobre a barra. Escolha o comprimento e ajuste a barra até ela medir exatamente isso na régua.'));
    var rotuloMm = el('label', 'display:block;margin:0 0 6px;font-size:13px', 'Comprimento na régua (mm) ');
    var mmRegua = el('select', 'margin-left:6px;background:#020617;color:#e2e8f0;border:1px solid #2dd4bf66;border-radius:6px;padding:2px 6px');
    mmRegua.setAttribute('aria-label', 'Comprimento na régua (mm)');
    ['50', '100', '150'].forEach(function (v) { var o = el('option', '', v + ' mm'); o.value = v; mmRegua.appendChild(o); });
    mmRegua.value = '100';
    rotuloMm.appendChild(mmRegua);
    var faixaRegua = el('input', 'width:100%');
    faixaRegua.type = 'range';
    faixaRegua.min = '100';
    faixaRegua.max = '1200';
    faixaRegua.value = String(dados ? Math.round(dados.pxPorMm * 100) : 378);
    faixaRegua.setAttribute('aria-label', 'Comprimento da barra');
    secRegua.appendChild(rotuloMm);
    secRegua.appendChild(faixaRegua);
    mmRegua.addEventListener('change', function () {
      faixaRegua.value = String(Math.round((Number(faixaRegua.value) / reguaAnterior) * Number(mmRegua.value)));
      reguaAnterior = Number(mmRegua.value);
      mostrar();
    });
    var reguaAnterior = 100;

    // --- tamanho da tela ---
    var secTamanho = el('div');
    var escolhido = 0;
    var rotuloPol = el('label', 'display:block;margin:0 0 8px;font-size:13px', 'Tamanho da tela (polegadas) ');
    var polegadas = el('select', 'margin-left:6px;background:#020617;color:#e2e8f0;border:1px solid #2dd4bf66;border-radius:6px;padding:2px 6px');
    polegadas.setAttribute('aria-label', 'Tamanho da tela (polegadas)');
    [''].concat(TAMANHOS).concat(['outro']).forEach(function (v) {
      var o = el('option', '', v === '' ? 'escolher…' : v === 'outro' ? 'Outro tamanho' : v.replace('.', ',') + '"');
      o.value = v;
      polegadas.appendChild(o);
    });
    rotuloPol.appendChild(polegadas);
    var rotuloOutro = el('label', 'display:none;margin:0 0 8px;font-size:13px', 'Diagonal (polegadas) ');
    var outro = el('input', 'margin-left:6px;width:90px;background:#020617;color:#e2e8f0;border:1px solid #2dd4bf66;border-radius:6px;padding:2px 6px');
    outro.type = 'number';
    outro.min = '5';
    outro.max = '120';
    outro.step = '0.1';
    outro.setAttribute('aria-label', 'Diagonal (polegadas)');
    rotuloOutro.appendChild(outro);
    var erroPol = el('p', 'display:none;margin:0 0 8px;color:#fca5a5;font-size:12px', 'Informe um tamanho entre 5 e 120 polegadas.');
    erroPol.setAttribute('role', 'alert');
    var obsPol = el('p', 'margin:0;font-size:12px;color:#94a3b8', 'O Rádix calcula pela resolução da tela (diagonal em pixels ÷ diagonal em mm). É uma aproximação: para mais precisão, use o cartão ou a régua.');
    secTamanho.appendChild(rotuloPol);
    secTamanho.appendChild(rotuloOutro);
    secTamanho.appendChild(erroPol);
    secTamanho.appendChild(obsPol);
    function calcularPolegadas() {
      var valor = polegadas.value === 'outro' ? Number(outro.value) : Number(polegadas.value);
      var invalido = polegadas.value === 'outro' && outro.value !== '' && !(valor >= 5 && valor <= 120);
      erroPol.style.display = invalido ? 'block' : 'none';
      var diagonal = Math.sqrt(Math.pow(window.screen.width || 0, 2) + Math.pow(window.screen.height || 0, 2));
      escolhido = valor >= 5 && valor <= 120 && diagonal ? diagonal / (valor * 25.4) : 0;
      mostrar();
    }
    polegadas.addEventListener('change', function () {
      rotuloOutro.style.display = polegadas.value === 'outro' ? 'block' : 'none';
      calcularPolegadas();
    });
    outro.addEventListener('input', calcularPolegadas);

    function faixaAtual() { return metodo === 'regua' ? faixaRegua : faixaCartao; }
    function mudarBarra(d) {
      var f = faixaAtual();
      f.value = String(Math.max(Number(f.min), Math.min(Number(f.max), Number(f.value) + d)));
      mostrar();
    }
    faixaCartao.addEventListener('input', mostrar);
    faixaRegua.addEventListener('input', mostrar);

    var acoes = el('div', 'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:14px');
    function fechar() { if (fundo.parentNode) fundo.parentNode.removeChild(fundo); }
    if (dados) {
      var apagar = botao('Apagar calibração salva', function () { apagarCalibracao(); fechar(); montarCaixa(); });
      apagar.style.marginRight = 'auto';
      acoes.appendChild(apagar);
    }
    acoes.appendChild(botao('Recomeçar', function () {
      faixaCartao.value = String(INICIO_CARTAO);
      faixaRegua.value = String(dados ? Math.round(dados.pxPorMm * Number(mmRegua.value)) : Math.round(3.78 * Number(mmRegua.value)));
      polegadas.value = '';
      outro.value = '';
      rotuloOutro.style.display = 'none';
      calcularPolegadas();
    }));
    acoes.appendChild(botao('Cancelar', fechar));
    var salvar = botao('Salvar', function () {
      var valor = metodo === 'tamanho' ? escolhido
        : metodo === 'regua' ? Number(faixaRegua.value) / Number(mmRegua.value)
          : Number(faixaCartao.value) / CARTAO_MM;
      if (!(valor > 0)) return;
      salvarCalibracao(valor, metodo);
      fechar();
      avisarConcluida();
      if (depois) depois();
    });
    acoes.appendChild(salvar);

    function mostrar() {
      Object.keys(botoesMetodo).forEach(function (m) {
        var b = botoesMetodo[m];
        b.setAttribute('aria-pressed', m === metodo ? 'true' : 'false');
        b.style.background = m === metodo ? '#0d9488' : '#0f172a';
      });
      secCartao.style.display = metodo === 'cartao' ? 'block' : 'none';
      secRegua.style.display = metodo === 'regua' ? 'block' : 'none';
      secTamanho.style.display = metodo === 'tamanho' ? 'block' : 'none';
      var comBarra = metodo !== 'tamanho';
      barra.style.display = comBarra ? 'block' : 'none';
      leitura.style.display = comBarra ? 'block' : 'none';
      ajusteFino.style.display = comBarra ? 'flex' : 'none';
      var px = Number(faixaAtual().value);
      barra.style.width = px + 'px';
      leitura.textContent = 'Barra: ' + px + ' px = ' + (metodo === 'regua' ? mmRegua.value : '85,6') + ' mm';
      var pode = metodo === 'tamanho' ? escolhido > 0 : px > 0;
      salvar.disabled = !pode;
      salvar.style.opacity = pode ? '1' : '0.45';
    }

    janela.appendChild(titulo);
    janela.appendChild(linhaSit);
    janela.appendChild(texto);
    janela.appendChild(abas);
    janela.appendChild(secTamanho);
    janela.appendChild(secCartao);
    janela.appendChild(secRegua);
    janela.appendChild(barra);
    janela.appendChild(leitura);
    janela.appendChild(ajusteFino);
    janela.appendChild(acoes);
    fundo.appendChild(janela);
    document.body.appendChild(fundo);
    mostrar();
  }

  var real = null;
  function montarCaixa() {
    var grade = document.querySelector('[data-cy="viewport-grid"]');
    if (!grade || !grade.parentElement) return;
    if (!caixa || !caixa.isConnected) {
      caixa = document.createElement('div');
      caixa.setAttribute('role', 'group');
      caixa.setAttribute('aria-label', 'Tamanho da imagem');
      // 30/11/2026 (pedido do Luciano): os selos do Radix (R girar, marcacoes,
      // holofote, "i") ficam no canto de CIMA a direita e cobriam estes botoes.
      // Agora ficam EMBAIXO, no centro - la so ha a janela (W/L) a esquerda e
      // o numero do corte a direita de cada quadro.
      caixa.style.cssText = 'position:absolute;bottom:8px;left:50%;transform:translateX(-50%);z-index:20;display:flex;gap:6px;white-space:nowrap';
      caixa.appendChild(botao('1:1', umPraUm));
      real = botao('Tamanho real', tamanhoReal);
      caixa.appendChild(real);
      caixa.appendChild(botao('Calibrar tela', function () { calibrar(null); }));
      // situacao da calibracao (discreta, ao lado dos botoes)
      var sit = document.createElement('span');
      sit.setAttribute('data-testid', 'situacao-calibracao');
      sit.style.cssText = 'align-self:center;border-radius:999px;padding:1px 8px;font:600 11px Inter,system-ui,sans-serif';
      caixa.appendChild(sit);
      var concluida = document.createElement('span');
      concluida.setAttribute('role', 'status');
      concluida.style.cssText = 'align-self:center;color:#5eead4;font:600 11px Inter,system-ui,sans-serif';
      caixa.appendChild(concluida);
      var pai = grade.parentElement;
      if (getComputedStyle(pai).position === 'static') pai.style.position = 'relative';
      pai.appendChild(caixa);
    }
    var situacao = situacaoCalibracao();
    var marca = caixa.querySelector('[data-testid="situacao-calibracao"]');
    if (marca && marca.textContent !== situacao) {
      marca.textContent = situacao;
      marca.style.background = situacao === 'Tela calibrada' ? '#134e4a' : situacao === 'Tela não calibrada' ? '#1e293b' : '#78350f';
      marca.style.color = situacao === 'Tela calibrada' ? '#5eead4' : situacao === 'Tela não calibrada' ? '#94a3b8' : '#fde68a';
    }
    var concluida = caixa.querySelector('[role="status"]');
    if (concluida) concluida.textContent = Date.now() < avisoAte ? 'Calibração concluída ✓' : '';
    var a = ativo();
    var semMedida = !a || !a.mmPorPixel;
    var duvidoso = campoDuvidosoCm(a);
    real.disabled = semMedida || duvidoso > 0;
    real.style.opacity = real.disabled ? '0.45' : '1';
    real.title = semMedida
      ? 'Esta imagem não tem a medida do pixel (ex.: foto convertida): só o 1:1 funciona.'
      : duvidoso
        ? 'A medida do pixel deste exame é duvidosa: pelo que o arquivo informa, o campo teria ' + duvidoso + ' cm, maior que uma cabeça. Sem a medida certa não há tamanho real; o 1:1 funciona.'
        : 'Mostra a imagem em milímetros reais (precisa calibrar a tela uma vez).';
  }
  setInterval(montarCaixa, 700);
})();

// ---------------------------------------------------------------------
// VISUALIZADOR DA TOMOGRAFIA NO OHIF: REMOVIDO em 05/12/2026 (decisao do
// Luciano: "esta workstation nao deve mais existir, pois ja temos a nova
// workstation ... usando o cornerstone"). O painel "Tomografia" (planos,
// janelas, espessura, 3D so osso, reconstrucao, MPR obliquo, limiar
// automatico) foi substituido pela ESTACAO DE TRABALHO do Radix
// (frontend/src/components/estacao), que na Curadoria abre no lugar do OHIF
// quando a ficha e uma tomografia. O OHIF continua para as radiografias 2D.
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// IDENTIFICADOR RADIX COMPLETO E BOTAO DE COPIAR (relatorio de auditoria,
// ponto 22 - 29/11/2026). Em "Patient" (seta ao lado), o OHIF mostra o
// identificador do paciente ficticio que a anonimizacao do Radix grava
// ("RADIX-" + 20 caracteres, ver backend uids_anonimizados.py) cortado com
// reticencias. Aqui, onde quer que esse valor apareca na tela do OHIF, ele
// passa a ser mostrado INTEIRO (sem reticencias) e ganha um botao "Copiar"
// que copia o valor exato. Nada muda no arquivo DICOM nem nos dados do OHIF
// - so a apresentacao. O OHIF so troca o conteudo quando abre/fecha o menu;
// um observador de mudancas da pagina reaplica (com espera curta).
// ---------------------------------------------------------------------
;(function () {
  var PADRAO = /^RADIX-[0-9A-F]{6,}$/i;

  function copiar(valor, botao) {
    function ok() {
      botao.textContent = 'Copiado ✓';
      setTimeout(function () { botao.textContent = 'Copiar'; }, 1500);
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(valor).then(ok, function () { copiarAntigo(valor) && ok(); });
        return;
      }
    } catch (e) { /* tenta o jeito antigo */ }
    if (copiarAntigo(valor)) ok();
  }

  function copiarAntigo(valor) {
    try {
      var campo = document.createElement('textarea');
      campo.value = valor;
      campo.setAttribute('readonly', '');
      campo.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(campo);
      campo.select();
      var feito = document.execCommand('copy');
      document.body.removeChild(campo);
      return feito;
    } catch (e) { return false; }
  }

  function soltar(el) {
    // tira o corte com reticencias do proprio elemento e de ate 3 "pais"
    // estreitos (as classes do OHIF limitam a largura em mais de um nivel)
    var alvo = el;
    for (var i = 0; i < 4 && alvo && alvo !== document.body; i++) {
      alvo.style.maxWidth = 'none';
      alvo.style.overflow = 'visible';
      alvo.style.textOverflow = 'clip';
      alvo = alvo.parentElement;
    }
    el.style.whiteSpace = 'nowrap';
    el.style.userSelect = 'text';
  }

  function tratar() {
    if (!document.body) return;
    var caminho = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var achados = [];
    var no;
    while ((no = caminho.nextNode())) {
      var texto = (no.nodeValue || '').trim();
      if (texto.length < 12 || texto.length > 64 || !PADRAO.test(texto)) continue;
      var el = no.parentElement;
      if (el && !el.closest('[data-radix-id-copiar]')) achados.push({ el: el, valor: texto });
    }
    achados.forEach(function (a) {
      var el = a.el;
      if (el.getAttribute('data-radix-id') === a.valor) return;
      el.setAttribute('data-radix-id', a.valor);
      el.title = a.valor;
      soltar(el);
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Copiar';
      b.setAttribute('data-radix-id-copiar', '1');
      b.setAttribute('aria-label', 'Copiar o identificador ' + a.valor);
      b.style.cssText = 'margin-left:6px;padding:0 8px;height:20px;border-radius:999px;border:1px solid #2dd4bf88;background:#020617cc;color:#ccfbf1;font:11px system-ui;cursor:pointer;vertical-align:middle';
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        copiar(a.valor, b);
      });
      el.insertAdjacentElement('afterend', b);
    });
  }

  var espera = null;
  function agendar() {
    if (espera) return;
    espera = setTimeout(function () { espera = null; tratar(); }, 150);
  }
  function ligar() {
    if (!document.body) { setTimeout(ligar, 300); return; }
    try { new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true, characterData: true }); } catch (e) { /* sem observador */ }
    agendar();
  }
  ligar();
})();

// ---------------------------------------------------------------------
// OHIF EM PORTUGUES (06/12/2026, relatorio de teste BUG-22 e BUG-31;
// refeito em 07/12/2026 depois da reconferencia, item C-6).
// 1) idioma pt-BR do proprio OHIF (preferencia de idioma guardada so neste
//    endereco do visualizador; nada pessoal);
// 2) os textos que o OHIF nao traduz sao trocados na tela (listas abaixo);
//    no canto da imagem, "W:" e "L:" viram "Larg." e "Nív." (largura e nivel
//    da janela, os mesmos nomes da Estacao) e as datas em ingles viram
//    dia/mes/ano;
// 3) a tecla Delete apaga a medida selecionada (antes so pelo menu).
//
// IMPORTANTE - de onde vem cada nome usado aqui: a primeira versao (PR 313)
// foi escrita para um OHIF IMAGINADO ("W: 255 L: 128" num texto so e um
// comando "deleteActiveAnnotation") e nao funcionou na producao. Tudo abaixo
// foi conferido no OHIF 3.9.2 DE VERDADE, na bancada
// auditoria/ferramentas/ohif-bancada (ver o LEIA-ME de la). Antes de mexer
// aqui, rode a bancada; ela diz se a mudanca funciona no visualizador real.
// ---------------------------------------------------------------------
;(function () {
  try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'pt-BR'); } catch (e) { /* sem armazenamento: segue em ingles */ }

  var EXATOS = {
    'Track measurements for this series?': 'Acompanhar as medidas desta série?',
    'No, do not ask again': 'Não, não perguntar de novo',
    'Delete measurement': 'Apagar medida',
    'Add Label': 'Adicionar rótulo',
    'Patient': 'Paciente',
    'Measurements': 'Medidas',
    'No tracked measurements': 'Nenhuma medida',
    'Loading...': 'Carregando…',
    // menu da regua (vistos em ingles na bancada, 07/12/2026)
    // ("Annotation" nao esta aqui: depende de onde aparece - ver POR_LUGAR)
    'Freehand ROI': 'Área à mão livre',
    'Spline ROI': 'Área por curva',
    'Livewire tool': 'Contorno assistido',
    // menu "mais ferramentas"
    'Reset View': 'Restaurar a vista',
    'Flip Horizontal': 'Espelhar na horizontal',
    'Image Slice Sync': 'Sincronizar cortes',
    'Reference Lines': 'Linhas de referência',
    'Image Overlay': 'Textos sobre a imagem',
    'Cobb Angle': 'Ângulo de Cobb',
    'Zoom-in': 'Lupa',
    'Calibration': 'Calibrar por linha',
    'Dicom Tag Browser': 'Dados DICOM da imagem',
    'Magnify Probe': 'Lupa com valor do ponto',
    'Ultrasound Directional': 'Direcional (ultrassom)',
    'Window Level Region': 'Janela por região',
    // dicas dos botoes e titulos dos paineis
    'Window Level': 'Janela (brilho e contraste)',
    'More Measure Tools': 'Mais ferramentas de medida',
    'More Tools': 'Mais ferramentas',
    '3D Rotate': 'Girar em 3D',
    'Capture': 'Capturar imagem',
    'Select a 3D viewport to enable this tool': 'Abra uma vista 3D para usar esta ferramenta',
    'Select an MPR viewport to enable this tool': 'Abra uma vista MPR para usar esta ferramenta',
    'Studies': 'Estudos',
    'Segmentations': 'Segmentações',
    // painel de medidas ("Create SR" nao e traduzido: o botao e escondido - ver ESCONDER)
    'Delete All': 'Apagar todas',
    '(empty)': '(sem rótulo)',
    // dialogo "Calibrar por linha"
    'Actual Physical distance (mm)': 'Distância real (mm)'
  };
  // "No", "Yes", "Save"... so dentro de dialogos (a palavra solta pode ter
  // outro sentido). No OHIF 3.9.2 ha dois tipos de dialogo: a janela comum
  // (role="dialog") e a caixa arrastavel das anotacoes (.DraggableItem), que
  // NAO tem role="dialog" (visto na bancada).
  var DIALOGO = '[role="dialog"],.modal,[data-cy="modal"],.DraggableItem';
  var NOS_DIALOGOS = { 'No': 'Não', 'Yes': 'Sim', 'Cancel': 'Cancelar', 'Save': 'Salvar', 'Annotation': 'Anotação' };
  // "Annotation" fora de dialogo e o nome da ferramenta no menu da regua
  var FORA_DE_DIALOGO = { 'Annotation': 'Seta com texto' };
  // Decisao D14 (07/12/2026): tres nomes da traducao do PROPRIO OHIF passam a
  // ser os do Radix (os mesmos da Estacao). So no menu das ferramentas e na
  // dica dos botoes: fora dali "Tamanho" e "Prova" podem ter outro sentido.
  var NA_BARRA = { 'Tamanho': 'Distância', 'Prova': 'Valor do ponto', 'Navegar Stacks': 'Passar as imagens' };
  var BARRA = '.tooltip,[data-cy$="-list-menu"]';
  // Decisao D10 (07/12/2026): o botao "Create SR" do painel de medidas tenta
  // GRAVAR um objeto no estudo (um relatorio DICOM com as medidas). O Radix
  // nao emite laudos, e a portaria das imagens so deixa gravar quem e
  // administrador (os demais recebiam erro). O botao sai da tela e do
  // teclado. A protecao de verdade continua sendo a portaria, no servidor.
  var ESCONDER = { 'Create SR': true };
  // dicas escritas dentro dos campos (atributo placeholder)
  var DICAS_DE_CAMPO = { 'Enter label': 'Digite o texto' };
  // titulo do painel de medidas: "Measurements (3)"
  var TITULO_MEDIDAS = /^Measurements \((\d+)\)$/;
  // No canto da imagem o OHIF 3.9.2 escreve a janela em QUATRO pedacos
  // separados: "W:" "255" "L:" "128". So troca ali (fora dali "L:" pode ser
  // outra coisa, como o lado esquerdo).
  var NO_CANTO = { 'W:': 'Larg.', 'L:': 'Nív.' };
  // Datas: "Jan 1, 2026" (canto da imagem) e "01-Jan-2026" (lista de series)
  var MESES = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
  var NOMES_MESES = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
  var DATA_CANTO = new RegExp('^(' + NOMES_MESES + ') (\\d{1,2}), (\\d{4})$');
  var DATA_LISTA = new RegExp('^(\\d{2})-(' + NOMES_MESES + ')-(\\d{4})$');

  function dataEmPortugues(texto) {
    var m = DATA_CANTO.exec(texto);
    if (m) return (m[2].length === 1 ? '0' + m[2] : m[2]) + '/' + MESES[m[1]] + '/' + m[3];
    m = DATA_LISTA.exec(texto);
    if (m) return m[1] + '/' + MESES[m[2]] + '/' + m[3];
    return null;
  }

  function traduzir() {
    if (!document.body) return;
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), no;
    while ((no = w.nextNode())) {
      var bruto = no.nodeValue || '', texto = bruto.trim();
      if (!texto || texto.length > 60) continue;
      var pai = no.parentElement;
      var tem = function (lista) { return Object.prototype.hasOwnProperty.call(lista, texto); };
      if (tem(ESCONDER)) {
        var botaoDoTexto = pai && pai.closest('button');
        if (botaoDoTexto && botaoDoTexto.style.display !== 'none') {
          botaoDoTexto.style.display = 'none';
          botaoDoTexto.setAttribute('aria-hidden', 'true');
          botaoDoTexto.tabIndex = -1;
        }
        continue;
      }
      var emDialogo = !!(pai && pai.closest(DIALOGO));
      var novo = tem(EXATOS) ? EXATOS[texto] : null;
      if (!novo && emDialogo && tem(NOS_DIALOGOS)) novo = NOS_DIALOGOS[texto];
      if (!novo && !emDialogo && tem(FORA_DE_DIALOGO)) novo = FORA_DE_DIALOGO[texto];
      if (!novo && pai && tem(NO_CANTO) && pai.closest('.viewport-overlay')) novo = NO_CANTO[texto];
      if (!novo && pai && tem(NA_BARRA) && pai.closest(BARRA)) novo = NA_BARRA[texto];
      if (!novo) novo = dataEmPortugues(texto);
      if (!novo) {
        var m = TITULO_MEDIDAS.exec(texto);
        if (m) novo = 'Medidas (' + m[1] + ')';
      }
      if (novo && novo !== texto) no.nodeValue = bruto.replace(texto, novo);
    }
    // dicas dentro dos campos dos dialogos (o que a pessoa digitou nao e tocado)
    var campos = document.querySelectorAll('input[placeholder],textarea[placeholder]');
    for (var i = 0; i < campos.length; i++) {
      var dica = campos[i].getAttribute('placeholder');
      if (Object.prototype.hasOwnProperty.call(DICAS_DE_CAMPO, dica)) campos[i].setAttribute('placeholder', DICAS_DE_CAMPO[dica]);
    }
  }
  var pendente = false;
  function agendar() {
    if (pendente) return;
    pendente = true;
    setTimeout(function () { pendente = false; traduzir(); }, 150);
  }
  function ligar() {
    if (!document.body) { setTimeout(ligar, 200); return; }
    try { new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true, characterData: true }); } catch (e) { /* sem observador */ }
    agendar();
  }
  ligar();

  // TECLA DELETE: apaga a(s) medida(s) selecionada(s).
  // No OHIF 3.9.2 (conferido na bancada):
  //  - window.cornerstoneTools.annotation.selection.getAnnotationsSelected()
  //    devolve os identificadores dos desenhos selecionados;
  //  - o identificador do desenho e o mesmo da medida;
  //  - window.services.measurementService.remove(id) apaga a medida da lista
  //    E o desenho da imagem (e o caminho do proprio menu "Apagar medida").
  // Desenho que nao e medida sai pelo estado das anotacoes e a imagem e
  // redesenhada.
  function apagarSelecionadas() {
    var ferramentas = window.cornerstoneTools, servicos = window.services;
    if (!ferramentas || !servicos) return; // visualizador ainda carregando
    var selecionadas = (ferramentas.annotation.selection.getAnnotationsSelected() || []).slice();
    if (!selecionadas.length) return;
    var medidas = servicos.measurementService, redesenhar = false;
    selecionadas.forEach(function (id) {
      if (medidas && typeof medidas.getMeasurement === 'function' && typeof medidas.remove === 'function' && medidas.getMeasurement(id)) {
        medidas.remove(id);
      } else {
        ferramentas.annotation.state.removeAnnotation(id);
        redesenhar = true;
      }
    });
    if (redesenhar) servicos.cornerstoneViewportService.getRenderingEngine().render();
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Delete') return;
    var alvo = ev.target;
    // digitando num campo, Delete e do campo; com um dialogo aberto, nao mexe no que esta atras
    if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable)) return;
    if (alvo && typeof alvo.closest === 'function' && alvo.closest(DIALOGO)) return;
    try { apagarSelecionadas(); } catch (e) { /* visualizador de outra versao: Delete simplesmente nao faz nada */ }
  });
})();

// ---------------------------------------------------------------------
// MEDIDA SEM ESCALA (07/12/2026; relatorio de teste BUG-16; decisao D5 de
// 06/12/2026: "provisoriamente, sem escala confiavel, nao mostrar
// milimetros" nas radiografias 2D).
//
// O problema: quando a imagem nao traz o tamanho do pixel (radiografia
// enviada por foto, por exemplo), o OHIF 3.9.2 assume 1 pixel = 1 mm e a
// regua escreve "mm". Era o "1380 mm" do relatorio de teste.
//
// A saida: o proprio Cornerstone (o motor de imagens do OHIF) tem um jeito
// de saber que uma imagem nao tem escala: a calibracao do tipo
// "Uncalibrated". Com ela, a regua escreve "px" e as areas "px²". O Radix
// so AVISA o Cornerstone, pela porta dos "provedores de metadados"
// (cornerstone.metaData.addProvider), respondendo a pergunta
// "calibratedPixelSpacing" para as imagens sem tamanho de pixel.
//
// O que NAO muda:
//  - imagem com tamanho de pixel (PixelSpacing ou ImagerPixelSpacing) e
//    ultrassom: o Radix fica calado e o OHIF mede como sempre mediu;
//  - a ferramenta "Calibrar por linha" do OHIF: ela responde a mesma
//    pergunta com prioridade 0; a do Radix e -1, entao a calibracao que a
//    pessoa faz na tela VENCE (a regua passa a mostrar "mm User");
//  - nada e gravado: nem na imagem, nem no servidor.
//
// AVISO EM CIMA DA IMAGEM (decisoes D15 e D9 do responsavel, 07/12/2026).
// Um texto curto, no canto de baixo de cada imagem, acima da janela
// (Larg./Nív.), diz de onde vem a unidade da regua:
//  - imagem sem escala ............ "Imagem sem escala: medidas em pixels"
//  - radiografia de aparelho que so traz o tamanho do pixel NO DETECTOR
//    (ImagerPixelSpacing, sozinho ou repetido no PixelSpacing): a regua
//    continua em mm, e o aviso lembra que a ampliacao da projecao nao foi
//    corrigida ......... "Medidas em mm no detector (ampliação não corrigida)"
//  - imagem com escala do exame, escala ja corrigida no aparelho,
//    ultrassom, ou depois que a pessoa calibra pela linha: nenhum aviso.
// O aviso nao pega o mouse (da para medir por cima dele).
//
// Tudo isto foi conferido no OHIF 3.9.2 DE VERDADE (bancada
// auditoria/ferramentas/ohif-bancada). A tentativa anterior (PR 310) tirava
// o tamanho do pixel dos metadados esperando "px" - sem conferir no OHIF de
// verdade - e nao funcionou. Antes de mexer aqui, rode a bancada.
// ---------------------------------------------------------------------
;(function () {
  // Sempre o MESMO objeto: o Cornerstone compara por identidade para saber
  // se a calibracao de uma imagem mudou.
  var SEM_ESCALA = Object.freeze({ type: 'Uncalibrated' });

  function doisPositivos(v) {
    return Array.isArray(v) && v.length >= 2 && Number(v[0]) > 0 && Number(v[1]) > 0;
  }

  // true = a imagem nao traz nenhuma escala (e nao e ultrassom, que tem regra propria)
  function semEscala(cs, imageId) {
    var inst = cs.metaData.get('instance', imageId);
    if (!inst) return false;
    if (doisPositivos(inst.PixelSpacing) || doisPositivos(inst.ImagerPixelSpacing)) return false;
    if (inst.SequenceOfUltrasoundRegions) return false;
    return true;
  }

  var AVISO_SEM_ESCALA = 'Imagem sem escala: medidas em pixels';
  var AVISO_DETECTOR = 'Medidas em mm no detector (ampliação não corrigida)';

  function mesmoPar(a, b) {
    return Math.abs(Number(a[0]) - Number(b[0])) < 1e-6 && Math.abs(Number(a[1]) - Number(b[1])) < 1e-6;
  }

  // Que aviso a imagem deste quadro pede ('' = nenhum)
  function avisoDaEscala(cs, quadro) {
    var imageId = quadro.getCurrentImageId && quadro.getCurrentImageId();
    if (!imageId) return '';
    // a pessoa calibrou pela linha: a regua ja mostra "mm User"
    if (quadro.calibration && quadro.calibration.type === 'User') return '';
    var inst = cs.metaData.get('instance', imageId);
    if (!inst || inst.SequenceOfUltrasoundRegions) return '';
    var doExame = doisPositivos(inst.PixelSpacing), doDetector = doisPositivos(inst.ImagerPixelSpacing);
    if (!doExame && !doDetector) return AVISO_SEM_ESCALA;
    if (doDetector && (!doExame || mesmoPar(inst.PixelSpacing, inst.ImagerPixelSpacing))) return AVISO_DETECTOR;
    return '';
  }

  function quadrosDePilha(cs) {
    var lista = [];
    var motores = typeof cs.getRenderingEngines === 'function' ? cs.getRenderingEngines() || [] : [];
    motores.forEach(function (motor) {
      var quadros = motor && typeof motor.getStackViewports === 'function' ? motor.getStackViewports() || [] : [];
      quadros.forEach(function (quadro) { lista.push(quadro); });
    });
    return lista;
  }

  // Poe, troca ou tira o aviso de cada imagem (chamado uma vez por segundo)
  function atualizarAvisos(cs) {
    quadrosDePilha(cs).forEach(function (quadro) {
      try {
        var caixa = quadro.element;
        if (!caixa) return;
        var texto = avisoDaEscala(cs, quadro);
        var aviso = null;
        for (var i = 0; i < caixa.children.length; i++) {
          if (caixa.children[i].className === 'radix-aviso-escala') { aviso = caixa.children[i]; break; }
        }
        if (!texto) { if (aviso) aviso.remove(); return; }
        if (!aviso) {
          aviso = document.createElement('div');
          aviso.className = 'radix-aviso-escala';
          aviso.setAttribute('role', 'note');
          aviso.style.cssText = 'position:absolute;left:10px;bottom:32px;z-index:6;pointer-events:none;border-radius:999px;padding:1px 9px;background:rgba(120,53,15,.85);color:#fde68a;font:600 11px Inter,system-ui,sans-serif;white-space:nowrap;max-width:calc(100% - 20px);overflow:hidden;text-overflow:ellipsis;box-sizing:border-box';
          if (getComputedStyle(caixa).position === 'static') caixa.style.position = 'relative';
          caixa.appendChild(aviso);
        }
        if (aviso.textContent !== texto) aviso.textContent = texto;
      } catch (e) { /* quadro fechando: fica para a proxima volta */ }
    });
  }

  // Se alguma imagem ja estava na tela quando o aviso ao Cornerstone foi
  // registrado, o quadro refaz a conta da calibracao (a mesma chamada que a
  // ferramenta "Calibrar por linha" usa). Nao muda zoom, posicao nem janela.
  function acertarOQueJaEstaNaTela(cs) {
    quadrosDePilha(cs).forEach(function (quadro) {
      try {
        var imageId = quadro.getCurrentImageId && quadro.getCurrentImageId();
        if (!imageId || quadro.calibration) return;
        if (cs.metaData.get('calibratedPixelSpacing', imageId) === SEM_ESCALA) quadro.calibrateSpacing(imageId);
      } catch (e) { /* quadro fechando: o proximo que abrir ja pega o aviso */ }
    });
  }

  var relogio = setInterval(function () {
    var cs = window.cornerstone;
    if (!cs) return; // o visualizador ainda esta carregando
    clearInterval(relogio);
    try {
      if (!cs.metaData || typeof cs.metaData.addProvider !== 'function') return; // outra versao: nao mexe
      cs.metaData.addProvider(function (tipo, imageId) {
        if (tipo !== 'calibratedPixelSpacing') return undefined;
        try { return semEscala(cs, imageId) ? SEM_ESCALA : undefined; } catch (e) { return undefined; }
      }, -1);
      acertarOQueJaEstaNaTela(cs);
      setInterval(function () {
        try { atualizarAvisos(cs); } catch (e) { /* sem o aviso, a regua continua certa */ }
      }, 1000);
    } catch (e) { /* sem o aviso, o visualizador segue como era */ }
  }, 50);
})();
