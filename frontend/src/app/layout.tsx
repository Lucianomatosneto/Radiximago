import './globals.css'
import { NextIntlClientProvider } from 'next-intl'
import FundoAplicacao from '../components/fundo/FundoAplicacao'
import FusoDoNavegador from '../components/FusoDoNavegador'
import PularParaConteudo from '../components/PularParaConteudo'
import TituloDaPagina from '../components/TituloDaPagina'
import TermoCiencia from '../components/TermoCiencia'
import AvisoSessao from '../components/AvisoSessao'
import AvisoPinturaPendente from '../components/AvisoPinturaPendente'
import ConvitePendente from '../components/convites/ConvitePendente'
import { SCRIPT_TEMA_INICIAL } from '../lib/tema'
import { SCRIPT_VISUAL_INICIAL } from '../lib/visual'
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

  // Tema visual padrao do sistema, definido pela variavel de ambiente
  // RADIX_VISUAL_PADRAO (classico|novo). Sem definicao, "classico" - a
  // identidade de sempre. Carimbamos no <html> para que (1) quem nunca
  // escolheu ja veja o padrao certo sem "piscar" e (2) o botao VisualToggle
  // saiba qual e o padrao. A escolha manual do usuario (se houver) e aplicada
  // por cima pelo SCRIPT_VISUAL_INICIAL antes da 1a pintura. Ver lib/visual.ts.
  const visualPadrao = process.env.RADIX_VISUAL_PADRAO === 'novo' ? 'novo' : 'classico'

  return (
    <html
      lang={langHtml(locale)}
      // data-visual (classico|novo) NAO e escrito aqui pelo React de proposito:
      // o botao VisualToggle troca esse atributo direto no DOM, e se o React
      // tambem o controlasse haveria conflito (o tema novo "nao acionava"). Igual
      // ao claro/escuro, que usa uma CLASSE que o React nao controla. Quem define
      // o data-visual antes da 1a pintura e o SCRIPT_VISUAL_INICIAL (abaixo), a
      // partir deste data-visual-padrao e da escolha salva. Ver lib/visual.ts.
      data-visual-padrao={visualPadrao}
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
        <script
          // Aplica a escolha manual do tema visual (classico/novo) antes do
          // 1o paint, por cima do padrao ja carimbado no <html> - ve
          // lib/visual.ts. Sem escolha, nada muda (fica no padrao).
          dangerouslySetInnerHTML={{ __html: SCRIPT_VISUAL_INICIAL }}
        />
      </head>
      <body>
        <NextIntlClientProvider>
          <FusoDoNavegador>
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
            {/* pintura que falhou ao salvar, mesmo depois de sair da tela (22/12/2026) */}
            <AvisoPinturaPendente />
          </FusoDoNavegador>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
