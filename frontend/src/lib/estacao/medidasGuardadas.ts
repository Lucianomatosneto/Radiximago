/**
 * MEDIDAS QUE FICAM GUARDADAS (RDX-036 / R-02, 23/12/2026).
 *
 * As medidas da Estacao viviam so na memoria da pagina: fechar o navegador
 * apagava tudo. Agora cada serie tem um "caderno", gravado no servidor por
 * pessoa (backend/app/modules/medidas_guardadas.py).
 *
 * Regras:
 *  - guarda a POSICAO na imagem, nunca o valor em mm: com a escala calibrada
 *    depois, a medida reaberta sai certa;
 *  - o caderno vale para a pagina inteira: fechar e reabrir o exame, ou cair a
 *    placa de video, nao perde o que ainda nao foi confirmado;
 *  - enquanto a lista do servidor nao chegou, nada e gravado: gravar "vazio"
 *    apagaria o que estava la;
 *  - se outra janela gravou antes (409), as duas listas sao juntadas, medida a
 *    medida. Na duvida, a medida fica;
 *  - falha da rede ou do servidor e tentada de novo sozinha, e sair da pagina
 *    com algo pendente pede confirmacao. Nada disto vai para o armazenamento do
 *    navegador (docs/SEGURANCA.md, ASVS 14.3.3).
 */
const API = process.env.NEXT_PUBLIC_API_URL

export type TipoMedida = 'distancia' | 'angulo' | 'densidade' | 'area' | 'retangulo' | 'seta'
export const PONTOS_POR_TIPO: Record<TipoMedida, number> = { distancia: 2, angulo: 3, densidade: 1, area: 4, retangulo: 4, seta: 2 }
export const MAX_MEDIDAS = 200

export interface MedidaGuardada {
  uid: string
  tipo: TipoMedida
  nome: string
  plano: 'axial' | 'sagital' | 'coronal'
  /** o numero mostrado no quadro; null com as linhas giradas */
  corte: number | null
  /** coluna, linha e corte do volume, com casas decimais */
  pontos: number[][]
  normal: number[]
  cima: number[]
  /** texto da seta */
  texto: string
  /** onde a pessoa deixou o texto da medida (null = lugar automatico) */
  rotulo: number[] | null
  /** media de cinza da area: depende da imagem, e so e recalculada quando o corte aparece */
  media: number | null
}
export interface VersaoDasMedidas { id: number; salva_em: string; medidas: MedidaGuardada[] }

/**
 * abrindo: esperando a lista do servidor · salvo · salvando · insistindo: falhou, tenta sozinho
 * erro: falhou e espera a pessoa · semLista: a lista nao veio, tenta sozinho · cheio: passou do limite
 * soNaPagina: o servidor nao conhece esta serie; as medidas valem ate sair
 */
export type EstadoDasMedidas = 'abrindo' | 'salvo' | 'salvando' | 'insistindo' | 'erro' | 'semLista' | 'cheio' | 'soNaPagina'

const perto = (a: number[], b: number[], folga: number) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= folga)
/** a mesma medida, descontado o arredondamento de ir a tela e voltar (milesimos de pixel) */
export function mesmaMedida(a: MedidaGuardada | undefined, b: MedidaGuardada | undefined): boolean {
  if (!a || !b) return a === b
  return a.tipo === b.tipo && a.nome === b.nome && a.plano === b.plano && a.corte === b.corte && a.texto === b.texto
    && a.pontos.length === b.pontos.length && a.pontos.every((p, i) => perto(p, b.pontos[i], 0.002))
    && perto(a.normal, b.normal, 1e-4) && perto(a.cima, b.cima, 1e-4)
    && (a.rotulo && b.rotulo ? perto(a.rotulo, b.rotulo, 0.002) : a.rotulo === b.rotulo)
    && (a.media !== null && b.media !== null ? Math.abs(a.media - b.media) <= Math.max(0.01, Math.abs(a.media) * 1e-4) : a.media === b.media)
}
const porUid = (l: MedidaGuardada[]) => new Map(l.map((m) => [m.uid, m]))
function mesmaLista(a: MedidaGuardada[], b: MedidaGuardada[]) {
  const deB = porUid(b)
  return a.length === b.length && a.every((m) => mesmaMedida(m, deB.get(m.uid)))
}
/** Junta o que mudou aqui com o que mudou la, a partir da ultima lista em comum. */
export function juntar(base: MedidaGuardada[], minha: MedidaGuardada[], deles: MedidaGuardada[]): MedidaGuardada[] {
  const [b, m, d] = [porUid(base), porUid(minha), porUid(deles)]
  return [...new Set([...d.keys(), ...m.keys()])].flatMap((uid) => {
    const [antes, aqui, la] = [b.get(uid), m.get(uid), d.get(uid)]
    if (mesmaMedida(antes, aqui)) return la ?? [] // aqui nada mudou: vale o que esta la
    return aqui ?? (mesmaMedida(antes, la) ? [] : la ?? []) // apagada aqui e mexida la: fica
  })
}

