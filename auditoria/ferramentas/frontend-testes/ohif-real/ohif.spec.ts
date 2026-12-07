// BANCADA DO VISUALIZADOR: o que o Radix muda no OHIF, conferido no OHIF DE VERDADE.
//
// Por que existe: os testes das telas (telas/ohif-*.test.tsx) rodam num
// navegador simulado, SEM o OHIF. Duas correcoes ja passaram neles e falharam
// na producao (PR 310 e PR 313), porque foram escritas para um OHIF imaginado.
// Aqui o OHIF e o de verdade (mesma versao da producao), com o app-config.js
// do repositorio e duas imagens inventadas (nenhum dado de pessoa).
//
// Como rodar: npm run ohif (ver playwright.ohif.config.ts e
// auditoria/ferramentas/ohif-bancada/LEIA-ME.md).
import { expect, test, type Page } from '@playwright/test'

// os mesmos identificadores de auditoria/ferramentas/ohif-bancada/servidor.py
const SEM_ESCALA = '1.2.826.0.1.3680043.10.1337.1' // imagem sem tamanho de pixel
const COM_ESCALA = '1.2.826.0.1.3680043.10.1337.2' // imagem com 0,5 mm por pixel
const SO_DETECTOR = '1.2.826.0.1.3680043.10.1337.3' // radiografia de aparelho: so o pixel do detector (0,2 mm)

/* eslint-disable @typescript-eslint/no-explicit-any -- o OHIF nao tem tipos aqui: sao os objetos que ele deixa na janela */
type Medida = { uid: string; texto: string }

async function abrir(page: Page, estudo: string) {
  await page.goto(`/viewer?StudyInstanceUIDs=${estudo}`)
  // o visualizador montou e a imagem foi desenhada
  await page.waitForFunction(
    () => {
      const cs = (window as any).cornerstone
      return !!cs && cs.getRenderingEngines().some((motor: any) => motor.getViewports().some((v: any) => v.getCurrentImageId && v.getCurrentImageId()))
    },
    null,
    { timeout: 90_000 },
  )
  // o canto da imagem ja mostra a janela (largura 255)
  await expect(page.locator('.viewport-overlay').filter({ hasText: '255' }).first()).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500) // as ferramentas terminam de ligar
}

const medidas = (page: Page): Promise<Medida[]> =>
  page.evaluate(() =>
    (window as any).services.measurementService.getMeasurements().map((m: any) => ({ uid: m.uid, texto: ((m.displayText && m.displayText.primary) || []).join(' ') })),
  )

/** Liga uma ferramenta do OHIF e arrasta o mouse na imagem (posicoes de 0 a 1, em fracao da imagem). */
async function arrastar(page: Page, ferramenta: string, x1: number, y1: number, x2: number, y2: number) {
  await page.evaluate((nome) => (window as any).commandsManager.runCommand('setToolActiveToolbar', { toolName: nome }), ferramenta)
  const quadro = await page.locator('.cornerstone-canvas').first().boundingBox()
  if (!quadro) throw new Error('a imagem nao apareceu')
  const ponto = (x: number, y: number) => [quadro.x + quadro.width * x, quadro.y + quadro.height * y] as const
  await page.mouse.move(...ponto(x1, y1))
  await page.mouse.down()
  await page.mouse.move(...ponto((x1 + x2) / 2, (y1 + y2) / 2), { steps: 8 })
  await page.mouse.move(...ponto(x2, y2), { steps: 8 })
  await page.mouse.up()
}

/** Desenha uma medida de distancia no meio da imagem (de 30% a 70% da largura). */
async function medir(page: Page): Promise<Medida> {
  await arrastar(page, 'Length', 0.3, 0.5, 0.7, 0.5)
  await expect.poll(async () => (await medidas(page)).length, { message: 'a medida nao foi criada' }).toBe(1)
  // o numero so fica pronto quando a imagem e redesenhada: espera ele parar de mudar
  let anterior = ''
  await expect
    .poll(
      async () => {
        const agora = (await medidas(page))[0]?.texto ?? ''
        const parou = agora !== '' && agora === anterior
        anterior = agora
        return parou
      },
      { message: 'o numero da medida nao ficou pronto', intervals: [500] },
    )
    .toBe(true)
  return (await medidas(page))[0]
}

