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
  return actionAwareRedirect(request, absoluteTarget)
}

function isActionRequest(request: Request): boolean {
  return request.method === "POST" && request.headers.has("next-action")
}

/**
 * Genel biçim (#1521): oturumsuz action POST'u login'e giderken de aynı sorun vardı (düz 307 →
 * "unexpected response"; prod app ana makinesinde hedef başka origin olduğundan fetch tümden
 * ölüyordu). İstemci (`server-action-reducer.js:84-108,222-227,248-253`): başlık `assignLocation`
 * ile kanonik URL'ye göre çözülür (sorgu korunur), origin farklıysa `isExternalURL` → tam sayfa
 * gezinti (`completeHardNavigation`); boş `text/plain` gövde yalnız yönlendirme varken kabul edilir.
 *
 * - Aynı origin hedef: başlık yol + sorgu, GÖRELİ (bkz. yukarıdaki 0.0.0.0 notu).
 * - `externalOrigin` verilmiş ve hedef o origin'deyse: mutlak başlık, istemci tam sayfa gider.
 *   `externalOrigin` sabit yapılandırmadan gelmeli, asla `request.url`'den türetilmemeli.
 * - Action olmayan istek: bire bir eski `NextResponse.redirect`.
 *
 * Göreli başlık sertleştirmesi (#1521): baştaki `//` istemcide protokol-göreli çözülüp başka
 * siteye gider → baştaki eğik çizgiler teke indirilir. Next başlığı `split(';')` ile böler →
 * yol/sorgudaki `;` `%3B` yazılır (`URL` serileştirmesi pathname'de `;`'yi kodlamaz).
 */
export function actionAwareRedirect(
  request: Request,
  target: string | URL,
  options: { externalOrigin?: string } = {},
): NextResponse {
  if (!isActionRequest(request)) return NextResponse.redirect(target)
  const url = new URL(target)
  const header =
    options.externalOrigin && url.origin === new URL(options.externalOrigin).origin
      ? url.toString()
      : `${url.pathname.replace(/^\/{2,}/, "/")}${url.search}`.replaceAll(";", "%3B")
  return new NextResponse(null, {
    status: 303,
    headers: { "x-action-redirect": `${header};push`, "content-type": "text/plain" },
  })
}
