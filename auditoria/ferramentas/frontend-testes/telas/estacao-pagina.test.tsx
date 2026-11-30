// @vitest-environment jsdom
//
// ESTACAO DE TRABALHO (30/11/2026, etapa 1a): a PAGINA /estacao e os DADOS
// (series e cortes pelo DICOMweb).
// - a pagina exige login, confere o UID do estudo/serie e so entao abre a
//   estacao (o motor fica fora: e trocado por um marcador);
// - dados.ts: lista as series em ordem, separa as que viram volume, monta os
//   enderecos dos cortes e avisa "sem permissao" quando a portaria recusa.
// UIDs inventados; nenhum dado de paciente.
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import EstacaoPage from '../../../../frontend/src/app/estacao/page'
import { carregarSerie, eVolume, listarSeries } from '../../../../frontend/src/lib/estacao/dados'
import { montarTela, servidorFalso } from './apoio/montar'

const navegacao = vi.hoisted(() => ({
  params: new URLSearchParams(),
  roteador: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
}))
vi.mock('next/navigation', () => ({ useRouter: () => navegacao.roteador, useSearchParams: () => navegacao.params, usePathname: () => '/estacao' }))

// a estacao de verdade precisa de WebGL: aqui so um marcador com o que recebeu
vi.mock('next/dynamic', () => ({
  default: () =>
    function EstacaoFalsa(p: { estudo: string; serieInicial: string | null; onVoltar: () => void; podeGerarSerie?: boolean }) {
      return (
        <button type="button" data-testid="estacao" data-estudo={p.estudo} data-serie={p.serieInicial ?? ''} data-gerar={String(!!p.podeGerarSerie)} onClick={p.onVoltar}>
          estacao
        </button>
      )
    },
}))

const motorDados = vi.hoisted(() => ({ adicionados: [] as string[], naturalizado: new Set<string>() }))
vi.mock('@cornerstonejs/core', () => ({ metaData: { get: (_m: string, id: string) => (motorDados.naturalizado.has(id) ? {} : undefined) } }))
vi.mock('@cornerstonejs/dicom-image-loader', () => ({ default: { wadors: { metaDataManager: { add: (id: string) => motorDados.adicionados.push(id) } } } }))
vi.mock('@cornerstonejs/metadata', () => ({
  Enums: { MetadataModules: { NATURALIZED: 'naturalized' } },
  utilities: { addDicomWebInstance: (id: string) => motorDados.naturalizado.add(id) },
}))

const USUARIO = { id: 1, nome: 'Estudante Teste', email: 'e@exemplo.test', perfil: 'estudante', foto_perfil_url: null }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function abrirPagina(busca: string, usuario = USUARIO) {
  navegacao.params = new URLSearchParams(busca)
  servidorFalso({ 'GET /auth/me': { corpo: usuario } })
  montarTela(<EstacaoPage />)
}

it('abre a estacao com estudo e serie validos', async () => {
  await abrirPagina('estudo=1.2.840.1&serie=1.2.840.1.5')
  const estacao = await screen.findByTestId('estacao')
  expect(estacao.getAttribute('data-estudo')).toBe('1.2.840.1')
  expect(estacao.getAttribute('data-serie')).toBe('1.2.840.1.5')
})

it('so curador e administrador veem o gerar serie por angulacao', async () => {
  await abrirPagina('estudo=1.2.840.1')
  expect((await screen.findByTestId('estacao')).getAttribute('data-gerar')).toBe('false')
  cleanup()
  await abrirPagina('estudo=1.2.840.1', { ...USUARIO, perfil: 'curador' })
  expect((await screen.findByTestId('estacao')).getAttribute('data-gerar')).toBe('true')
  cleanup()
  await abrirPagina('estudo=1.2.840.1', { ...USUARIO, perfil: 'administrador' })
  expect((await screen.findByTestId('estacao')).getAttribute('data-gerar')).toBe('true')
})

it('serie invalida e ignorada (a estacao escolhe a primeira)', async () => {
  await abrirPagina('estudo=1.2.840.1&serie=abc')
  expect((await screen.findByTestId('estacao')).getAttribute('data-serie')).toBe('')
})

it('estudo invalido mostra erro e nao abre nada', async () => {
  await abrirPagina('estudo=../../etc')
  expect((await screen.findByRole('alert')).textContent).toMatch(/estudo/i)
  expect(screen.queryByTestId('estacao')).toBeNull()
})