const linhasDesenhadas = (page: Page) => page.evaluate(() => document.querySelectorAll('svg.svg-layer line, svg.svg-layer path').length)

/** Textos que a pessoa esta vendo agora (so os visiveis, dentro da janela). */
const textosVisiveis = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const vistos = new Set<string>()
    const andador = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let no: Node | null
    while ((no = andador.nextNode())) {
      const texto = (no.nodeValue || '').trim()
      const el = no.parentElement
      if (!texto || texto.length > 60 || !el) continue
      const r = el.getBoundingClientRect()
      const estilo = getComputedStyle(el)
      if (r.width < 2 || r.height < 2 || estilo.visibility === 'hidden' || estilo.display === 'none' || Number(estilo.opacity) === 0) continue
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
      vistos.add(texto)
    }
    return [...vistos]
  })

async function textosDoMenu(page: Page, botao: string): Promise<string[]> {
  const antes = await textosVisiveis(page)
  await page.locator(`[data-cy="${botao}"]`).click()
  await page.waitForTimeout(800) // o menu abre e o Radix troca os textos (ate 150 ms depois)
  const novos = (await textosVisiveis(page)).filter((t) => !antes.includes(t))
  await page.keyboard.press('Escape')
  await page.mouse.click(700, 400)
  await page.waitForTimeout(300)
  return novos
}

