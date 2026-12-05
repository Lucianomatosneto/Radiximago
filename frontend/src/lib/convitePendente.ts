/**
 * CONVITE PENDENTE (05/12/2026, Documento Mestre parte 8.2).
 *
 * O link do convite leva so ao cadastro (/solicitar-acesso?convite=...).
 * A tela guarda o codigo NESTE navegador; depois que a pessoa se cadastra e
 * entra, <ConvitePendente> envia o codigo ao servidor (POST /convites/aceitar)
 * e apaga. O codigo nao abre nada sozinho: quem convidou ainda autoriza.
 */
const CHAVE = 'radix-convite-pendente'
const FORMATO = /^[A-Za-z0-9_-]{20,200}$/

export function guardarConviteDaUrl(busca: string): boolean {
  const codigo = new URLSearchParams(busca).get('convite')
  if (!codigo || !FORMATO.test(codigo)) return false
  try {
    localStorage.setItem(CHAVE, codigo)
  } catch {
    return false
  }
  return true
}

export function lerConvitePendente(): string | null {
  try {
    const codigo = localStorage.getItem(CHAVE)
    return codigo && FORMATO.test(codigo) ? codigo : null
  } catch {
    return null
  }
}

export function esquecerConvitePendente(): void {
  try {
    localStorage.removeItem(CHAVE)
  } catch {
    // navegador sem armazenamento: nada a apagar
  }
}
