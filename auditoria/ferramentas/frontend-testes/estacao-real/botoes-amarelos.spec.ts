// RDX-320: em Imagens selecionadas, a fila de botoes amarelos cobria as ferramentas do quadro em
// foco. Com a tomografia, que tem tambem a barra de cortes, e com o motor de verdade.
import { expect, test } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { responder } from './simular'

const MARCA = { id: 'm', tipo: 'oval', x: 0.2, y: 0.2, largura: 0.2, altura: 0.2, achado: 'carie', plano: 'axial', corte: 40 }
const imagem = (n: number) => ({
  curation_id: 100 + n, orthanc_reference_id: 200 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: CALIBRADO, marcacoes: [MARCA], dentes: [36],
})

for (const [width, height] of [[1366, 768], [1046, 661]]) for (const quantas of [1, 4]) {
  test(`${quantas} ${quantas === 1 ? 'imagem' : 'imagens'} em ${width} x ${height}: nenhum botão do quadro fica coberto`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: quantas }, (_, k) => imagem(k + 1)) }))
    await page.goto('/minhas-imagens')
    for (let n = 1; n <= quantas; n += 1) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
    await page.getByRole('button', { name: new RegExp(`Ver ${quantas}( |$)`) }).click()
    const visor = page.getByTestId('visor-nativo-2d')
    await expect(visor.getByRole('slider')).toBeVisible({ timeout: 90_000 })
    const quadro = page.locator('[data-celula]').filter({ has: visor })
    const conferir = async (momento: string) => {
      await foto(page, `rdx-320-${quantas}-${width}-${momento.replaceAll(' ', '-')}`)
      const controles = quadro.locator('button, input')
      expect(await controles.count()).toBeGreaterThan(12)
      for (const c of await controles.all()) {
        if (!(await c.isVisible())) continue
        const nome = (await c.getAttribute('aria-label')) ?? (await c.innerText())
        // os cantos e o meio: nada na frente, e nada fora do quadro
        expect.soft(await c.evaluate((e) => {
          const r = e.getBoundingClientRect()
          return [[0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8], [0.5, 0.5]].every(([x, y]) => {
            const f = document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)
            return !!f && (f === e || e.contains(f) || f.contains(e) && f.tagName === 'LABEL')
          })
        }), `${momento}: ${nome}`).toBe(true)
      }
    }
    await conferir('aberta')
    await quadro.getByRole('button', { name: 'Marcar (pessoal)' }).click() // mais tres botoes
    await conferir('marcando')
    // com a ficha aberta ao lado, os quadros ficam ainda mais estreitos
    await quadro.getByRole('button', { name: 'Informações da imagem escolhida' }).click()
    await page.waitForTimeout(600)
    await conferir('com a ficha')
  })
}