test.describe('OHIF de verdade com a configuracao do Radix', () => {
  test('abre a imagem, em portugues, com a marca do Radix', async ({ page }) => {
    const erros: string[] = []
    page.on('pageerror', (e) => erros.push(e.message))
    await abrir(page, SEM_ESCALA)
    expect(await page.evaluate(() => localStorage.getItem('i18nextLng'))).toBe('pt-BR')
    await expect(page.getByText('RÁDIX IMAGO')).toBeVisible()
    await expect(page.locator('[data-cy="viewport-overlay-top-left"]')).toContainText('ENSAIO sem escala')
    expect(erros, 'erros de JavaScript na pagina do visualizador').toEqual([])
  })

  test('canto da imagem: "Larg." e "Nív." no lugar de "W:" e "L:", e a data em dia/mes/ano', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    const canto = page.locator('[data-cy="viewport-overlay-bottom-left"]')
    await expect(canto).toContainText('Larg.')
    await expect(canto).toContainText('Nív.')
    await expect(canto).toContainText('255')
    await expect(canto).toContainText('128')
    await expect(canto).not.toContainText('W:')
    await expect(canto).not.toContainText('L:')
    const alto = page.locator('[data-cy="viewport-overlay-top-left"]')
    await expect(alto).toContainText('01/01/2026')
    await expect(alto).not.toContainText('Jan')
  })

  test('Delete apaga a medida selecionada: some da lista e da imagem', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    await medir(page)
    // a pergunta "Track measurements" nao aparece (disableConfirmationPrompts)
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
    expect(await linhasDesenhadas(page)).toBeGreaterThan(0)
    // a medida recem-feita fica selecionada
    expect(await page.evaluate(() => (window as any).cornerstoneTools.annotation.selection.getAnnotationsSelected().length)).toBe(1)

    await page.keyboard.press('Delete')

    await expect.poll(async () => (await medidas(page)).length, { message: 'Delete nao apagou a medida' }).toBe(0)
    await expect.poll(() => linhasDesenhadas(page), { message: 'o desenho da medida continuou na imagem' }).toBe(0)
  })

  test('Delete nao apaga quando a pessoa esta digitando num campo', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    await medir(page)
    await page.evaluate(() => {
      const campo = document.createElement('input')
      campo.id = 'ensaio-campo'
      campo.value = 'abc'
      campo.style.cssText = 'position:fixed;top:60px;left:10px;z-index:9999'
      document.body.appendChild(campo)
      campo.focus()
    })
    await page.keyboard.press('Delete')
    await page.waitForTimeout(800)
    expect((await medidas(page)).length).toBe(1)
  })

  test('menus da barra sem texto em ingles', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    // decisao D14 (07/12/2026): "Distância", "Passar as imagens" e "Valor do ponto"
    // no lugar de "Tamanho", "Navegar Stacks" e "Prova" (traducao do proprio OHIF)
    expect(await textosDoMenu(page, 'MeasurementTools-split-button-secondary')).toEqual([
      'Distância', 'Bidirecional', 'Seta com texto', 'Elipse', 'Retângulo', 'Círculo', 'Área à mão livre', 'Área por curva', 'Contorno assistido',
    ])
    expect(await textosDoMenu(page, 'MoreTools-split-button-secondary')).toEqual([
      'Restaurar a vista', 'Girar à direita', 'Espelhar na horizontal', 'Sincronizar cortes', 'Linhas de referência', 'Textos sobre a imagem',
      'Passar as imagens', 'Inverter', 'Valor do ponto', 'Cine', 'Ângulo', 'Ângulo de Cobb', 'Lupa', 'Calibrar por linha', 'Dados DICOM da imagem',
      'Lupa com valor do ponto', 'Direcional (ultrassom)', 'Janela por região',
    ])
  })

  test('dica do botao da regua: "Distância" (decisao D14)', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    const r = await page.locator('[data-cy="MeasurementTools-split-button-primary"]').boundingBox()
    if (!r) throw new Error('botao da regua nao encontrado')
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 })
    await expect(page.locator('.tooltip').getByText('Distância', { exact: true })).toBeVisible()
    await expect(page.locator('.tooltip').getByText('Tamanho', { exact: true })).toHaveCount(0)
  })

  test('dicas dos botoes e painel da direita sem texto em ingles', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    // passa o mouse pelo meio do botao (o botao desligado fica dentro de uma capa que recebe o mouse)
    const passarOMouse = async (botao: string) => {
      const r = await page.locator(`[data-cy="${botao}"]`).boundingBox()
      if (!r) throw new Error(`botao ${botao} nao encontrado`)
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 })
    }
    await passarOMouse('WindowLevel')
    await expect(page.getByText('Janela (brilho e contraste)').first()).toBeVisible()
    await passarOMouse('Crosshairs')
    await expect(page.getByText('Abra uma vista MPR para usar esta ferramenta').first()).toBeVisible()
    await page.mouse.move(700, 400)
    await page.locator('[data-cy="panelSegmentation-btn"]').click()
    await expect(page.getByText('Segmentações').first()).toBeVisible()
    await expect(page.getByText('Segmentations', { exact: true })).toHaveCount(0)
  })

  test('dialogos de anotacao em portugues: calibrar por linha e texto da seta', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    const caixa = page.locator('.DraggableItem')

    await arrastar(page, 'CalibrationLine', 0.3, 0.5, 0.7, 0.5)
    await expect(caixa).toContainText('Calibrar por linha')
    await expect(caixa).toContainText('Distância real (mm)')
    await expect(caixa.getByRole('button', { name: 'Salvar' })).toBeVisible()
    await expect(caixa.getByRole('button', { name: 'Cancelar' })).toBeVisible()
    await expect(caixa.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
    await expect(caixa.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0)
    await expect(caixa).not.toContainText('Actual Physical')
    await caixa.getByRole('button', { name: 'Cancelar' }).click()
    await expect(caixa).toHaveCount(0)

    await arrastar(page, 'ArrowAnnotate', 0.4, 0.2, 0.5, 0.3)
    await expect(caixa).toContainText('Anotação')
    await expect(caixa.locator('input')).toHaveAttribute('placeholder', 'Digite o texto')
    await expect(caixa.getByRole('button', { name: 'Salvar' })).toBeVisible()
  })

  test('medida: menu do botao direito e painel de medidas em portugues', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    await medir(page)
    const quadro = await page.locator('.cornerstone-canvas').first().boundingBox()
    if (!quadro) throw new Error('a imagem nao apareceu')

    // botao direito em cima da linha da medida
    await page.mouse.click(quadro.x + quadro.width * 0.5, quadro.y + quadro.height * 0.5, { button: 'right' })
    await expect(page.getByText('Apagar medida', { exact: true })).toBeVisible()
    await page.getByText('Adicionar rótulo', { exact: true }).click()
    const caixa = page.locator('.DraggableItem')
    await expect(caixa).toContainText('Anotação') // e nao "Seta com texto": aqui e o rotulo da medida
    await expect(caixa).not.toContainText('Seta com texto')
    await page.keyboard.press('Escape')

    await page.locator('[data-cy="trackedMeasurements-btn"]').click()
    for (const texto of ['Medidas (1)', 'CSV', 'Apagar todas', '(sem rótulo)']) {
      await expect(page.getByText(texto, { exact: true }).first()).toBeVisible()
    }
    for (const ingles of ['Measurements (1)', 'Delete All', '(empty)']) {
      await expect(page.getByText(ingles, { exact: true })).toHaveCount(0)
    }
    // decisao D10 (07/12/2026): o botao que grava no estudo ("Create SR") nao aparece
    await expect(page.getByRole('button', { name: /Create SR|Gravar medidas/ })).toHaveCount(0)
    await expect(page.locator('.measurement-table-header button:visible')).toHaveCount(2) // CSV e Apagar todas
  })

  test('regua: com tamanho de pixel (0,5 mm) mede em mm, a metade do numero de pixels', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    const semEscala = await medir(page) // sai em pixels (ver o teste seguinte)
    await abrir(page, COM_ESCALA)
    const comEscala = await medir(page)
    const numero = (m: Medida) => Number.parseFloat(m.texto.replace(',', '.'))
    expect(semEscala.texto).toMatch(/px$/)
    expect(comEscala.texto).toMatch(/mm$/)
    expect(numero(semEscala)).toBeGreaterThan(100)
    // mesmo gesto, mesma imagem: 0,5 mm por pixel => metade (tolerancia de 1%)
    expect(Math.abs(numero(comEscala) / numero(semEscala) - 0.5)).toBeLessThan(0.005)
  })

  // BUG-16 e decisao D5 (06/12/2026): nao mostrar milimetros em imagem sem
  // escala confiavel. O OHIF 3.9.2 assume 1 pixel = 1 mm e escrevia "mm".
  test('BUG-16: imagem sem tamanho de pixel mede em "px" e "px²", nunca em mm', async ({ page }) => {
    const erros: string[] = []
    page.on('pageerror', (e) => erros.push(e.message))
    await abrir(page, SEM_ESCALA)

    const distancia = await medir(page)
    expect(distancia.texto).toMatch(/^\d+([.,]\d+)? px$/)

    await arrastar(page, 'EllipticalROI', 0.35, 0.15, 0.45, 0.3)
    await expect.poll(async () => (await medidas(page)).length, { message: 'a elipse nao foi criada' }).toBe(2)
    await expect.poll(async () => (await medidas(page))[1].texto, { message: 'a area nao saiu em px²' }).toMatch(/px²/)

    await arrastar(page, 'Bidirectional', 0.3, 0.7, 0.5, 0.8)
    await expect.poll(async () => (await medidas(page)).length).toBe(3)
    await expect.poll(async () => (await medidas(page))[2].texto).toMatch(/px/)

    // nem na imagem nem na lista aparece "mm"
    const naImagem = await page.evaluate(() => [...document.querySelectorAll('svg.svg-layer text')].map((t) => t.textContent || '').join(' | '))
    expect(naImagem).toContain('px')
    expect(naImagem).not.toMatch(/mm/)
    expect((await medidas(page)).map((m) => m.texto).join(' | ')).not.toMatch(/mm/)
    expect(erros, 'erros de JavaScript na pagina do visualizador').toEqual([])
  })

  test('sem escala: depois de "Calibrar por linha", a regua mede em mm com a escala informada', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    // a linha de 30% a 70% da imagem vale 100 mm
    await arrastar(page, 'CalibrationLine', 0.3, 0.5, 0.7, 0.5)
    const caixa = page.locator('.DraggableItem')
    await caixa.locator('input').fill('100')
    await caixa.getByRole('button', { name: 'Salvar' }).click()
    await expect(caixa).toHaveCount(0)

    const medida = await medir(page) // o mesmo traco
    expect(medida.texto).toMatch(/mm/)
    expect(medida.texto).not.toMatch(/px/)
    expect(Math.abs(Number.parseFloat(medida.texto) - 100)).toBeLessThan(1)
  })

  test('radiografia de aparelho (so o tamanho do pixel no detector): continua em mm, como o OHIF ja fazia', async ({ page }) => {
    await abrir(page, SO_DETECTOR)
    const medida = await medir(page)
    expect(medida.texto).toMatch(/mm$/)
  })

  // Decisoes D15 e D9 (07/12/2026): um aviso curto em cima da imagem diz por
  // que a regua mostra "px", ou que os milimetros sao os do detector.
  test('aviso na imagem sem escala (D15): aparece, nao cobre a janela, e some depois de calibrar pela linha', async ({ page }) => {
    await abrir(page, SEM_ESCALA)
    const aviso = page.locator('.radix-aviso-escala')
    await expect(aviso).toHaveText('Imagem sem escala: medidas em pixels')
    await expect(aviso).toHaveCount(1)

    // fica dentro do quadro da imagem e nao encosta no texto da janela (Larg./Nív.)
    const caixaAviso = await aviso.boundingBox()
    const caixaJanela = await page.locator('[data-cy="viewport-overlay-bottom-left"]').boundingBox()
    const quadro = await page.locator('.cornerstone-canvas').first().boundingBox()
    if (!caixaAviso || !caixaJanela || !quadro) throw new Error('nao achei o aviso, a janela ou a imagem')
    expect(caixaAviso.x).toBeGreaterThanOrEqual(quadro.x)
    expect(caixaAviso.y + caixaAviso.height).toBeLessThanOrEqual(quadro.y + quadro.height)
    expect(caixaAviso.y + caixaAviso.height).toBeLessThanOrEqual(caixaJanela.y + 1)

    // o aviso nao pega o mouse: da para medir por cima dele
    await medir(page)

    await arrastar(page, 'CalibrationLine', 0.3, 0.3, 0.7, 0.3)
    const caixa = page.locator('.DraggableItem')
    await caixa.locator('input').fill('100')
    await caixa.getByRole('button', { name: 'Salvar' }).click()
    await expect(aviso).toHaveCount(0) // a regua passa a dizer "mm User"
  })

  test('aviso do detector (D9) na radiografia de aparelho; nenhum aviso na imagem com escala', async ({ page }) => {
    const aviso = page.locator('.radix-aviso-escala')
    await abrir(page, SO_DETECTOR)
    await expect(aviso).toHaveText('Medidas em mm no detector (ampliação não corrigida)')
    await abrir(page, COM_ESCALA)
    await page.waitForTimeout(2500) // tempo de o aviso aparecer, se fosse aparecer
    await expect(aviso).toHaveCount(0)
  })

  test('o OHIF desta versao ainda tem as portas que o Radix usa para a medida sem escala', async ({ page }) => {
    // se uma atualizacao do OHIF tirar alguma delas, este teste avisa
    await abrir(page, SEM_ESCALA)
    const portas = await page.evaluate(() => {
      const cs = (window as any).cornerstone
      const motor = cs.getRenderingEngines()[0]
      const quadro = motor.getStackViewports()[0]
      return {
        provedores: typeof cs.metaData.addProvider,
        instancia: typeof cs.metaData.get('instance', quadro.getCurrentImageId()),
        refazer: typeof quadro.calibrateSpacing,
        tipoSemEscala: cs.Enums.CalibrationTypes.UNCALIBRATED,
        calibracaoDoQuadro: quadro.calibration && quadro.calibration.type,
      }
    })
    expect(portas).toEqual({ provedores: 'function', instancia: 'object', refazer: 'function', tipoSemEscala: 'Uncalibrated', calibracaoDoQuadro: 'Uncalibrated' })
  })
})
