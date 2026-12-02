/**
 * Müşteri adını mükerrer eşleştirmesi için bir anahtara indirger (#1237).
 *
 * Teknisyenler aynı firmayı "ABC OTO", "Abc Oto." ve "ABCOTO" diye ayrı kayıt
 * olarak açabiliyor; liste araması (`contains` + `insensitive`) boşluk ve Türkçe
 * harf farkını yakalamadığı için bunlar yan yana görünmüyor. Anahtar:
 * Türkçe küçük harf, Türkçe harfler ASCII karşılığına katlanır, aksanlar
 * atılır, harf ve rakam dışındaki her şey silinir. 3 karakterden kısa
 * anahtarlar ("A", "Ali" değil "Al") gürültü ürettiği için boş döner.
 */
const TR_FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
}

const MIN_KEY_LENGTH = 3

export function normalizeCustomerNameKey(name: string | null | undefined): string {
  if (!name) return ""
  const key = name
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (ch) => TR_FOLD[ch] ?? ch)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]/g, "")
  return key.length >= MIN_KEY_LENGTH ? key : ""
}
