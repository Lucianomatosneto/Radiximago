// @vitest-environment jsdom
//
// ESTRUTURA PINTADA EM 3D (Documento Mestre 5.3, 05/12/2026):
// frontend/src/components/segmentacao/Estrutura3d.tsx
// A cena (vtk.js/WebGL) e trocada por uma FALSA que anota os pedidos (a cena
// de verdade tem teste proprio em vitest/segmentacao3d.test.ts e foi
// conferida num Chrome com um "dente" sintetico). Aqui: o pedido ao servidor
// (nome e preenchimento), os dados na tela, vistas, suavizar, opacidade,
// atualizar depois de refinar, baixar STL e foto, erro e fechar (Esc).
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Estrutura3d from '../../../../frontend/src/components/segmentacao/Estrutura3d'
import { montarTela, servidorFalso } from './apoio/montar'

const cena = vi.hoisted(() => ({
  mostrar: vi.fn(() => ({ triangulos: 1234, tamanhoMm: [20.04, 24, 79.5] })),
  opacidade: vi.fn(),
  cor: vi.fn(),
  vista: vi.fn(),
  redimensionar: vi.fn(),
  foto: vi.fn(async () => 'data:image/png;base64,AAAA'),
  stl: vi.fn(() => new Blob(['stl'])),
  destruir: vi.fn(),
}))
vi.mock('../../../../frontend/src/components/segmentacao/cena3dEstrutura', () => ({ criarCena3dEstrutura: () => cena }))

const DADOS = {
  curation_id: 1,
  nome: 'Dente 36',
  dente: 36,
  cor: '#e69f00',
  cortes_pintados: { axial: 12, sagital: 2 },
  interpolado: true,
  dimensoes: [2, 2, 2],
  espacamento_mm: [0.3, 0.3, 0.5],
  origem_mm: [1, 2, 3],
  voxels_pintados: 3,
  volume_mm3: 1032.94,
  dados: 'Bw==',
}

let baixados: { href: string; download: string }[] = []
beforeEach(() => {
  baixados = []
  vi.clearAllMocks()
  URL.createObjectURL = vi.fn(() => 'blob:stl')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    baixados.push({ href: this.href, download: this.download })
  })
})
afterEach(() => cleanup())

async function abrir(rota: object = { corpo: DADOS }) {
  const s = servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': rota })
  const onFechar = vi.fn()
  montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={onFechar} />)
  return { s, onFechar }
}

