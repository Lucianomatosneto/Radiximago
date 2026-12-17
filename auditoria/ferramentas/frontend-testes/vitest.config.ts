// Vitest = executor de testes de funções do frontend (rápido, sem navegador).
// "npm run cobertura" mede quanto do código do frontend (frontend/src) os
// testes exercitam e grava frontend/coverage/lcov.info para o SonarCloud.
//
// Desde 13/11/2026 também roda os TESTES DE TELAS (telas/**/*.test.tsx):
// a tela de verdade é montada num "navegador simulado" (jsdom) com a
// React Testing Library; o servidor é trocado por respostas inventadas.
// Guia do padrão: frontend/testes/LEIA-ME.md.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const modulosFrontend = path.resolve(aqui, '../../../frontend/node_modules')

export default defineConfig({
  // o frontend usa jsx "preserve" (o Next.js transforma); aqui o JSX vira codigo comum
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    // UMA copia so do React: a do frontend (a mesma que a tela usa). Sem isso a
    // Testing Library traria a copia desta pasta e o React reclamaria de
    // "dois Reacts" (hooks quebram). O next/navigation tambem vem do frontend,
    // para o vi.mock dos testes casar com o import da tela.
    alias: [
      { find: /^react$/, replacement: path.join(modulosFrontend, 'react/index.js') },
      { find: /^react\/(.*)$/, replacement: path.join(modulosFrontend, 'react/$1') },
      { find: /^react-dom$/, replacement: path.join(modulosFrontend, 'react-dom/index.js') },
      { find: /^react-dom\/(.*)$/, replacement: path.join(modulosFrontend, 'react-dom/$1') },
      { find: /^next\/navigation$/, replacement: path.join(modulosFrontend, 'next/navigation.js') },
      // ESTACAO DE TRABALHO (30/11/2026): o import dinamico da tela e o motor de
      // imagens vem do frontend, para o vi.mock dos testes casar com o import
      { find: /^next\/dynamic$/, replacement: path.join(modulosFrontend, 'next/dynamic.js') },
      { find: /^@cornerstonejs\/(core|tools|dicom-image-loader|metadata)$/, replacement: path.join(modulosFrontend, '@cornerstonejs/$1') },
      // a Testing Library na versao "import" (ESM): assim os imports dela de
      // react/react-dom tambem passam pelos aliases acima (a versao "require" nao passa)
      { find: /^@testing-library\/react$/, replacement: path.resolve(aqui, 'node_modules/@testing-library/react/dist/@testing-library/react.esm.js') },
      // as traducoes: a mesma copia da tela (o "provedor" do teste e o da tela precisam ser um so)
      { find: /^next-intl$/, replacement: path.join(modulosFrontend, 'next-intl') },
    ],
  },
  test: {
    // telas/*.test.tsx escolhem o ambiente jsdom na 1a linha (// @vitest-environment jsdom)
    include: ['vitest/**/*.test.ts', 'telas/**/*.test.tsx'],
    environment: 'node',
    // Sob carga no CI um teste pode demorar mais que o padrao de 5s do vitest
    // (ainda mais com asyncUtilTimeout de 4s no findBy/waitFor). 20s evita o
    // timeout de teste sem mascarar travamentos de verdade.
    testTimeout: 20000,
    // endereco ficticio do servidor: as telas leem NEXT_PUBLIC_API_URL ao carregar
    env: { NEXT_PUBLIC_API_URL: 'http://api.teste' },
    // pecas visuais que o navegador simulado nao tem (rolar, tema, tela cheia...)
    setupFiles: ['telas/apoio/preparar.ts'],
    // a Testing Library precisa passar pelos aliases acima (copia unica do React)
    server: { deps: { inline: [/@testing-library/] } },
    coverage: {
      provider: 'v8',
      // todo o codigo do frontend entra na conta, inclusive o que nenhum teste toca
      include: ['../../../frontend/src/**/*.{ts,tsx}'],
      // EXCLUSAO DOS MOTORES GRAFICOS (decisao do Luciano, 14/11/2026, PR #75).
      // Os dois arquivos abaixo CONTINUAM no sistema; so saem da CONTA da cobertura:
      // - sao motores puramente decorativos (desenho em canvas 2D e WebGL/Three.js):
      //   o globo e a cena da tela de login, e o mapa-mundi do fundo;
      // - nao tem regra de negocio, nao leem nem gravam dados de pessoas e nao
      //   tocam em dados de pacientes;
      // - nao sao testaveis de forma util por teste automatico (o navegador de
      //   teste, jsdom, nao desenha; simular o canvas inteiro nao provaria o que
      //   a pessoa ve);
      // - sao conferidos visualmente;
      // - a lista e NOMEADA, arquivo por arquivo, SEM curinga, para ninguem
      //   esconder codigo real por engano. Nao acrescentar nada aqui sem decisao
      //   registrada. A mesma lista esta no Sonar (sonar.coverage.exclusions).
      // Documento: auditoria/DECISAO_exclusao_motores_graficos_cobertura_2026-11-14.md
      exclude: [
        '**/*.d.ts',
        '../../../frontend/src/components/login/motorCenaLogin.ts',
        '../../../frontend/src/components/fundo/motorMapaMundi.ts',
      ],
      allowExternal: true,
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: '../../../frontend/coverage',
      // CATRACA: minimo atual (medido em 30/11/2026, Estacao 1a: linhas 88,38%; 17/11/2026, grupos Etapa 3: linhas 86,85%; Etapa 2: 86,60%; Fase 3e: 86,46%; Fase 3c: 85,07%;
      // Fase 3b, ja sem os 2 motores graficos: 76,58% (com eles, 73,12%); PR 3a: 59,43%; Fase 2: 56,17%; Fase 1: 33,39%; Fase 0: 14,77%). Se a cobertura cair abaixo disto, o Vitest com
      // --coverage FALHA (no GitHub: workflow "Testes do frontend"). A cada PR
      // que acrescenta testes, subir estes numeros; nunca baixar sem justificar.
      //
      // MARGEM PARA VARIACAO (17/12/2026): a cobertura varia ~0.1% entre
      // execucoes (statements ja oscilou 86.16%-86.26% com o MESMO codigo,
      // porque alguns trechos assincronos registram ou nao conforme o timing).
      // Com a catraca no piso exato, essa variacao derrubava PRs corretos. Por
      // isso cada numero fica ~0.2-0.4% ABAIXO do medido - folga suficiente
      // para o ruido, e ainda pega regressao de verdade (que costuma ser bem
      // maior). Medido em 17/12: lines 89.05, statements 86.22, branches
      // 80.24, functions 84.43. Ao acrescentar testes, suba os numeros
      // mantendo essa folga.
      thresholds: {
        lines: 88.6,
        statements: 86.0,
        branches: 79.8,
        functions: 84.0,
      },
    },
  },
})
