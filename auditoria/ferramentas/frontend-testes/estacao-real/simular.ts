// Respostas do servidor que a bancada nao tem (fichas e pintura), simuladas no navegador.
import type { Page, Route } from '@playwright/test'

export function responder(r: Route, corpo: unknown) {
  return r.fulfill({
    status: 200,
    headers: {
      'access-control-allow-origin': r.request().headers().origin ?? 'http://127.0.0.1:3790',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
    },
    ...(Buffer.isBuffer(corpo) ? { contentType: 'image/png', body: corpo } : { contentType: 'application/json', body: JSON.stringify(corpo) }),
  })
}

/** uma imagem salva em "Minhas imagens", ligada a um exame da bancada; abre a tela de imagens selecionadas */
export async function abrirImagemSalva(page: Page, estudo: string, extra: object = {}) {
  await page.route('**/saved-images/', (r) => responder(r, { itens: [{
    curation_id: 101, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: 'Imagem sintética.', salvo_em: '2026-11-01T10:00:00Z',
    viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${estudo}`, marcacoes: [], dentes: [36], ...extra,
  }] }))
  await page.goto('/minhas-imagens')
  // "Selecionar imagem #1", em qualquer idioma; pelo teclado: com o mouse em cima, o cartao cresce e a caixa muda de lugar no meio do clique
  await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
  await page.getByRole('button', { name: /▶/ }).click()
}