describe('estrutura em 3D', () => {
  it('pede a estrutura pelo nome, mostra os dados e desenha', async () => {
    const { s } = await abrir()
    expect(await screen.findByText('Superfície com 1234 triângulos')).toBeTruthy()
    expect(s.pedidos[0].caminho).toBe('/segmentacoes/ficha/1/estrutura3d?nome=Dente+36&interpolar=true')
    expect(screen.getByRole('dialog', { name: 'Dente 36 em 3D' })).toBeTruthy()
    expect(screen.getByText('14 cortes pintados: axial 12 · sagital 2')).toBeTruthy()
    expect(screen.getByText('Volume aproximado: 1.032,9 mm³')).toBeTruthy()
    expect(cena.mostrar).toHaveBeenCalledWith(expect.objectContaining({ nome: 'Dente 36' }), { suavizar: true })
    expect(screen.getByText(/Uso educacional/)).toBeTruthy()
  })

  it('vistas, sem suavizar, opacidade e preenchimento dos cortes', async () => {
    const usuario = userEvent.setup()
    const { s } = await abrir()
    await screen.findByText('Superfície com 1234 triângulos')
    await usuario.click(screen.getByRole('button', { name: 'Cima' }))
    expect(cena.vista).toHaveBeenCalledWith('cima')
    await usuario.click(screen.getByRole('button', { name: 'Sem suavizar' }))
    expect(cena.mostrar).toHaveBeenLastCalledWith(expect.anything(), { suavizar: false })
    fireEvent.change(screen.getByRole('slider'), { target: { value: '40' } })
    expect(cena.opacidade).toHaveBeenLastCalledWith(0.4)
    expect(screen.getByText('Opacidade: 40%')).toBeTruthy()
    await usuario.click(screen.getByRole('checkbox', { name: /Preencher os cortes axiais/ }))
    await waitFor(() => expect(s.pedidos.at(-1)?.caminho).toBe('/segmentacoes/ficha/1/estrutura3d?nome=Dente+36&interpolar=false'))
  })

  it('atualizar pede de novo (depois de refinar a pintura)', async () => {
    const usuario = userEvent.setup()
    const { s } = await abrir()
    await screen.findByText('Superfície com 1234 triângulos')
    const antes = s.pedidos.length
    await usuario.click(screen.getByRole('button', { name: 'Atualizar o 3D' }))
    await waitFor(() => expect(s.pedidos.length).toBe(antes + 1))
  })

  it('salva o STL e a foto com nome de arquivo do Radix', async () => {
    const usuario = userEvent.setup()
    await abrir()
    await screen.findByText('Superfície com 1234 triângulos')
    await usuario.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
    expect(baixados[0]).toEqual({ href: 'blob:stl', download: 'radix-imago-ficha-1-dente-36-3d.stl' })
    await usuario.click(screen.getByRole('button', { name: 'Foto do 3D (PNG)' }))
    await waitFor(() => expect(baixados[1]?.download).toBe('radix-imago-ficha-1-dente-36-3d.png'))
  })

  it.each([[true], [null]])('N1-04: calibrado=%s: sem a marca, e o STL baixa direto, dizendo o nome', async (calibrado) => {
    const usuario = userEvent.setup()
    await abrir({ corpo: { ...DADOS, calibrado } })
    await screen.findByText('Superfície com 1234 triângulos')
    expect(screen.getByText(/mm³/).textContent).toBe('Volume aproximado: 1.032,9 mm³')
    expect(screen.getByText('Cabe numa caixa de 20,0 × 24,0 × 79,5 mm')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(baixados[0].download).toBe('radix-imago-ficha-1-dente-36-3d.stl')
    expect(screen.getByRole('status').textContent).toBe('STL baixado: radix-imago-ficha-1-dente-36-3d.stl')
  })

  // RDX-188
  it('os dados chegam antes da cena: a cor e o 3D entram quando ela fica pronta', async () => {
    let abrirCena!: () => void
    const espera = new Promise<void>((ok) => { abrirCena = ok })
    vi.resetModules()
    vi.doMock('../../../../frontend/src/components/segmentacao/cena3dEstrutura', async () => { await espera; return { criarCena3dEstrutura: () => cena } })
    servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: DADOS } })
    montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={() => undefined} />)
    expect(await screen.findByRole('group', { name: 'Cor do 3D' })).toBeTruthy() // os dados ja estao na tela
    expect(cena.cor).not.toHaveBeenCalled()
    expect(cena.mostrar).not.toHaveBeenCalled()
    abrirCena()
    await screen.findByText('Superfície com 1234 triângulos')
    expect(cena.cor).toHaveBeenLastCalledWith('#f2efe6')
    expect(cena.cor.mock.invocationCallOrder[0]).toBeLessThan(cena.mostrar.mock.invocationCallOrder[0])
  })

  describe('exame não calibrado (RDX-173)', () => {
    async function pedirStl(aoCalibrar?: () => void) {
      const usuario = userEvent.setup()
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: { ...DADOS, espacamento_mm: [1, 1, 1], calibrado: false } } })
      const onFechar = vi.fn()
      montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={onFechar} aoCalibrar={aoCalibrar} />)
      await screen.findByText('Superfície com 1234 triângulos')
      expect(screen.getByText(/mm³/).textContent).toBe('Volume aproximado: 1.032,9 mm³ (não calibrado)')
      await usuario.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
      return { usuario, onFechar, aviso: screen.getByRole('alertdialog', { name: 'Exame não calibrado: confira o tamanho' }) }
    }

    it('avisa o tamanho antes de baixar; "Baixar assim mesmo" baixa com a marca no nome', async () => {
      const { usuario, aviso } = await pedirStl()
      expect(baixados).toEqual([])
      expect(document.activeElement).toBe(aviso)
      expect(aviso.textContent).toContain('Cabe numa caixa de 20,0 × 24,0 × 79,5 mm (não calibrado)')
      expect(aviso.textContent).toContain('voxel de 1,00 × 1,00 × 1,00 mm')
      // quem nao pode calibrar aqui fica sabendo como resolver
      expect(aviso.textContent).toContain('um curador calibra as medidas na Estação de trabalho')
      expect(within(aviso).queryByRole('button', { name: 'Calibrar antes' })).toBeNull()
      await usuario.click(within(aviso).getByRole('button', { name: 'Baixar assim mesmo' }))
      expect(baixados[0].download).toBe('radix-imago-ficha-1-dente-36-3d-nao-calibrado.stl')
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(screen.getByRole('status').textContent).toBe('STL baixado: radix-imago-ficha-1-dente-36-3d-nao-calibrado.stl')
    })

    it('Cancelar e Esc fecham só o aviso, sem baixar', async () => {
      const { usuario, onFechar, aviso } = await pedirStl()
      await usuario.click(within(aviso).getByRole('button', { name: 'Cancelar' }))
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
      await usuario.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
      await usuario.keyboard('{Escape}')
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(onFechar).not.toHaveBeenCalled()
      expect(baixados).toEqual([])
    })

    it('o Esc vale mesmo se a tela de trás se redesenhar no meio da tecla', async () => {
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: { ...DADOS, calibrado: false } } })
      const fechou = vi.fn()
      function Atras() {
        const [, redesenhar] = useState(0)
        useEffect(() => {
          const ouvir = () => flushSync(() => redesenhar((n) => n + 1))
          window.addEventListener('keydown', ouvir, true)
          return () => window.removeEventListener('keydown', ouvir, true)
        }, [])
        return <Estrutura3d curationId={1} nome="Dente 36" onFechar={() => fechou()} />
      }
      montarTela(<Atras />)
      await screen.findByText('Superfície com 1234 triângulos')
      fireEvent.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(fechou).not.toHaveBeenCalled()
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(fechou).toHaveBeenCalledTimes(1)
    })

    // RDX-179
    it('dente abre branco, outra estrutura na cor da pintura; dá para trocar, sem remontar o 3D', async () => {
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: { ...DADOS, cor: '#e69f00' } } })
      const { unmount } = montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={() => undefined} />)
      await screen.findByText('Superfície com 1234 triângulos')
      expect(cena.cor).toHaveBeenLastCalledWith('#f2efe6')
      expect(screen.getByRole('button', { name: 'Branca' }).getAttribute('aria-pressed')).toBe('true')
      const montagens = cena.mostrar.mock.calls.length
      fireEvent.click(screen.getByRole('button', { name: 'A da pintura' }))
      expect(cena.cor).toHaveBeenLastCalledWith('#e69f00')
      fireEvent.change(screen.getByLabelText('Escolher outra cor'), { target: { value: '#00ff00' } })
      expect(cena.cor).toHaveBeenLastCalledWith('#00ff00')
      expect(cena.mostrar).toHaveBeenCalledTimes(montagens)
      // continua a escolhida ao atualizar
      fireEvent.click(screen.getByRole('button', { name: 'Atualizar o 3D' }))
      await waitFor(() => expect(cena.mostrar.mock.calls.length).toBeGreaterThan(montagens))
      expect(cena.cor).toHaveBeenLastCalledWith('#00ff00')
      unmount()
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: { ...DADOS, nome: 'Canal radicular 36', cor: '#e69f00' } } })
      montarTela(<Estrutura3d curationId={1} nome="Canal radicular 36" onFechar={() => undefined} />)
      await screen.findByText('Superfície com 1234 triângulos')
      expect(cena.cor).toHaveBeenLastCalledWith('#e69f00')
    })

    // RDX-178: a janela abre sozinha, com o foco ainda atras. A Estacao trocava de ferramenta por baixo
    it('com a janela aberta, as teclas não chegam à tela de trás; o foco vem para ela e volta ao fechar', async () => {
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: DADOS } })
      const atras = document.body.appendChild(document.createElement('button'))
      atras.focus()
      const ouviu: string[] = []
      const ouvir = (e: KeyboardEvent) => { ouviu.push(e.key) }
      window.addEventListener('keydown', ouvir)
      const { unmount } = montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={() => undefined} />)
      await screen.findByText('Superfície com 1234 triângulos')
      expect(document.activeElement).toBe(screen.getByRole('dialog'))
      for (const key of ['Escape', 'd', 'ArrowUp']) fireEvent.keyDown(atras, { key })
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'd' })
      expect(ouviu).toEqual([])
      unmount()
      expect(document.activeElement).toBe(atras)
      fireEvent.keyDown(atras, { key: 'd' })
      expect(ouviu).toEqual(['d'])
      window.removeEventListener('keydown', ouvir)
      atras.remove()
    })

    it('arquivo sem o tamanho do pixel: diz que o 1 mm é provisório', async () => {
      servidorFalso({ 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: { ...DADOS, espacamento_mm: [1, 1, 1], calibrado: false, pixel_provisorio: true } } })
      montarTela(<Estrutura3d curationId={1} nome="Dente 36" onFechar={vi.fn()} />)
      await screen.findByText('Superfície com 1234 triângulos')
      fireEvent.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
      expect(screen.getByRole('alertdialog').textContent).toContain('não informa o tamanho do pixel')
    })

    it('mudou o 3D: "STL baixado" sai, porque o arquivo já não é o da tela', async () => {
      const { usuario, aviso } = await pedirStl()
      await usuario.click(within(aviso).getByRole('button', { name: 'Baixar assim mesmo' }))
      expect(screen.getByText(/^STL baixado/)).toBeTruthy()
      await usuario.click(screen.getByRole('button', { name: 'Sem suavizar' }))
      expect(screen.queryByText(/^STL baixado/)).toBeNull()
    })

    it('"Calibrar antes" fecha o 3D e leva à calibração', async () => {
      const aoCalibrar = vi.fn()
      const { usuario, onFechar, aviso } = await pedirStl(aoCalibrar)
      expect(aviso.textContent).not.toContain('um curador calibra')
      await usuario.click(within(aviso).getByRole('button', { name: 'Calibrar antes' }))
      expect(onFechar).toHaveBeenCalledTimes(1)
      expect(aoCalibrar).toHaveBeenCalledTimes(1)
      expect(baixados).toEqual([])
    })
  })

  it('sem STL (nada desenhado) nao baixa nada', async () => {
    const usuario = userEvent.setup()
    cena.stl.mockReturnValueOnce(null as unknown as Blob)
    await abrir()
    await screen.findByText('Superfície com 1234 triângulos')
    await usuario.click(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' }))
    expect(baixados).toEqual([])
  })

  it('erro do servidor aparece; Esc e o X fecham; ao sair a cena e destruida', async () => {
    const usuario = userEvent.setup()
    const { onFechar } = await abrir({ status: 422, corpo: { detail: 'A estrutura ainda não tem nada pintado.' } })
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'A estrutura ainda não tem nada pintado.')
    expect(screen.getByRole('button', { name: 'Baixar modelo 3D (STL)' })).toHaveProperty('disabled', true)
    await usuario.keyboard('{Escape}')
    expect(onFechar).toHaveBeenCalledTimes(1)
    await usuario.click(screen.getByRole('button', { name: 'Fechar o 3D (Esc)' }))
    expect(onFechar).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new Event('resize'))
    expect(cena.redimensionar).toHaveBeenCalled()
    cleanup()
    expect(cena.destruir).toHaveBeenCalled()
  })

  it('RDX-234: clique duplo no X: o segundo nao aciona o botao de baixo; passado meio segundo, os cliques voltam', async () => {
    await new Promise((ok) => setTimeout(ok, 600)) // o X do teste anterior
    const debaixo = vi.fn()
    const botao = document.body.appendChild(document.createElement('button'))
    botao.addEventListener('click', debaixo)
    const { onFechar } = await abrir({ status: 500, corpo: 'x' })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar o 3D (Esc)' }))
    expect(onFechar).toHaveBeenCalledTimes(1)
    fireEvent.click(botao)
    expect(debaixo).not.toHaveBeenCalled()
    fireEvent.click(botao, { clientX: 300, clientY: 200 }) // noutro lugar, e um clique de verdade
    expect(debaixo).toHaveBeenCalledTimes(1)
    await new Promise((ok) => setTimeout(ok, 600))
    fireEvent.click(botao)
    expect(debaixo).toHaveBeenCalledTimes(2)
    botao.remove()
  })

  it('sem conexao e resposta sem detalhe', async () => {
    await abrir('SEM_CONEXAO')
    expect((await screen.findByRole('alert')).textContent).toBe('Sem conexão com o servidor. Tente de novo.')
    cleanup()
    await abrir({ status: 500, corpo: 'x' })
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível montar o 3D desta estrutura.')
  })
})
