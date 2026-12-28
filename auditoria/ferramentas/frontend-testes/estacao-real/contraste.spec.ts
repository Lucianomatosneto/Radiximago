// RDX-126 e RDX-079: a Pintura e as Imagens selecionadas sao escuras nos dois temas. Com o Radix
// no tema claro, parte das cores vinha de la: texto claro sobre fundo claro, e azul-escuro sobre preto.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { ilegiveis, ilegiveisNaFoto } from './legivel'
import { abrirImagemSalva, responder } from './simular'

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

// RDX-162: no tema claro, o texto de exemplo dos campos e o link "Conheca" quase nao se liam; no
// celular, o globo passa por tras de todos os textos
const TAMANHOS = [[1278, 808], [1920, 1000], [1024, 700], [390, 844]] as const
async function abrirLogin(page: Page, tema: 'light' | 'dark', width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
  await page.goto('/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500) // o globo aparece depois dos textos
}
async function conferirLogin(page: Page, momento: string) {
  for (const fim of [false, true]) {
    // no celular rola a pagina; no computador, a coluna da esquerda
    await page.locator('.tela-login section').evaluate((coluna, f) => { for (const e of [coluna, document.documentElement]) e.scrollTop = f ? e.scrollHeight : 0 }, fim)
    if (fim) await expect(page.locator('a[href="/conheca"]')).toBeInViewport({ ratio: 1 })
    await page.waitForTimeout(400) // a pagina para de rolar e o campo termina a transicao
    // repete ate 20 s: no GitHub, na tela grande, as letras ainda saiam na foto. Defeito de verdade continua la
    await expect.configure({ soft: true }).poll(() => ilegiveisNaFoto(page, '.tela-login'), { message: `${momento}, ${fim ? 'fim' : 'alto'} da página`, timeout: 20_000 }).toEqual([])
  }
}
async function entrar(page: Page) {
  await page.locator('#email').fill('ensaio@bancada.example')
  await page.locator('#senha').fill('ensaio')
}

for (const tema of ['light', 'dark'] as const) for (const [width, height] of TAMANHOS) {
  test(`tema ${tema}, ${width} x ${height}: login com texto, campos e links legíveis`, async ({ page }) => {
    await abrirLogin(page, tema, width, height)
    await conferirLogin(page, 'campos vazios')
    await foto(page, `rdx-162-login-${tema}-${width}`)
    await entrar(page)
    await page.locator('#senha').blur()
    await conferirLogin(page, 'campos preenchidos')
  })
}

// os textos em frances sao os mais longos, e vao mais longe sobre o verde claro
test('login em francês, 1024 x 700: links legíveis', async ({ page }) => {
  await abrirLogin(page, 'light', 1024, 700)
  await page.getByRole('button', { name: 'FR', exact: true }).click()
  await expect(page.getByText('Inscrire votre institution')).toBeVisible()
  await conferirLogin(page, 'francês')
})

const QR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1 1h3v3H1z"/></svg>')}`
for (const tema of ['light', 'dark'] as const) for (const [width, height] of [[1278, 808], [390, 844]] as const) {
  test(`tema ${tema}, ${width} x ${height}: as duas etapas do login legíveis`, async ({ page }) => {
    let tipo = 'codigo'
    await page.route('**/auth/login', (r) => responder(r, { segundo_fator: tipo, desafio: 'desafio-de-ensaio' }))
    await page.route('**/auth/login/cadastro-mfa/iniciar', (r) => responder(r, { segredo: 'ABCDEFGHIJKLMNOP', qr_code: QR }))
    await page.route('**/auth/login/cadastro-mfa/confirmar', (r) => responder(r, { perfil: 'curador', codigos_recuperacao: ['AAAA-1111', 'BBBB-2222', 'CCCC-3333', 'DDDD-4444'] }))
    await abrirLogin(page, tema, width, height)
    await entrar(page)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.locator('#codigo-segundo-fator')).toBeVisible()
    await conferirLogin(page, 'código')
    await page.getByRole('button', { name: 'Voltar' }).click()
    tipo = 'cadastro'
    await entrar(page)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByAltText(/QR/)).toBeVisible()
    await conferirLogin(page, 'cadastro do aplicativo')
    await foto(page, `rdx-162-cadastro-${tema}-${width}`)
    await page.locator('#codigo-segundo-fator').fill('123456')
    await page.getByRole('button', { name: 'Confirmar' }).click()
    await expect(page.getByText('AAAA-1111')).toBeVisible()
    await conferirLogin(page, 'códigos de recuperação')
    await foto(page, `rdx-162-codigos-${tema}-${width}`)
  })
}

test('RDX-162: o seletor de idioma se lê em "Conheça", no tema claro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto('/conheca')
  const idiomas = page.getByRole('button', { name: 'EN', exact: true }).locator('..')
  await expect(idiomas).toBeVisible()
  await idiomas.evaluate((e) => e.setAttribute('data-idiomas-ensaio', ''))
  expect(await ilegiveisNaFoto(page, '[data-idiomas-ensaio]')).toEqual([])
})
