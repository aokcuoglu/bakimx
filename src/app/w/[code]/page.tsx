import Image from "next/image"
import { prisma } from "@/lib/db"
import { WorkshopLoginForm } from "@/components/auth/workshop-login-form"
import { PRIVATE_ROBOTS } from "@/lib/seo"

export const metadata = {
  title: "İş Yeri Girişi",
  description: "İş yerinize özel giriş ekranı",
  robots: PRIVATE_ROBOTS,
}

export default async function WorkshopLoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>
  searchParams: Promise<{ redirect?: string }>
}) {
  const { code: rawCode } = await params
  const { redirect } = await searchParams
  const code = rawCode.toLowerCase()

  const workshop = await prisma.workshop.findUnique({
    where: { loginCode: code },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      closedAt: true,
    },
  })

  // #1176: kapatılmış şubenin giriş sayfası bilinmeyen kodla aynı yanıtı verir.
  if (!workshop || workshop.closedAt) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
        <div className="text-center">
          <h1 className="text-lg font-bold text-foreground">İş yeri bulunamadı</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Lütfen giriş kodunu kontrol edip tekrar deneyiniz.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-sm">
          {/* Atölyenin logosu ve adı */}
          {workshop.logoUrl && (
            <div className="mb-8 flex justify-center">
              <Image
                src={workshop.logoUrl}
                alt={workshop.name}
                width={200}
                height={64}
                unoptimized
                className="max-h-16 max-w-[200px] object-contain"
              />
            </div>
          )}

          <div className="mb-8 text-center">
            <h1 className="text-2xl font-bold text-foreground">{workshop.name}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Hesabınıza giriş yapın
            </p>
          </div>

          <WorkshopLoginForm workshopCode={code} redirect={redirect} />
        </div>
      </div>
    </div>
  )
}
