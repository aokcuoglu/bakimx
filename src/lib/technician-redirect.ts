import { NextResponse } from "next/server"

/**
 * Teknisyen kapısı yönlendirmesi (#1516). Çerezdeki rol bayatlayıp usta/çırak/staff'a
 * düşünce, açık sekmedeki ofis ekranının server action POST'u middleware'de yakalanır.
 * Düz 307, fetch'in /technician HTML'ini action yanıtı sanmasına yol açar ("An unexpected
 * response was received from the server") ve hata ekranı açılır. Action isteğine, Next'in
 * kendi `redirect()` yanıtıyla aynı biçimde (`x-action-redirect`, boş `text/plain` gövde)
 * cevap verilir; istemci yönlendiriciyle /technician'a gider.
 */
export function technicianRedirect(request: Request, target: string): NextResponse {
  if (request.method === "POST" && request.headers.has("next-action")) {
    return new NextResponse(null, {
      status: 303,
      headers: { "x-action-redirect": `${target};push`, "content-type": "text/plain" },
    })
  }
  return NextResponse.redirect(target)
}
