// BANCADA DA ESTACAO: a Estacao de verdade, num navegador de verdade, com o
// exame sintetico (22/12/2026, RDX-023).
//
// Como rodar (a partir desta pasta):
//   npm run estacao
// O Playwright compila as telas, liga a bancada (../estacao/servir.sh), roda os
// testes e guarda as fotos em auditoria/relatorios/estacao/.
// Leia auditoria/ferramentas/estacao/LEIA-ME.md.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './estacao-real',
  timeout: 240_000, // desenho por software em servidor lento
  expect: { timeout: process.env.CI ? 20_000 : 5_000 }, // o GitHub desenha umas 3 vezes mais devagar
  retries: process.env.CI ? 1 : 0,
  workers: 1, // o desenho por software e pesado: um navegador por vez
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3790',
    viewport: { width: 1400, height: 850 },
    locale: 'pt-BR',
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROME_DO_SISTEMA ? { executablePath: process.env.PLAYWRIGHT_CHROME_DO_SISTEMA } : {}),
      // WebGL por software, para maquina sem placa de video
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'bash ../estacao/servir.sh',
    url: 'http://127.0.0.1:3790/login',
    reuseExistingServer: false,
    timeout: 400_000, // compila as telas antes
    stdout: 'ignore',
    stderr: 'pipe',
    // encerra o servir.sh com aviso, para ele desligar o servidor de imagens
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
})
