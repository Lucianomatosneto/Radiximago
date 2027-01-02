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
    await visor.getByRole('slider').fill('0') // abre no corte da marcacao do curador (RDX-343); noutro, o aviso dela tambem ocupa lugar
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

// RDX-334: no celular os amarelos ficam num menu, que abre por cima do quadro; a barra da marcacao
// pessoal cabe no quadro. Uma carga por quantidade, e a janela muda de tamanho
for (const quantas of [1, 2, 4]) {
  test(`celular, ${quantas} ${quantas === 1 ? 'imagem' : 'imagens'}: nenhum controle coberto nem fora do quadro, com o menu e com a marcação pessoal`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: quantas }, (_, k) => imagem(k + 1)) }))
    await page.route('**/annotations/*', (r) => responder(r, { itens: [{ id: 9, forma: 'oval', geometria: { tipo: 'oval', x: 0.4, y: 0.4, largura: 0.2, altura: 0.2 }, descritor_codigo: null, descritor_rotulo: null }] }))
    await page.route('**/vocabulario/sugestoes-multilingue*', (r) => responder(r, { sugestoes: Array.from({ length: 8 }, (_, n) => ({ termo_id: n + 1, termo: `Termo de teste ${n + 1}`, descritor: `T${n + 1}` })) }))
    await page.goto('/minhas-imagens')
    for (let n = 1; n <= quantas; n += 1) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
    await page.getByRole('button', { name: new RegExp(`Ver ${quantas}( |$)`) }).click()
    const visor = page.getByTestId('visor-nativo-2d')
    await expect(visor.getByRole('slider')).toBeVisible({ timeout: 90_000 })
    await visor.getByRole('slider').fill('0') // abre no corte da marcacao do curador (RDX-343); noutro, o aviso dela tambem ocupa lugar
    const quadro = page.locator('[data-celula]').filter({ has: visor })
    const problemas = (so?: string) => quadro.evaluate((c, grupo) => {
      const q = c.getBoundingClientRect()
      const dentro = grupo ? [...c.querySelectorAll(`[data-controles="${grupo}"] button, [data-controles="${grupo}"] input`)] : [...c.querySelectorAll('button, input')]
      const faltas: string[] = dentro.length ? [] : ['nenhum controle']
      for (const e of dentro as HTMLElement[]) {
        if (!e.checkVisibility()) continue
        const r = e.getBoundingClientRect()
        const nome = e.getAttribute('aria-label') ?? e.textContent
        if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) faltas.push(`fora: ${nome}`)
        else if (![[0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8], [0.5, 0.5]].every(([x, y]) => e.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)))) faltas.push(`coberto: ${nome}`)
      }
      return faltas
    }, so)
    for (const [width, height] of [[390, 844], [320, 568], [844, 390], [360, 640], [667, 375]]) {
      await test.step(`${width} x ${height}`, async () => {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(700)
        await foto(page, `rdx-334-${quantas}-${width}`)
        expect.soft(await problemas(), `${width}: fechado`).toEqual([])
        const mais = quadro.getByRole('button', { name: 'Mais controles' })
        if (await mais.count()) {
          await mais.click()
          await foto(page, `rdx-334-${quantas}-${width}-menu`)
          expect.soft(await problemas('menu'), `${width}: menu`).toEqual([])
          await expect(quadro.getByRole('button', { name: 'Fechar os controles' })).toBeFocused()
          await page.keyboard.press('Shift+Tab') // o foco da a volta dentro do menu
          await expect(quadro.getByRole('button', { name: /Tamanho real|Minimizar/ })).toBeFocused()
          await page.keyboard.press('Escape') // fecha so o menu, e o foco volta
          await expect(mais).toBeFocused()
          await mais.click()
          await quadro.getByRole('button', { name: 'Girar a imagem na tela' }).click() // age e fecha
          await expect(mais).toBeVisible()
        }
        await visor.locator(':scope svg > g path').first().dispatchEvent('click')
        await expect(quadro.getByRole('button', { name: 'Remover marcação' })).toBeVisible()
        await foto(page, `rdx-334-${quantas}-${width}-pessoal`)
        expect.soft(await problemas('pessoal'), `${width}: marcação pessoal`).toEqual([])
        if (await mais.count() === 0 && width < 400) expect.soft(await problemas(), `${width}: com a marcação pessoal`).toEqual([])
        // a 1a sugestao do descritor fica ao alcance, dentro do quadro
        await quadro.getByLabel('Descritor oficial (opcional)').fill('teste')
        const primeira = quadro.getByRole('button', { name: 'Termo de teste 1', exact: true })
        await expect(primeira).toBeVisible()
        await foto(page, `rdx-334-${quantas}-${width}-descritor`)
        const dentro = await primeira.evaluate((e) => { const r = e.getBoundingClientRect(); const q = e.closest('[data-celula]')!.getBoundingClientRect(); return r.top >= q.top && r.bottom <= q.bottom + 1 && r.left >= q.left && r.right <= q.right + 1 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })
        if (await mais.count() === 0 && width > 400) await quadro.getByLabel('Descritor oficial (opcional)').fill('') // em quadro comum a lista abre para cima, como antes
        else expect.soft(dentro, `${width}: 1a sugestão`).toBe(true)
        await quadro.locator('[data-controles="pessoal"]').getByRole('button', { name: 'Fechar' }).click()
      })
    }
  })
}