it('voltar usa o historico ou vai ao banco de imagens', async () => {
  await abrirPagina('estudo=1.2.840.1')
  const estacao = await screen.findByTestId('estacao')
  Object.defineProperty(window.history, 'length', { configurable: true, value: 1 })
  estacao.click()
  expect(navegacao.roteador.push).toHaveBeenCalledWith('/banco-imagens')
  Object.defineProperty(window.history, 'length', { configurable: true, value: 3 })
  estacao.click()
  expect(navegacao.roteador.back).toHaveBeenCalled()
})

it('sem login vai para a tela de login', async () => {
  navegacao.params = new URLSearchParams('estudo=1.2.840.1')
  servidorFalso({ 'GET /auth/me': { status: 401, corpo: { detail: 'sem sessao' } } })
  montarTela(<EstacaoPage />)
  await waitFor(() => expect(navegacao.roteador.push).toHaveBeenCalledWith('/login'))
  expect(screen.queryByTestId('estacao')).toBeNull()
})

// ------------------------------------------------------------------ dados.ts
const serieDicom = (uid: string, numero: number | null, modalidade: string, cortes: number) => ({
  '0020000E': { Value: [uid] },
  ...(numero !== null ? { '00200011': { Value: [numero] } } : {}),
  '00080060': { Value: [modalidade] },
  '00201209': { Value: [cortes] },
  '0008103E': { Value: ['desc'] },
})

it('listarSeries: ordem pelo numero, sem numero no fim, sem UID descartada', async () => {
  const servidor = servidorFalso({
    'GET /dicom-web/studies/1.2.3/series': {
      corpo: [serieDicom('1.2.3.9', 9, 'OT', 1), serieDicom('1.2.3.0', null, 'CT', 50), serieDicom('1.2.3.1', 1, 'CT', 128), { '00080060': { Value: ['CT'] } }],
    },
  })
  const series = await listarSeries('1.2.3')
  expect(series.map((s) => s.uid)).toEqual(['1.2.3.1', '1.2.3.9', '1.2.3.0'])
  expect(series[0]).toEqual({ uid: '1.2.3.1', numero: 1, modalidade: 'CT', cortes: 128, descricao: 'desc' })
  expect(series.filter(eVolume).map((s) => s.uid)).toEqual(['1.2.3.1', '1.2.3.0'])
  expect(servidor.pedidos[0].caminho).toBe('/dicom-web/studies/1.2.3/series')
})

it('eVolume: so tomografia/ressonancia com cortes suficientes', () => {
  const base = { uid: 'x', numero: 1, descricao: '' }
  expect(eVolume({ ...base, modalidade: 'CT', cortes: 10 })).toBe(true)
  expect(eVolume({ ...base, modalidade: 'MR', cortes: 200 })).toBe(true)
  expect(eVolume({ ...base, modalidade: 'CT', cortes: 9 })).toBe(false)
  expect(eVolume({ ...base, modalidade: 'DX', cortes: 400 })).toBe(false)
})

it('carregarSerie: enderecos wadors dos cortes e metadados guardados uma vez', async () => {
  servidorFalso({
    'GET /dicom-web/studies/1.2.3/series/1.2.3.1/metadata': { corpo: [{ '00080018': { Value: ['1.9.1'] } }, { '00080018': { Value: ['1.9.2'] } }] },
  })
  const ids = await carregarSerie('1.2.3', '1.2.3.1')
  expect(ids).toEqual([
    `wadors:${window.location.origin}/dicom-web/studies/1.2.3/series/1.2.3.1/instances/1.9.1/frames/1`,
    `wadors:${window.location.origin}/dicom-web/studies/1.2.3/series/1.2.3.1/instances/1.9.2/frames/1`,
  ])
  expect(motorDados.adicionados).toEqual(ids)
  expect([...motorDados.naturalizado]).toEqual(ids)
  // segunda vez: nao registra de novo os metadados ja naturalizados
  await carregarSerie('1.2.3', '1.2.3.1')
  expect(motorDados.naturalizado.size).toBe(2)
})

it('portaria recusa (403) = sem-permissao; outro erro = falha-dicomweb', async () => {
  servidorFalso({ 'GET /dicom-web/studies/1.2.3/series': { status: 403, corpo: {} } })
  await expect(listarSeries('1.2.3')).rejects.toThrow('sem-permissao')
  servidorFalso({ 'GET /dicom-web/studies/1.2.3/series': { status: 502, corpo: {} } })
  await expect(listarSeries('1.2.3')).rejects.toThrow('falha-dicomweb')
})
