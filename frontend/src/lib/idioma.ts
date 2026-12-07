// Etiqueta completa do idioma (ex.: 'pt-BR') para formatar datas e numeros
// com toLocaleString/toLocaleDateString. O app usa codigos curtos ('pt',
// 'en', 'es', 'fr' - ver i18n/config.ts); o navegador precisa da etiqueta inteira
// para escolher o formato certo (ex.: dia/mes/ano e nomes dos meses).
const ETIQUETAS: Record<string, string> = { pt: 'pt-BR', en: 'en-US', es: 'es-ES', fr: 'fr-FR' }

export function etiquetaIdioma(idioma: string | null | undefined): string {
  return ETIQUETAS[idioma ?? ''] ?? 'pt-BR'
}

// Atributo lang do <html>: ajuda leitores de tela a pronunciar no idioma certo.
export function langHtml(idioma: string | null | undefined): string {
  return idioma === 'en' || idioma === 'es' || idioma === 'fr' ? idioma : 'pt-BR'
}
