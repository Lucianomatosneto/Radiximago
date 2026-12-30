/** O dia (de hoje, ou de um instante) no relógio da pessoa, como AAAA-MM-DD. `toISOString()` dá o dia em UTC: das 21h à
 *  meia-noite de Brasília, já é o de amanhã (RDX-090). */
export function diaLocal(agora: Date = new Date()): string {
  const dois = (n: number) => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`
}
