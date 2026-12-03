/**
 * Arama kutusunda ham girdi değişince sonuçlar sıfırlanmalı mı? Arama anahtarı
 * kırpılmış metindir; yalnız boşluk eklemek/silmek anahtarı değiştirmez, yani
 * yeni istek de gelmez — sonuçları boşaltmak listeyi bir sonraki harfe kadar
 * boş bırakır.
 */
export function searchKeyChanged(previous: string, next: string): boolean {
  return previous.trim() !== next.trim()
}
