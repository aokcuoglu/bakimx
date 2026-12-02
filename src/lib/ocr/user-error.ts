/**
 * Kullanıcıya olduğu gibi gösterilmesi bilinçli olan OCR hatası (okunamayan
 * fotoğraf, dönüştürülemeyen HEIC, boyut aşımı). Mesaj Türkçe ve kullanıcıya
 * yöneliktir; route'lar bunu 4xx + mesajla döner, sunucu hatası olarak loglamaz.
 */
export class OcrUserError extends Error {
  readonly status: 413 | 422

  constructor(message: string, status: 413 | 422 = 422) {
    super(message)
    this.name = "OcrUserError"
    this.status = status
  }
}
