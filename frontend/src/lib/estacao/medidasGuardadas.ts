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
 *  - o que ficou na memoria so volta a tela depois de o servidor dizer quem esta
 *    com a sessao aberta: a pagina pode ter trocado de pessoa sem recarregar;
 *  - enquanto a lista do servidor nao chegou, nada e gravado: gravar "vazio"
 *    apagaria o que estava la;
 *  - se outra janela gravou antes (409), as duas listas sao juntadas, medida a
 *    medida. Na duvida, a medida fica;
 *  - falha da rede ou do servidor e tentada de novo sozinha, e sair da pagina
 *    com algo pendente pede confirmacao. Nada disto vai para o armazenamento do
 *    navegador (docs/SEGURANCA.md, ASVS 14.3.3).
 */
import { anotarPessoaDaResposta, obterSessaoAtual, ultimaPessoaConfirmada } from '../sessao'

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
  const desistir = new AbortController()
  const relogio = setTimeout(() => desistir.abort(), LIMITE_DO_PEDIDO_MS)
  try {
    const r = await fetch(`${API}/medidas/serie/${caminho}`, { credentials: 'include', signal: desistir.signal, ...init })
    if (!r.ok) throw new ErroDoServidor(r.status)
    return await (r.json() as Promise<T>)
  } finally {
    clearTimeout(relogio)
  }
}
const passageira = (e: unknown) => !(e instanceof ErroDoServidor) || e.status >= 500
/** pedido que nunca responde conta como falha da rede; se ele chegou, a junta resolve */
const LIMITE_DO_PEDIDO_MS = 30_000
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
  /** medidas que sairam da tela porque nao se confirmou quem as fez: a tela diz (RDX-192) */
  descartadas = 0
  /** de quem e a ultima lista confirmada (`base`) */
  private autorId = 0
  /** de quem e o que esta sendo medido nesta abertura; 0 = ainda nao se sabe (RDX-092) */
  private donoDaTela = 0
  /** a ultima lista confirmada pelo servidor; null = ainda nao chegou */
  private base: { itens: MedidaGuardada[]; versao: number } | null = null
  private atual: MedidaGuardada[] = []
  /** das outras vezes que a serie foi aberta, cada uma com o seu dono: fora da tela ate se saber
   *  quem esta com a sessao */
  private aConferir: { dono: number; itens: MedidaGuardada[] }[] = []
  private precisaBuscar = true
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
    if (this.aConferir.length > 0) return this.haviaPendente || this.atual.length > 0
    return this.base ? !mesmaLista(this.atual, this.base.itens) : this.atual.length > 0
  }

  /** RDX-135: ha medidas que somem se a pagina for recarregada agora */
  get sumiria(): boolean {
    return this.pendente || (this.estado === 'soNaPagina' && this.atual.length + this.aConferir.length > 0)
  }

  private haviaPendente = false

  /** A tela abriu a serie: busca a lista e avisa, agora e sempre que ela mudar por fora. */
  abrir(aoTrocar: (itens: MedidaGuardada[]) => void): () => void {
    this.haviaPendente = this.sumiria // serie so na pagina: ate o servidor responder, vale a duvida
    if (this.atual.length > 0) this.aConferir.push({ dono: this.donoDaTela, itens: this.atual })
    this.atual = []
    this.aoTrocar = aoTrocar
    // a rede pode cair antes de a lista chegar: a dona do que for medido agora e a pessoa que o
    // servidor ja confirmou nesta pagina
    this.donoDaTela = ultimaPessoaConfirmada() ?? 0
    this.precisaBuscar = true
    this.autor = ''
    this.mudarEstado('abrindo')
    void this.trabalhar()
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
    if (this.precisaBuscar || this.estado === 'soNaPagina') return avisarAoSair()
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
    if (this.estado === 'soNaPagina' || (!this.precisaBuscar && !this.pendente)) return this.ocupado ?? Promise.resolve()
    return this.trabalhar()
  }

  private mudarEstado(e: EstadoDasMedidas) {
    this.estado = e
    avisarAoSair()
    this.ouvintes.forEach((f) => f())
  }

  private agendar(ms: number) {
    if (this.relogio !== null) clearTimeout(this.relogio)
    this.relogio = setTimeout(() => { this.relogio = null; void this.trabalhar() }, ms)
  }

  /** uma coisa por vez: quem chega no meio espera a mesma volta */
  private trabalhar(): Promise<void> {
    if (this.relogio !== null) clearTimeout(this.relogio)
    this.relogio = null
    this.ocupado ??= this.buscarEGravar().finally(() => {
      this.ocupado = null
      // reabriram a serie no fim desta volta: falta buscar de novo
      if (this.precisaBuscar && this.estado === 'abrindo') void this.trabalhar()
    })
    return this.ocupado
  }

  private async buscarEGravar() {
    try {
      let recusas = 0
      while (this.precisaBuscar || (this.pendente && this.atual.length <= MAX_MEDIDAS)) {
        if (this.precisaBuscar) await this.buscarLista()
        if (this.precisaBuscar || !this.pendente || this.atual.length > MAX_MEDIDAS) continue
        this.mudarEstado('salvando')
        try {
          await this.gravar()
        } catch (e) {
          if (!(e instanceof ErroDoServidor) || e.status !== 409 || ++recusas > 3) throw e
          this.precisaBuscar = true
        }
      }
      this.espera = PRIMEIRA_ESPERA_MS
      this.mudarEstado(this.atual.length > MAX_MEDIDAS ? 'cheio' : 'salvo')
    } catch (e) {
      const semLista = this.precisaBuscar
      if (semLista && e instanceof ErroDoServidor && e.status === 404 && (await this.valerSoNaPagina())) return
      if (semLista && !this.donoDaTela) {
        const daVez = this.aoTrocar
        const s = await obterSessaoAtual()
        if (s.estado === 'valida' && daVez && daVez === this.aoTrocar) this.donoDaTela ||= s.sessao.id
      }
      // recusa ao GRAVAR (sessao caida, dado recusado): insistir nao resolve
      if (!semLista && !passageira(e) && (e as ErroDoServidor).status !== 409) return this.mudarEstado('erro')
      this.mudarEstado(semLista ? 'semLista' : 'insistindo')
      this.agendar(this.espera)
      this.espera = Math.min(this.espera * 2, MAIOR_ESPERA_MS)
    }
  }

  /** O servidor nao conhece a serie; ainda assim, a memoria so volta para a propria pessoa. */
  private async valerSoNaPagina(): Promise<boolean> {
    const s = await obterSessaoAtual()
    if (s.estado !== 'valida') return false
    this.reconhecer(s.sessao.id, s.sessao.nome)
    this.precisaBuscar = false
    this.mudarEstado('soNaPagina')
    return true
  }

  /** Agora se sabe de quem e a sessao: devolve o que ficou da vez anterior, se for dela. */
  private reconhecer(id: number, nome: string, lista?: Lista) {
    const naTela = this.atual
    // Nada de uma pessoa passa para a outra: so volta o que foi medido por quem esta agora. O que
    // nunca teve dono conhecido fica so se a tela em que foi medido continua aberta
    const daPessoa = this.donoDaTela ? this.donoDaTela === id : this.aoTrocar !== null
    const minhas = porUid(this.aConferir.filter((l) => l.dono === id).flatMap((l) => l.itens))
    if (daPessoa) naTela.forEach((m) => { minhas.delete(m.uid); minhas.set(m.uid, m) })
    // a tela diz quantas sairam: as de dono desconhecido e as que a pessoa esta vendo agora. As de
    // outra pessoa conhecida saem em silencio, para nao revelar que existem
    const aDizer = porUid(this.aConferir.filter((l) => l.dono === 0).flatMap((l) => l.itens))
    if (!daPessoa && (this.aoTrocar !== null || !this.donoDaTela)) naTela.forEach((m) => aDizer.set(m.uid, m))
    this.atual = [...minhas.values()]
    this.aConferir = []
    if (this.autorId !== id) this.base = null
    this.donoDaTela = this.autorId = id
    this.autor = nome
    if (lista) {
      this.atual = juntar(this.base?.itens ?? [], this.atual, lista.itens)
      this.base = { itens: lista.itens, versao: lista.versao }
      this.salvaEm = lista.salva_em ? new Date(lista.salva_em) : null
    }
    const ficaram = porUid(this.atual)
    this.descartadas += [...aDizer.keys()].filter((uid) => !ficaram.has(uid)).length
    if (!mesmaLista(this.atual, naTela)) this.aoTrocar?.(this.atual)
  }
  /** a pessoa leu o aviso */
  esquecerDescartadas() {
    this.descartadas = 0
    this.ouvintes.forEach((f) => f())
  }
  private async buscarLista() {
    const daVez = this.aoTrocar
    const anotar = anotarPessoaDaResposta()
    const l = await pedir<Lista>(encodeURIComponent(this.serie))
    anotar(l.autor_id)
    // fecharam e reabriram enquanto a resposta vinha: ela pode ser da pessoa anterior
    if (daVez !== this.aoTrocar && this.aoTrocar) return
    this.precisaBuscar = false
    this.reconhecer(l.autor_id, l.autor, l)
  }

  private async gravar() {
    const itens = this.atual
    const corpo = JSON.stringify({ itens, versao: this.base!.versao, autor_id: this.autorId, guardar_anterior: this.guardarAnterior })
    const l = await pedir<Lista>(encodeURIComponent(this.serie), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: corpo, keepalive: new Blob([corpo]).size < MAIOR_ENVIO_AO_SAIR,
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
/** alguma serie aberta nesta pagina tem medida que so existe aqui (o navegador nem sempre pergunta antes) */
export const haMedidasSoNestaPagina = () => [...cadernos.values()].some((c) => c.sumiria)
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
