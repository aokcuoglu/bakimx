import { NextResponse } from "next/server"

/**
 * Teknisyen kapısı yönlendirmesi (#1516). Çerezdeki rol bayatlayıp usta/çırak/staff'a
 * düşünce, açık sekmedeki ofis ekranının server action POST'u middleware'de yakalanır.
 * Düz 307, fetch'in /technician HTML'ini action yanıtı sanmasına yol açar ("An unexpected
 * response was received from the server") ve hata ekranı açılır. Action isteğine, Next'in
 * kendi `redirect()` yanıtıyla aynı biçimde (`x-action-redirect`, boş `text/plain` gövde)
 * cevap verilir; istemci yönlendiriciyle /technician'a gider.
 *
 * Başlık HER ZAMAN yol-yalnız yazılır: `next start`/standalone'da `request.url` bağlanma
 * adresinden kurulur (`https://0.0.0.0:3299/…`), mutlak bir başlık istemcide dış adres
 * sayılıp ölü bir adrese tam sayfa gezinti yapar. İstemci yolu kendi `canonicalUrl`'ine
 * göre çözer. Düz yönlendirmede (`Location`) mutlak adres kalır; Next onu göreleştirir.
 */
export function technicianRedirect(request: Request, absoluteTarget: string): NextResponse {
  if (request.method === "POST" && request.headers.has("next-action")) {
    return new NextResponse(null, {
      status: 303,
      headers: { "x-action-redirect": `${new URL(absoluteTarget).pathname};push`, "content-type": "text/plain" },
    })
  }
  return NextResponse.redirect(absoluteTarget)
}