class ErroDoServidor extends Error {
  constructor(public status: number) { super(`HTTP ${status}`) }
}
async function pedir<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API}/medidas/serie/${caminho}`, { credentials: 'include', ...init })
  if (!r.ok) throw new ErroDoServidor(r.status)
  return r.json() as Promise<T>
}
const passageira = (e: unknown) => !(e instanceof ErroDoServidor) || e.status >= 500
interface Lista { autor: string; autor_id: number; itens: MedidaGuardada[]; versao: number; salva_em: string | null }

const ESPERA_PARA_GRAVAR_MS = 600
const PRIMEIRA_ESPERA_MS = 5000
const MAIOR_ESPERA_MS = 60_000
/** o navegador so termina sozinho, com a pagina fechada, envios de ate 64 KB */
const MAIOR_ENVIO_AO_SAIR = 60_000

export class CadernoDeMedidas {
  estado: EstadoDasMedidas = 'abrindo'
  autor = ''
  salvaEm: Date | null = null
  private autorId = 0
  /** a ultima lista confirmada pelo servidor; null = ainda nao chegou */
  private base: { itens: MedidaGuardada[]; versao: number } | null = null
  private atual: MedidaGuardada[] = []
  private guardarAnterior = false
  private aoTrocar: ((itens: MedidaGuardada[]) => void) | null = null
  private ocupado: Promise<void> | null = null
  private relogio: ReturnType<typeof setTimeout> | null = null
  private espera = PRIMEIRA_ESPERA_MS
  private ouvintes = new Set<() => void>()

  constructor(private readonly serie: string) {}

  ouvir(f: () => void): () => void {
    this.ouvintes.add(f)
    return () => { this.ouvintes.delete(f) }
  }

  /** ha algo que o servidor ainda nao confirmou */
  get pendente(): boolean {
    if (this.estado === 'soNaPagina') return false
    return this.base ? !mesmaLista(this.atual, this.base.itens) : this.atual.length > 0
  }

  /** A tela abriu a serie: busca a lista e avisa, agora e sempre que ela mudar por fora. */
  abrir(aoTrocar: (itens: MedidaGuardada[]) => void): () => void {
    this.aoTrocar = aoTrocar
    // o que ja se sabe aparece na hora, mesmo sem rede
    if (this.atual.length > 0) aoTrocar(this.atual)
    if (!this.base) this.mudarEstado('abrindo')
    void this.trabalhar(true)
    return () => {
      if (this.aoTrocar === aoTrocar) this.aoTrocar = null
      void this.gravarJa()
    }
  }

  /** O que esta na tela agora. */
  mudar(itens: MedidaGuardada[]) {
    const antes = porUid(this.atual)
    // sem mudanca de verdade, fica a de antes: ir a tela e voltar nao vira gravacao
    const nova = itens.map((m) => { const a = antes.get(m.uid); return a && mesmaMedida(a, m) ? a : m })
    if (mesmaLista(nova, this.atual)) return
    this.atual = nova
    if (!this.base || this.estado === 'soNaPagina') return avisarAoSair()
    this.mudarEstado(nova.length > MAX_MEDIDAS ? 'cheio' : 'salvando')
    this.agendar(ESPERA_PARA_GRAVAR_MS)
  }

  /** Volta a uma versao anterior; a lista de agora fica guardada como versao. */
  usarVersao(itens: MedidaGuardada[]) {
    this.guardarAnterior = true
    this.mudar(itens)
    this.aoTrocar?.(this.atual)
  }

  async versoes(): Promise<VersaoDasMedidas[]> {
    await this.gravarJa()
    return (await pedir<{ itens: VersaoDasMedidas[] }>(`${encodeURIComponent(this.serie)}/versoes`)).itens
  }

  /** "Tentar de novo", a rede voltou, ou a tela esta saindo: sem esperar a hora marcada. */
  gravarJa(): Promise<void> {
    if (this.estado === 'soNaPagina' || (this.base && !this.pendente)) return Promise.resolve()
    return this.trabalhar(false)
  }

  private mudarEstado(e: EstadoDasMedidas) {
    this.estado = e
    avisarAoSair()
    this.ouvintes.forEach((f) => f())
  }

  private agendar(ms: number) {
    if (this.relogio !== null) clearTimeout(this.relogio)
    this.relogio = setTimeout(() => { this.relogio = null; void this.trabalhar(false) }, ms)
  }

  /** uma coisa por vez: quem chega no meio espera a mesma volta */
  private trabalhar(buscar: boolean): Promise<void> {
    if (this.relogio !== null) clearTimeout(this.relogio)
    this.relogio = null
    this.ocupado ??= this.buscarEGravar(buscar || !this.base).finally(() => { this.ocupado = null })
    return this.ocupado
  }

  private async buscarEGravar(buscar: boolean) {
    try {
      if (buscar) await this.buscarLista()
      let recusas = 0
      while (this.base && this.pendente && this.atual.length <= MAX_MEDIDAS) {
        this.mudarEstado('salvando')
        try {
          await this.gravar()
        } catch (e) {
          if (!(e instanceof ErroDoServidor) || e.status !== 409 || ++recusas > 3) throw e
          await this.buscarLista()
        }
      }
      this.espera = PRIMEIRA_ESPERA_MS
      this.mudarEstado(this.atual.length > MAX_MEDIDAS ? 'cheio' : 'salvo')
    } catch (e) {
      const semLista = !this.base
      if (semLista && e instanceof ErroDoServidor && e.status === 404) return this.mudarEstado('soNaPagina')
      if (!passageira(e) && (e as ErroDoServidor).status !== 409) return this.mudarEstado('erro')
      this.mudarEstado(semLista ? 'semLista' : this.pendente ? 'insistindo' : 'salvo')
      if (semLista || this.pendente) {
        this.agendar(this.espera)
        this.espera = Math.min(this.espera * 2, MAIOR_ESPERA_MS)
      }
    }
  }

  private async buscarLista() {
    const l = await pedir<Lista>(encodeURIComponent(this.serie))
    // outra pessoa entrou nesta mesma pagina: o que estava aqui nao e dela
    if (this.autorId && this.autorId !== l.autor_id) Object.assign(this, { base: null, atual: [] })
    const junta = juntar(this.base?.itens ?? [], this.atual, l.itens)
    const mudou = !mesmaLista(junta, this.atual)
    this.base = { itens: l.itens, versao: l.versao }
    this.atual = junta
    this.autor = l.autor
    this.autorId = l.autor_id
    this.salvaEm = l.salva_em ? new Date(l.salva_em) : null
    if (mudou) this.aoTrocar?.(junta)
  }

  private async gravar() {
    const itens = this.atual
    const corpo = JSON.stringify({ itens, versao: this.base!.versao, autor_id: this.autorId, guardar_anterior: this.guardarAnterior })
    const l = await pedir<Lista>(encodeURIComponent(this.serie), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: corpo, keepalive: corpo.length < MAIOR_ENVIO_AO_SAIR,
    })
    this.guardarAnterior = false
    this.base = { itens, versao: l.versao }
    this.salvaEm = l.salva_em ? new Date(l.salva_em) : new Date()
  }
}

// ------------------------------------------------------------------ da pagina
const cadernos = new Map<string, CadernoDeMedidas>()
export function cadernoDaSerie(serie: string): CadernoDeMedidas {
  let c = cadernos.get(serie)
  if (!c) cadernos.set(serie, (c = new CadernoDeMedidas(serie)))
  return c
}
const perguntar = (ev: BeforeUnloadEvent) => ev.preventDefault()
const gravarTudo = () => cadernos.forEach((c) => void c.gravarJa())
function avisarAoSair() {
  // repetir o mesmo ouvinte nao duplica
  window.addEventListener('pagehide', gravarTudo)
  window.addEventListener('online', gravarTudo)
  if ([...cadernos.values()].some((c) => c.pendente)) window.addEventListener('beforeunload', perguntar)
  else window.removeEventListener('beforeunload', perguntar)
}
/** So para os testes: como se a pagina tivesse sido fechada. */
export function esquecerCadernos() {
  cadernos.clear()
  avisarAoSair()
}
