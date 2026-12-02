/**
 * GetirBakım partner çağrılarında son müşteri kimliği (#1205).
 *
 * GetirBakım fiyatı ATÖLYE BAŞINA verir: aynı partner anahtarıyla gelen iki
 * atölye farklı iskonto alabilir. Hangi atölye için fiyatlandıracağını
 * `X-Partner-Customer-Id` başlığından okur. Değer her zaman oturumun AKTİF
 * atölye kimliğidir (şube düzeyi) — istemciden gelen hiçbir veri bu başlığa
 * giremez; çağıranlar kimliği `requireAuth()` / route kapısından geçirir.
 *
 * FAIL-SOFT: kimlik beklenen biçimde değilse başlık hiç gönderilmez ve partner
 * varsayılan fiyatı döner. Bu modül fırlatmaz ve değeri loga yazmaz.
 */

export const PARTNER_CUSTOMER_ID_HEADER = "X-Partner-Customer-Id"

const PARTNER_CUSTOMER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/

/**
 * Telefon numarası koruması: ayırıcılar atılınca 10–12 haneden ibaret bir değer
 * (5551234567, 905551234567) kişisel veri olabilir, dışarı gönderilmez.
 */
const PHONE_LIKE_PATTERN = /^\d{10,12}$/

export function partnerCustomerId(workshopId: string): string | null {
  if (typeof workshopId !== "string") return null
  if (!PARTNER_CUSTOMER_ID_PATTERN.test(workshopId)) return null
  if (PHONE_LIKE_PATTERN.test(workshopId.replace(/[._:-]/g, ""))) return null
  return workshopId
}

export function partnerCustomerHeaders(workshopId: string): Record<string, string> {
  const id = partnerCustomerId(workshopId)
  return id ? { [PARTNER_CUSTOMER_ID_HEADER]: id } : {}
}
