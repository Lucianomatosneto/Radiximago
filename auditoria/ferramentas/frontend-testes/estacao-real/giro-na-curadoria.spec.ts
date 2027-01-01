// RDX-323: na Curadoria, depois de gravar um giro, a marcacao continua sobre o mesmo objeto, com
// o motor de verdade. Ela girava duas vezes: na tela, junto com a imagem, e de novo nos numeros.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { responder } from './simular'

// o oval em volta da esfera do exame sintetico (centro 20, 20 e raio 8, num corte de 60 x 60 mm)
const ESFERA = { id: 'e', tipo: 'oval', x: 12 / 60, y: 12 / 60, largura: 16 / 60, altura: 16 / 60, achado: 'carie' }
const FICHA = {
  id: 501, status: 'em_analise', tipo_radiografia: 'periapical', dentes: [36], idade_min: null, idade_max: null, genero: null, marcacoes: [ESFERA],
  achados_detalhe: null, alteracoes_observadas: [], qualidade_tecnica: null, descricao_didatica: null, observacoes_internas: null,
  anonimizacao_validada: true, texto_na_imagem: 'sem_texto', giro_graus: 0,
}

/** brilho no centro da marcacao e num canto do retangulo dela, e onde ela esta em relacao ao meio da imagem */
const marca = (page: Page) => page.evaluate(() => {
  const visor = document.querySelector('[data-testid="visor-nativo-2d"]')!
  const tela = visor.querySelector('canvas')!
  const oval = visor.querySelector(':scope svg > g path')?.getBoundingClientRect()
  if (!oval || !tela.width) return null
  const r = tela.getBoundingClientRect()
  const [cx, cy] = [oval.left + oval.width / 2, oval.top + oval.height / 2]
  const tom = (x: number, y: number) => tela.getContext('2d')!.getImageData(Math.round((x - r.left) * tela.width / r.width), Math.round((y - r.top) * tela.height / r.height), 1, 1).data[0]
  return { naEsfera: tom(cx, cy) > 90 && tom(oval.left + 1, oval.top + 1) < 40, lado: [Math.sign(cx - (r.left + r.width / 2)), Math.sign(cy - (r.top + r.height / 2))] }
})

test('gravar 90, 180 e 270 graus, e voltar: a marcação continua sobre a esfera', async ({ page }) => {
  let gravados = 0
  await page.addInitScript(() => localStorage.setItem('radix-guia-laudo-visto', '1'))
  await page.route('**/auth/me', (r) => responder(r, { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }))
  await page.route('**/curation/pending*', (r) => responder(r, { itens: [{ orthanc_reference_id: 301, orthanc_id: 'sintetico-301', resource_type: 'instance', dicomweb_url: null }], total_pendentes: 1, aguardando_recorte: 0 }))
  await page.route('**/curation/reviews/answered', (r) => responder(r, { itens: [] }))
  await page.route('**/macros', (r) => responder(r, { macros: [] }))
  await page.route('**/voz/**', (r) => responder(r, { frases: [], disponivel: true, termos: [] }))
  await page.route('**/curation/301', (r) => responder(r, { curation_id: 501 }))
  await page.route('**/curation/501', (r) => responder(r, FICHA))
  await page.route('**/curation/*/viewer-url', (r) => responder(r, { abrivel: true, viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${CALIBRADO}`, study_instance_uid: CALIBRADO, giro_graus: 0 }))
  await page.route('**/curation/imagem/*/girar', (r) => { gravados += 1; return responder(r, { giro_graus: gravados * 90, mensagem: 'ok' }) })
  await page.goto('/curadoria')
  await page.getByTestId('visor-nativo-2d').getByRole('slider').fill('40', { timeout: 90_000 }) // o meio da esfera
  await expect.poll(() => marca(page)).toEqual({ naEsfera: true, lado: [-1, -1] })

  // o teclado fica com a barra de cortes ate ela perder o foco; R gira para a direita, e Shift+R volta
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  for (const [tecla, lado] of [['r', [1, -1]], ['r', [1, 1]], ['r', [-1, 1]], ['Shift+R', [1, 1]]] as const) {
    const antes = gravados
    await page.keyboard.press(tecla)
    await expect.poll(() => gravados).toBe(antes + 1)
    await expect(page.getByLabel('Posição salva')).toBeVisible()
    await expect.poll(() => marca(page), { message: `giro ${gravados}, com ${tecla}` }).toEqual({ naEsfera: true, lado })
  }
  await foto(page, 'rdx-323-giro-na-curadoria')
})
