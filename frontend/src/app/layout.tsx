import './globals.css'
import { NextIntlClientProvider } from 'next-intl'
import FundoAplicacao from '../components/fundo/FundoAplicacao'
import PularParaConteudo from '../components/PularParaConteudo'
import TituloDaPagina from '../components/TituloDaPagina'
import TermoCiencia from '../components/TermoCiencia'
import AvisoSessao from '../components/AvisoSessao'
import ConvitePendente from '../components/convites/ConvitePendente'
import { SCRIPT_TEMA_INICIAL } from '../lib/tema'
import { langHtml } from '../lib/idioma'
import { getLocale, getTranslations } from 'next-intl/server'

// Descricao do <meta> segue o mesmo idioma detectado pra pagina (ver
// i18n/request.ts) - reaproveita Inicio.subtitulo em vez de duplicar o
// texto aqui. A marca ("Rádix Imago") e nome proprio e continua igual nos dois
// idiomas; o titulo de cada tela e acrescentado no navegador por
// components/TituloDaPagina.tsx (a partir do <h1> da pagina).
export async function generateMetadata() {
  const t = await getTranslations('Inicio')
  return {
    title: 'Rádix Imago',
    description: t('subtitulo'),
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Idioma detectado para esta visita (navegador da pessoa ou escolha
  // manual dela - ver src/i18n/request.ts). So usado aqui pro atributo
  // "lang" do HTML (importante pra acessibilidade e leitores de tela);
  // o NextIntlClientProvider abaixo ja pega o idioma e as traducoes
  // certas sozinho, sem precisar passar como propriedade.
  const locale = await getLocale()

  return (
    <html
      lang={langHtml(locale)}
      // Impede a traducao automatica do navegador (Google Tradutor do
      // Chrome): ela troca os textos da pagina por baixo do React e causa
      // o erro "o conteudo do texto nao corresponde" (hidratacao). O
      // sistema ja tem portugues e ingles proprios (seletor PT/EN).
      translate="no"
      // o tema (classe "dark"/"light") e posto por um script ANTES do React
      // carregar (sem piscar a tela) - entao a classe do <html> difere do
      // HTML do servidor de proposito. Aviso padrao do Next para esse caso.
      suppressHydrationWarning
    >
      <head>
        <meta name="google" content="notranslate" />
        <script
          // Aplica o tema antes do 1o paint, pra nao "piscar" escuro e
          // depois trocar pra claro (ou vice-versa): a escolha salva ou, sem
          // escolha, o tema do computador/celular - ve lib/tema.ts.
          dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA_INICIAL }}
        />
      </head>
      <body>
        <NextIntlClientProvider>
          <PularParaConteudo />
          <TituloDaPagina />
          {/* mapa-mundi de fundo (padrao visual de todas as telas - ver FundoAplicacao) */}
          <FundoAplicacao intensity="subtle" />
          {children}
          {/* termo de ciencia a cada login (sem o aceite o servidor recusa tudo) */}
          <TermoCiencia />
          {/* convite aberto antes do cadastro: aceito depois do login (05/12/2026) */}
          <ConvitePendente />
          {/* aviso 5 min antes de a sessao vencer (BUG-34, 06/12/2026) */}
          <AvisoSessao />
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
