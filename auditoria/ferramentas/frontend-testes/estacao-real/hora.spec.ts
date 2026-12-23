// RDX-082: servidor das telas em UTC (servir.sh) e navegador em outro fuso. O
// "Salvo as" da pintura mostra a hora do computador de quem usa.
import { expect, test } from '@playwright/test'
import { CALIBRADO } from './apoio'
import { abrirImagemSalva, responder } from './simular'

for (const fuso of ['America/Sao_Paulo', 'Asia/Tokyo'])
  test.describe(fuso, () => {
    test.use({ timezoneId: fuso, actionTimeout: 60_000 })
    test('a hora do "Salvo às" é a do navegador', async ({ page }) => {
      const erros: string[] = []
      page.on('console', (m) => { if (/hydrat|Minified React error|ENVIRONMENT_FALLBACK/i.test(m.text())) erros.push(m.text()) })
      page.on('pageerror', (e) => erros.push(e.message))
      await page.goto('/login')
      const png = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 200, height: 200 }).toDataURL('image/png'))
      const seg = { id: 7, curation_id: 101, nome: 'Dente 36', dente: 36, cor: '#56b4e9', largura: 200, altura: 200, mascara: png, atualizado_em: null }
      await page.route('**/search/101/preview**', (r) => responder(r, Buffer.from(png.split(',')[1], 'base64')))
      await page.route('**/segmentacoes-pessoais/ficha/101', (r) => responder(r, { itens: [seg] }))
      await page.route('**/segmentacoes-pessoais/7', (r) => responder(r, { ...seg, atualizado_em: new Date().toISOString() }))
      await abrirImagemSalva(page, CALIBRADO)
      await page.getByRole('button', { name: 'Pintar estruturas' }).click()
      await expect(page.getByText(/pixels pintados/)).toBeVisible()
      await page.getByRole('button', { name: /^Pincel/ }).click()
      const r = (await page.locator('[data-pintura]').boundingBox())!
      const agora = () => new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short', timeZone: fuso }).format(new Date())
      const antes = agora()
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
      const aviso = page.getByText(/^Salvo às \d\d:\d\d$/)
      await expect(aviso).toBeVisible()
      // o minuto pode virar no meio do teste
      expect([antes, agora()].map((h) => `Salvo às ${h}`)).toContain(await aviso.innerText())
      expect(erros).toEqual([])
    })
  })
