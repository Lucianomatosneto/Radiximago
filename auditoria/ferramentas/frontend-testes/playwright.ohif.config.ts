// BANCADA DO VISUALIZADOR: testes no OHIF DE VERDADE (07/12/2026).
//
// O Playwright liga a bancada (auditoria/ferramentas/ohif-bancada/servir.sh),
// abre o OHIF num navegador de verdade com a configuracao do Radix e confere o
// que o Radix muda nele (traducoes, tecla Delete, regua).
//
// Como rodar (a partir desta pasta):
//   npm run ohif
// No computador de quem desenvolve pode-se usar o Chrome ja instalado:
//   PLAYWRIGHT_CHROME_DO_SISTEMA=/caminho/do/chrome npm run ohif
// Precisa de internet na primeira vez (baixa o pacote do OHIF) e de um Python
// com pydicom e numpy (PYTHON=/caminho/do/python, se nao for o python3 comum).
//
// Desde 07/12/2026 (decisao D13) roda tambem no GitHub, em todo pedido de
// mescla: .github/workflows/testes-visualizador.yml (7a verificacao).
// Leia auditoria/ferramentas/ohif-bancada/LEIA-ME.md.
import { defineConfig } from '@playwright/test'

const PORTA = process.env.OHIF_BANCADA_PORTA || '8765'

export default defineConfig({
  testDir: './ohif-real',
  timeout: 120_000,
  retries: 1,
  workers: 1, // um visualizador por vez (o desenho por software e pesado)
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    viewport: { width: 1400, height: 800 },
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROME_DO_SISTEMA ? { executablePath: process.env.PLAYWRIGHT_CHROME_DO_SISTEMA } : {}),
      // o OHIF desenha com WebGL; em maquina sem placa de video (servidor de
      // testes) o navegador usa o desenho por software
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'bash ../ohif-bancada/servir.sh',
    url: `http://127.0.0.1:${PORTA}/app-config.js`,
    reuseExistingServer: false,
    timeout: 300_000, // a primeira vez baixa o OHIF
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
