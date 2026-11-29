/**
 * Dış alım satırının satış birim fiyatı (#1148). Satış fiyatını belirlemek
 * `order.edit` yetkisidir; `parts.purchase` yetkisi (örn. çırak) yalnız ALIŞ
 * kaydeder. Yetkisiz çağıranın gönderdiği `unitPrice` yok sayılır ve satış
 * fiyatı alıştan dolar — istemciden gelen alan yetki yerine geçmez.
 */
export function resolvePurchaseSellPrice(
  requestedUnitPrice: number | undefined,
  purchasePriceKurus: number,
  canSetSellPrice: boolean,
): number {
  return canSetSellPrice && requestedUnitPrice !== undefined ? requestedUnitPrice : purchasePriceKurus
}
