/**
 * Histórico simples de desfazer/refazer (11/12/2026, pedido do Luciano para a
 * angulação do Reformatar). Genérico — guarda "fotos" de um estado qualquer e
 * anda nelas — para poder ser testado sem o motor de imagens (Cornerstone).
 *
 * Como funciona:
 *  - `iniciar(foto)` guarda a foto do estado ANTES da 1ª ação (a base), uma vez;
 *  - `registrar(foto)` guarda a foto DEPOIS de cada ação e descarta o "refazer"
 *    que estava pendente (ramo novo);
 *  - `desfazer()`/`refazer()` andam para trás/frente e devolvem a foto a aplicar
 *    (ou null quando não há para onde ir);
 *  - `estado` diz se há o que desfazer/refazer (para habilitar os botões).
 */
export class Historico<T> {
  private itens: T[] = []
  private pos = -1

  /** guarda a base (estado antes da 1ª ação); só tem efeito na 1ª vez */
  iniciar(foto: T): void {
    if (this.itens.length === 0) {
      this.itens = [foto]
      this.pos = 0
    }
  }

  /** guarda a foto depois de uma ação, apagando o "refazer" pendente */
  registrar(foto: T): void {
    this.itens = this.itens.slice(0, this.pos + 1)
    this.itens.push(foto)
    this.pos = this.itens.length - 1
  }

  /** volta uma ação; devolve a foto a aplicar ou null se não há o que desfazer */
  desfazer(): T | null {
    if (this.pos > 0) {
      this.pos -= 1
      return this.itens[this.pos]
    }
    return null
  }

  /** avança uma ação; devolve a foto a aplicar ou null se não há o que refazer */
  refazer(): T | null {
    if (this.pos < this.itens.length - 1) {
      this.pos += 1
      return this.itens[this.pos]
    }
    return null
  }

  get estado(): { podeDesfazer: boolean; podeRefazer: boolean } {
    return { podeDesfazer: this.pos > 0, podeRefazer: this.pos < this.itens.length - 1 }
  }
}
