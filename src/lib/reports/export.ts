export type CsvCell = string | number | null

export type CsvOptions = {
  /** Excel/Sheets formül enjeksiyonuna karşı `= + - @` TAB CR LF ile başlayan metni `'` ile öne alır (#1201). */
  neutralizeFormulas?: boolean
  /** Satır sonu; varsayılan `\n`. Excel için `\r\n`. */
  eol?: string
}

const FORMULA_LEAD = /^[=+\-@\t\r\n]/
const PLAIN_NUMBER = /^-?\d+([.,]\d+)?$/

/**
 * Hücre bir formül gibi yorumlanabilirse (`=HYPERLINK(…)`) başına `'` koyar.
 * Düz sayılar (`-50,00`, `12.5`) muaftır — tutar sütunları bozulmaz.
 */
export function neutralizeCsvCell(value: string): string {
  if (!FORMULA_LEAD.test(value) || PLAIN_NUMBER.test(value)) return value
  return `'${value}`
}

/** Tek CSV satırı (satır sonu YOK). Kaçırma kuralı ayraçla birlikte değişir. */
export function csvLine(cells: readonly CsvCell[], delimiter: string = ",", options: CsvOptions = {}): string {
  const escapeField = (value: CsvCell): string => {
    if (value === null || value === undefined) return ""
    let str = String(value)
    if (options.neutralizeFormulas) str = neutralizeCsvCell(str)
    if (str.includes(delimiter) || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }
  return cells.map(escapeField).join(delimiter)
}

/**
 * RFC 4180 CSV üretir. `delimiter` varsayılan olarak virgüldür; Türkçe Excel'de
 * çift tıklamayla açılacak dosyalar (katalog içe aktarım şablonu, BAK-34)
 * noktalı virgül ister. Kaçırma kuralı ayraçla birlikte değişir — aksi hâlde
 * `;` ayraçlı bir dosyada içinde noktalı virgül geçen alan tırnaklanmaz ve
 * kolonlar kayar. Varsayılan çıktı bayt bayt aynı kalır (`options` verilmezse).
 */
export function generateCSV(
  headers: string[],
  rows: CsvCell[][],
  delimiter: string = ",",
  options: CsvOptions = {},
): string {
  const lines = [csvLine(headers, delimiter, options), ...rows.map((row) => csvLine(row, delimiter, options))]
  return lines.join(options.eol ?? "\n")
}

export function downloadCSV(csvContent: string, filename: string) {
  const BOM = "\uFEFF"
  const blob = new Blob([BOM + csvContent], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function printCurrentView() {
  window.print()
}