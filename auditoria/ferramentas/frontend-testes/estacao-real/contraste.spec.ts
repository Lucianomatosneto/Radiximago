// RDX-126 e RDX-079: a Pintura e as Imagens selecionadas sao escuras nos dois temas. Com o Radix
// no tema claro, parte das cores vinha de la: texto claro sobre fundo claro, e azul-escuro sobre preto.
import { expect, test } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { ilegiveis, ilegiveisNaFoto } from './legivel'
import { abrirImagemSalva } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: Imagens selecionadas, Estação e Pintura com texto legível`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.emulateMedia({ colorScheme: tema })
    await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'periapical', orthanc_reference_id: 55 })
    await expect(page.locator('[data-visualizacao-selecionadas]')).toBeVisible()
    await foto(page, `rdx-079-selecionadas-${tema}`)
    expect.soft(await ilegiveis(page, '[data-visualizacao-selecionadas]'), 'Imagens selecionadas').toEqual([])
    await abrirEstacao(page, `${CALIBRADO}.1`, false)
    expect(await page.evaluate(() => document.documentElement.classList.contains('light'))).toBe(tema === 'light')
    expect.soft(await ilegiveis(page, '[data-estacao]'), 'Estação').toEqual([])
    await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
    await expect(page.locator('[data-pintura]')).toBeVisible()
    await foto(page, `rdx-126-pintura-${tema}`)
    expect.soft(await ilegiveis(page, '[data-estacao]'), 'Pintura').toEqual([])
  })
}

// o login divide parte dessas cores: o cinza mais claro apagava o texto de exemplo dos campos dele
test('o login continua com as cores dele', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/login')
  const cores = await page.locator('.tela-login').first().evaluate((el) => { 
    const amostra = el.appendChild(document.createElement('i'))
    amostra.style.color = 'var(--color-slate-500)'
    return [getComputedStyle(amostra).color, getComputedStyle(el).colorScheme]
  })
  expect(cores).toEqual(['rgb(100, 116, 139)', 'light'])
})

// RDX-161: o visualizador que passa as imagens selecionadas segue o tema; a ficha dele, tambem
for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: a ficha ao lado da imagem, no visualizador em sequência, com texto legível`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: tema })
    await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: 80 })
    await page.locator('[data-celula="0"]').dblclick()
    const ficha = page.getByText(/^Curadoria da imagem #1/i).first()
    await expect(ficha).toBeVisible()
    await foto(page, `rdx-161-ficha-${tema}`)
    await ficha.evaluate((el) => el.closest('.fixed, [role="dialog"], aside')!.setAttribute('data-ficha-ensaio', ''))
    expect(await ilegiveis(page, '[data-ficha-ensaio]')).toEqual([])
  })
}

// RDX-162: no tema claro, o texto de exemplo dos campos e o link "Conheca" quase nao se liam
for (const tema of ['light', 'dark'] as const) for (const [width, height] of [[1278, 808], [1920, 1000], [390, 844]] as const) {
  test(`tema ${tema}, ${width} x ${height}: login com texto, campos e links legíveis`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
    await page.goto('/login')
    await page.locator('#email').waitFor()
    const conferir = async (momento: string) => {
      for (const fim of [false, true]) {
        await page.evaluate((f) => window.scrollTo(0, f ? document.documentElement.scrollHeight : 0), fim)
        if (fim) await expect(page.getByRole('link', { name: 'Conheça o Rádix Imago' })).toBeInViewport({ ratio: 1 })
        await page.waitForTimeout(400) // a pagina para de rolar e o campo termina a transicao
        expect.soft(await ilegiveisNaFoto(page, '.tela-login'), `${momento}, ${fim ? 'fim' : 'alto'} da página`).toEqual([])
      }
    }
    await conferir('campos vazios')
    await foto(page, `rdx-162-login-${tema}-${width}`)
    await page.locator('#email').fill('ensaio@bancada.example')
    await page.locator('#senha').fill('ensaio')
    await page.locator('#senha').blur()
    await conferir('campos preenchidos')
  })
}
