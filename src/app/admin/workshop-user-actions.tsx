"use client"

import { useId, useState, useTransition } from "react"
import { Check, Copy, KeyRound, Loader2, MailPlus, MailX, MoreHorizontal, Pencil, ShieldCheck, UserRoundCheck, UserRoundX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { UserRole } from "@prisma/client"
import { ASSIGNABLE_ROLES, ROLE_LABELS } from "@/lib/roles"
import { sendUserPasswordReset, setWorkshopUserActive, updateWorkshopUserRole } from "@/app/admin/actions"
import { toast } from "sonner"
import { AddWorkshopUserEmailDialog } from "@/app/admin/add-workshop-user-email-dialog"
import { RemoveWorkshopUserEmailDialog } from "@/app/admin/remove-workshop-user-email-dialog"
import { evaluateAdminChangeMemberEmail, evaluateAdminRemoveMemberEmail } from "@/lib/admin/member-email"

/**
 * Destek müdahalesi (BAK-97): iş yeri detayında kullanıcı başına
 * "Şifre sıfırlama bağlantısı gönder".
 *
 * Bilerek hiçbir bağlantı GÖSTERMEZ — token yalnız kullanıcının kendi
 * e-postasına gider. Buton yalnız yetkili rollerde render edilir, ama sınır
 * sunucudadır: aksiyon her çağrıda yeteneği ve kullanıcının iş yerini
 * yeniden doğrular.
 */
export function SendPasswordResetButton({
  workshopId,
  userId,
  label,
}: {
  workshopId: string
  userId: string
  label: string
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [sent, setSent] = useState(false)

  function send() {
    setError("")
    startTransition(async () => {
      const res = await sendUserPasswordReset(workshopId, userId)
      if (res.ok) setSent(true)
      else setError(res.error || "Gönderilemedi")
    })
  }

  return (
    <div className="flex flex-col items-end gap-0.5">
      <Button
        size="sm"
        variant="outline"
        disabled={pending || sent}
        onClick={send}
        aria-label={`${label} için şifre sıfırlama bağlantısı gönder`}
      >
        {pending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : sent ? (
          <Check className="size-3.5" />
        ) : (
          <KeyRound className="size-3.5" />
        )}
        {sent ? "Gönderildi" : "Şifre bağlantısı"}
      </Button>
      {error && <span className="text-xs text-destructive-strong text-right">{error}</span>}
    </div>
  )
}

export function WorkshopUserActions({
  workshopId, actorUserId, user, canManage, canSendReset,
}: {
  workshopId: string
  /** Konsoldaki yöneticinin kullanıcı kimliği: kendi hesabına yazma önceden engellenir. */
  actorUserId: string
  user: {
    id: string
    label: string
    email: string | null
    isActive: boolean
    role: UserRole
    hasUsername: boolean
    isPlatformAdmin: boolean
  }
  canManage: boolean
  canSendReset: boolean
}) {
  const [pending, startTransition] = useTransition()
  // E-posta ekleme penceresi (#1450): her açılışta yeni `key` → form temiz
  // başlar; kapanışta değişmez → kapanış animasyonu bozulmaz.
  const [emailOpen, setEmailOpen] = useState(false)
  const [emailDialogKey, setEmailDialogKey] = useState(0)
  const [emailMode, setEmailMode] = useState<"add" | "change">("add")
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removeDialogKey, setRemoveDialogKey] = useState(0)
  const emailReasonId = useId()
  const canReset = Boolean(canSendReset && user.email && user.isActive)
  const run = (work: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    startTransition(async () => {
      const result = await work()
      if (result.ok) toast.success(success)
      else toast.error(result.error ?? "İşlem tamamlanamadı.")
    })
  }

  // Engel (kullanıcı adı yok, e-posta zorunlu rol, platform yöneticisi, kendi hesabı)
  // render sırasında hesaplanır ve maddede gösterilir; sunucu aynı kuralı yine uygular.
  const removeBlock = user.email
    ? evaluateAdminRemoveMemberEmail({
        actorUserId,
        target: {
          id: user.id,
          email: user.email,
          username: user.hasUsername ? "-" : null,
          role: user.role,
          isPlatformAdmin: user.isPlatformAdmin,
        },
      })
    : null
  // Değiştirme için sunucunun önceden reddettiği durum (platform yöneticisi / kendi hesap);
  // bu durumda kaldırma da aynı gerekçeyle kapalıdır, gerekçe satırı tek kez gösterilir.
  const changeBlocked = user.email
    ? evaluateAdminChangeMemberEmail({
        workshopId,
        actorUserId,
        target: { id: user.id, email: user.email, isPlatformAdmin: user.isPlatformAdmin },
        newEmail: "",
        emailOwner: null,
        hasLiveInvite: false,
      }) !== null
    : false
  const removeEmail = () => {
    if (removeBlock) {
      toast.error(removeBlock)
      return
    }
    setRemoveDialogKey((k) => k + 1)
    setRemoveOpen(true)
  }

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Kullanıcı işlemleri" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Kullanıcı işlemleri</DropdownMenuLabel>
        <DropdownMenuItem disabled={!canReset} onSelect={() => run(() => sendUserPasswordReset(workshopId, user.id), "Şifre bağlantısı gönderildi")}>
          <KeyRound /> Şifre bağlantısı gönder
        </DropdownMenuItem>
        {user.email && <DropdownMenuItem onSelect={() => { navigator.clipboard.writeText(user.email!); toast.success("E-posta kopyalandı") }}><Copy /> E-postayı kopyala</DropdownMenuItem>}
        <DropdownMenuSeparator />
        {canManage && <>{!user.email && <DropdownMenuItem onSelect={() => { setEmailMode("add"); setEmailDialogKey((k) => k + 1); setEmailOpen(true) }}><MailPlus /> E-posta ekle</DropdownMenuItem>}
        {user.email && <DropdownMenuItem disabled={changeBlocked} aria-describedby={changeBlocked ? emailReasonId : undefined} onSelect={() => { setEmailMode("change"); setEmailDialogKey((k) => k + 1); setEmailOpen(true) }}><Pencil /> E-postayı değiştir</DropdownMenuItem>}
        {user.email && (
          <DropdownMenuItem variant="destructive" disabled={removeBlock !== null} aria-describedby={removeBlock ? emailReasonId : undefined} onSelect={removeEmail}>
            <MailX /> E-postayı kaldır
          </DropdownMenuItem>
        )}
        {removeBlock ? <p id={emailReasonId} className="px-2 py-1.5 text-xs text-muted-foreground">{removeBlock}</p> : null}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><ShieldCheck /> Rolü değiştir</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            {ASSIGNABLE_ROLES.map((role) => <DropdownMenuItem key={role} disabled={role === user.role} onSelect={() => run(() => updateWorkshopUserRole(workshopId, user.id, role), `Rol “${ROLE_LABELS[role]}” olarak güncellendi`)}>{ROLE_LABELS[role]}</DropdownMenuItem>)}
          </DropdownMenuSubContent>
        </DropdownMenuSub><DropdownMenuSeparator />
        <DropdownMenuItem variant={user.isActive ? "destructive" : "default"} onSelect={() => run(() => setWorkshopUserActive(workshopId, user.id, !user.isActive), user.isActive ? "Kullanıcı pasifleştirildi" : "Kullanıcı etkinleştirildi")}>
          {user.isActive ? <UserRoundX /> : <UserRoundCheck />}{user.isActive ? "Kullanıcıyı pasifleştir" : "Kullanıcıyı etkinleştir"}
        </DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* E-posta yazılınca da monte kalır: yenilenen satır pencereyi kapanış animasyonu ortasında sökmesin. */}
    {canManage && (
      <AddWorkshopUserEmailDialog
        key={emailDialogKey}
        open={emailOpen}
        workshopId={workshopId}
        user={{ id: user.id, label: user.label }}
        mode={emailMode}
        currentEmail={user.email ?? undefined}
        onClose={() => setEmailOpen(false)}
      />
    )}
    {canManage && user.email && (
      <RemoveWorkshopUserEmailDialog
        key={`remove-${removeDialogKey}`}
        open={removeOpen}
        workshopId={workshopId}
        user={{ id: user.id, label: user.label, email: user.email }}
        onClose={() => setRemoveOpen(false)}
      />
    )}
    </>
  )
}
