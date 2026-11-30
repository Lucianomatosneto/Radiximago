// @vitest-environment jsdom
//
// PAGINA "CONHECA O RADIX IMAGO" (30/11/2026 - relatorio, ponto 01).
// frontend/src/app/conheca/page.tsx
// - todas as secoes anteriores preservadas, com ancoras no menu;
// - primeira tela: titulo, chamada, botoes e galeria rolando;
// - recursos em grade uniforme, incluindo tomografia e vocabulario;
// - textos sem promessa que o sistema nao cumpre ("100% anonimizado",
//   "Conforme a LGPD", origem "UFSC");
// - aviso de que nao se destina a diagnostico;
// - nenhuma classe sem estilo definido ("painel-vidro" nao existe no CSS).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ConhecaPage from '../../../../frontend/src/app/conheca/page'
import { montarTela } from './apoio/montar'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/conheca' }))
vi.mock('../../../../frontend/src/components/GaleriaRolante', () => ({ default: () => <div data-testid="galeria" /> }))

afterEach(cleanup)

it('mostra a primeira tela com chamada, botoes e galeria', () => {
  montarTela(<ConhecaPage />)
  expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
  expect(screen.getAllByRole('link', { name: /Solicitar acesso/ }).length).toBeGreaterThan(0)
  expect(screen.getAllByRole('link', { name: 'Entrar' })[0].getAttribute('href')).toBe('/login')
  expect(screen.getByRole('link', { name: 'Ver como funciona' }).getAttribute('href')).toBe('#como-funciona')
  expect(screen.getByTestId('galeria')).toBeTruthy()
})

it('preserva as secoes, com menu para cada uma', () => {
  montarTela(<ConhecaPage />)
  const menu = screen.getByRole('navigation', { name: 'Navegação da página' })
  for (const [nome, ancora] of [
    ['Como funciona', '#como-funciona'],
    ['Recursos', '#recursos'],
    ['Para quem', '#para-quem'],
    ['Piloto e expansão', '#expansao'],
    ['Segurança e privacidade', '#seguranca'],
  ]) {
    expect(within(menu).getByRole('link', { name: nome }).getAttribute('href')).toBe(ancora)
    expect(document.querySelector(ancora)).toBeTruthy()
  }
  expect(screen.getByRole('heading', { level: 2, name: 'Da radiografia ao material de estudo, em quatro etapas' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Privacidade desde a origem' })).toBeTruthy()
})

it('recursos em grade uniforme, com tomografia e vocabulario', () => {
  montarTela(<ConhecaPage />)
  const recursos = document.querySelector('#recursos ul') as HTMLElement
  const itens = within(recursos).getAllByRole('listitem')
  expect(itens).toHaveLength(10)
  expect(within(recursos).getByRole('heading', { name: 'Tomografia e reconstruções' })).toBeTruthy()
  expect(within(recursos).getByRole('heading', { name: 'Vocabulário controlado' })).toBeTruthy()
  expect(recursos.className).toContain('lg:grid-cols-3')
})

it('textos sem promessas que o sistema nao cumpre; aviso de nao diagnostico', () => {
  montarTela(<ConhecaPage />)
  const texto = document.body.textContent ?? ''
  expect(texto).not.toMatch(/100% anonimizado|Conforme a LGPD|UFSC/)
  expect(texto).toContain('Anonimização em camadas, validada pelo curador')
  expect(texto).toContain('Não se destina a diagnóstico')
  // para quem: icones desenhados, sem emoji
  expect(texto).not.toMatch(/🎓|📘|🛡️|🔬|🦷/u)
})

it('nao usa classe de estilo inexistente', () => {
  const pagina = readFileSync(resolve(__dirname, '../../../../frontend/src/app/conheca/page.tsx'), 'utf8')
  const css = readFileSync(resolve(__dirname, '../../../../frontend/src/app/globals.css'), 'utf8')
  expect(pagina).not.toContain('painel-vidro')
  expect(css).toMatch(/^\.vidro,/m)
})
