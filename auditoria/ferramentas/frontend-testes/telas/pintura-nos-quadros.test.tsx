// @vitest-environment jsdom
//
// RDX-231, teste do Luciano de 29/12/2026 na versao 215: do corte 130 para o 131, a tinta do 130 ficou 0,1 s sobre a
// imagem do 131. O motor desenha a imagem antes de a tela terminar de trocar a pintura.
import { act, cleanup, waitFor } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { montarTela, servidorFalso } from './apoio/montar'

vi.mock('../../../../frontend/src/components/segmentacao/PintorSegmentacao', () => ({ default: () => null }))
import PinturaNosQuadros from '../../../../frontend/src/components/estacao/PinturaNosQuadros'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('o motor já mostra outro corte: a tinta do corte de antes some na hora, e volta com o corte certo', async () => {
  servidorFalso({ 'GET /reconstrucao/55/geometria': { corpo: { serie_uid: 's' } }, 'GET /segmentacoes-pessoais/*': { corpo: { itens: [] } } })
  let naImagem = 130
  let mudar = (_c: number) => {}
  // a mesma funcao sempre, como na Estacao: uma nova a cada desenho refaria a conferencia sozinha
  const cena = { encaixeDoCorte: () => ({ origem: [0, 0], x: [100, 0], y: [0, 100] }), corteNaImagem: () => naImagem } as never
  const cenaAtual = () => cena
  function Tela() {
    const [corte, setCorte] = useState(130)
    const [, setPronto] = useState(false)
    mudar = setCorte
    const quadro = useRef<HTMLDivElement>(null)
    const [vazio] = useState(() => ({ current: null }))
    return (
      <>
        <div ref={(el) => { quadro.current = el; if (el) setPronto(true) }} data-quadro />
        <PinturaNosQuadros ligada serie="s" refId={55} curationId={1} elementos={{ axial: quadro, sagital: vazio, coronal: vazio, tresD: vazio }} visiveis={['axial']} cortes={{ axial: corte }} ativo="axial"
          cena={cenaAtual} espesso={false} pincel aoPegarPincel={() => {}} aoAtivar={() => {}} temTeclado={() => true} podePublicar podeVolumetria telaSeparada={null} />
      </>
    )
  }
  montarTela(<Tela />)
  const camada = () => document.querySelector<HTMLElement>('[data-quadro-pintura="axial"]')!
  await waitFor(() => expect(camada()).toBeTruthy())
  expect(camada().style.opacity).toBe('')
  naImagem = 131
  act(() => { document.querySelector('[data-quadro]')!.dispatchEvent(new Event('CORNERSTONE_IMAGE_RENDERED')) })
  expect(camada().style.opacity).toBe('0')
  act(() => mudar(131))
  expect(camada().style.opacity).toBe('')
})
