"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import {
  Users,
  UserPlus,
  Mail,
  Search,
  MoreHorizontal,
  Copy,
  Check,
  KeyRound,
  Loader2,
  RotateCw,
  X,
  TriangleAlert,
  MailX,
} from "lucide-react"
import type { UserRole } from "@prisma/client"
import { PLAN_LABELS, PLAN_SEATS, type PlanTier } from "@/lib/plan"
import { trackMarketingEvent } from "@/lib/marketing-analytics"
import { getSupportWhatsAppUrl } from "@/lib/support-whatsapp"
import { cn } from "@/lib/utils"
import { GENERIC_ACTION_ERROR, gateCtaFor, isNextRedirectError } from "@/lib/action-client-error"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_RANK, roleRequiresEmail, rolesUpTo } from "@/lib/roles"
import { canEditMemberEmail } from "@/lib/member-email-rules"
import { typedResolver } from "@/lib/validations/resolver"
import { inviteMemberSchema, type InviteMemberFormValues } from "@/lib/validations/settings"
import {
  inviteMemberAction,
  resendInviteAction,
  resetMemberPasswordAction,
  revokeInviteAction,
  assignMemberTeamAction,
  updateMemberRoleAction,
  setMemberActiveAction,
  resendMemberEmailVerificationAction,
  cancelMemberEmailVerificationAction,
  removeMemberEmailAction,
} from "@/app/(app)/settings/team/actions"
import { AddLocalMemberForm } from "@/components/settings/add-local-member-form"
import {
  MemberCredentialsDialog,
  type IssuedCredentials,
} from "@/components/settings/member-credentials-dialog"
import { WorkshopEntryQR } from "@/components/settings/workshop-entry-qr"
import {
  AddMemberEmailDialog,
  type AddMemberEmailTarget,
} from "@/components/settings/add-member-email-dialog"

/**
 * E-postasız yoldan açılabilen roller (BAK-37). `owner`/`manager` bilerek yok —
 * onlarda e-posta zorunlu, e-posta davetiyle gelirler.
 */
const LOCAL_MEMBER_ROLES: UserRole[] = ["usta", "cirak"]

export type TeamMember = {
  id: string
  /** E-postasız (kullanıcı adıyla açılmış) üyelerde NULL — BAK-40. */
  email: string | null
  username: string | null
  firstName: string | null
  lastName: string | null
  role: UserRole
  isActive: boolean
  /** BAK-39: Teknicyen kaydıyla eşleştirilmiş ise bu id'dir, yoksa null. */
  technicianId: string | null
  teamId?: string | null
  teamName?: string | null
  /**
   * #1447: sahibin eklediği, üyenin henüz doğrulamadığı adres. `email`'e
   * yazılmaz; doğrulanınca `email`'e taşınır ve bu alan düşer.
   */
  pendingEmail?: { email: string; expired: boolean } | null
}
export type PendingInvite = {
  id: string
  email: string
  role: UserRole
  expiresAt: string
}
export type AccountMissingPersonnel = {
  id: string
  fullName: string
  role: string
  isActive: boolean
}

// Sabit renk YOK — tema token'ları (bkz. proje UI kuralları). Rozet tonu
// yetkinin ağırlığını yansıtır: yönetici > müdür > usta > çırak > eski kayıt.
const ROLE_BADGE: Record<UserRole, string> = {
  owner: "bg-primary/10 text-primary-strong border-primary/20",
  manager: "bg-primary/5 text-foreground border-primary/20",
  usta: "bg-success/10 text-success-strong border-success/20",
  cirak: "bg-warning/10 text-warning-strong border-warning/20",
  staff: "bg-muted text-muted-foreground border-border",
}

/** Kimlik satırı: e-posta yoksa kullanıcı adı gösterilir, kutu boş kalmaz. */
function memberIdentity(m: TeamMember) {
  return m.email ?? m.username ?? "—"
}

/**
 * Şifresi panelden sıfırlanabilen üye: e-postası olmayan, kullanıcı adıyla giren
 * hesap. E-postası olan üye "şifremi unuttum" akışını kullanır — panelden şifre
 * üretmek, o hesabı sahibine haber vermeden devralmanın kısa yolu olurdu.
 */
function isLocalMember(m: TeamMember) {
  return !m.email && Boolean(m.username)
}

function memberName(m: TeamMember) {
  const n = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim()
  return n || memberIdentity(m)
}

export function TeamManagement({
  members,
  teams = [],
  invites,
  currentUserId,
  currentUserRole,
  canManage,
  initialInviteOpen = false,
  seatUsed,
  seatLimit,
  accessTier,
  workshopName,
  loginCode,
  accountMissingPersonnel,
  logoUrl,
}: {
  members: TeamMember[]
  teams?: { id: string; name: string }[]
  invites: PendingInvite[]
  currentUserId: string
  currentUserRole: UserRole
  canManage: boolean
  initialInviteOpen?: boolean
  seatUsed: number
  seatLimit: number
  accessTier: PlanTier
  workshopName: string
  /** `Workshop.loginCode` — kullanıcı adıyla girişte hangi tenant olduğunu çözer. */
  loginCode: string
  /** Migration'ın sessizce hesap uyduramadığı eski personel kayıtları. */
  accountMissingPersonnel: AccountMissingPersonnel[]
  logoUrl?: string
}) {
  const atLimit = seatUsed >= seatLimit
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [errorCode, setErrorCode] = useState<string | undefined>()
  const [lockReason, setLockReason] = useState<string | null | undefined>()
  const [showInvite, setShowInvite] = useState(canManage && initialInviteOpen)
  const [showAddLocal, setShowAddLocal] = useState(false)
  const [accountMissingId, setAccountMissingId] = useState<string | null>(null)
  /** Dolu olduğu sürece geçici şifre penceresi açık kalır — kapanınca kaybolur. */
  const [issued, setIssued] = useState<IssuedCredentials | null>(null)
  /**
   * E-posta eklenecek kullanıcı adıyla açılmış üye (#1442). Kapanınca da yerinde
   * kalır (kapanış animasyonu içeriği boşaltmasın); açıklık `emailOpen`da, her
   * açılışta artan `emailSession` pencereyi temiz formla yeniden kurar.
   */
  const [emailTarget, setEmailTarget] = useState<AddMemberEmailTarget | null>(null)
  const [emailOpen, setEmailOpen] = useState(false)
  const [emailSession, setEmailSession] = useState(0)
  /** E-postası kaldırılacak üye (#1448); aynı hedef/açıklık deseni. */
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [lastInviteUrl, setLastInviteUrl] = useState("")
  const [copied, setCopied] = useState(false)
  const [query, setQuery] = useState("")
  const [roleFilter, setRoleFilter] = useState<UserRole | "">("")

  // Varsayılan "staff" idi; #183'te bu rol LEGACY oldu ve atanabilir listesinden
  // çıkarıldı. Varsayılan güncellenmediği için davet formu, seçenekler arasında
  // BULUNMAYAN "Personel (eski)" ile açılıyor ve dokunulmazsa yeni kullanıcı eski
  // role düşüyordu. Yeni davetin makul tabanı: Usta.
  const inviteForm = useForm<InviteMemberFormValues, unknown, InviteMemberFormValues>({
    resolver: typedResolver(inviteMemberSchema),
    defaultValues: { email: "", role: "usta" },
  })

  const assignable = rolesUpTo(currentUserRole)
  // Rol atama kuralı korunur: kimse kendinden yüksek rol açamaz.
  const localAssignable = LOCAL_MEMBER_ROLES.filter((r) => assignable.includes(r))

  type ActionResult = {
    ok: boolean
    error?: string
    code?: string
    lockReason?: string | null
    inviteUrl?: string
    credentials?: IssuedCredentials
    emailDelivered?: boolean
  }

  function run(fn: () => Promise<ActionResult>, onOk?: (r: ActionResult) => void) {
    clearError()
    startTransition(async () => {
      let res: ActionResult
      try {
        res = await fn()
      } catch (err) {
        if (isNextRedirectError(err)) return
        setError(GENERIC_ACTION_ERROR)
        return
      }
      if (!res.ok) {
        setError(res.error || GENERIC_ACTION_ERROR)
        setErrorCode(res.code)
        setLockReason(res.lockReason)
      } else {
        onOk?.(res)
        router.refresh()
      }
    })
  }

  const errorCta = gateCtaFor(errorCode, lockReason)
  const inviteDialogOpen = showInvite && canManage
  // Davet diyaloğu açıkken hata diyaloğun İÇİNDE gösterilir: sayfadaki Alert modal
  // örtüsünün altında kalır, telefonda tamamen görünmez ve odak tuzağı yüzünden
  // CTA'ya ulaşılamazdı (#1287 QA).
  const errorAlert = (
    <Alert variant="destructive" className="mb-3">
      <AlertDescription>{error}</AlertDescription>
      {errorCta && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button asChild variant="destructive-outline">
            <Link href={errorCta.href}>{errorCta.label}</Link>
          </Button>
        </div>
      )}
    </Alert>
  )

  function clearError() {
    setError("")
    setErrorCode(undefined)
    setLockReason(undefined)
  }

  function copy(text: string) {
    navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  function openEmailDialog(m: TeamMember) {
    clearError()
    setEmailTarget({
      id: m.id,
      name: memberName(m),
      username: m.username,
      email: m.email,
      hasPending: Boolean(m.pendingEmail),
    })
    setEmailSession((n) => n + 1)
    setEmailOpen(true)
  }

  function canManageMember(m: TeamMember) {
    return canManage && m.id !== currentUserId && ROLE_RANK[m.role] <= ROLE_RANK[currentUserRole]
  }

  return (
    <div className="space-y-5">
      <WorkshopEntryQR workshopName={workshopName} loginCode={loginCode} logoUrl={logoUrl} />
      <div>

      {canManage && atLimit && (
        <Alert variant="warning" role="status" className="mb-4">
          <AlertDescription>
          Koltuk limitiniz dolu ({seatUsed}/{seatLimit}).
          {seatLimit <= 1 ? (
            <>
              {" "}Paketiniz tek kullanıcı içeriyor — ekibinize kullanıcı eklemek için{" "}
              <Link href="/settings/plans" onClick={() => trackMarketingEvent("feature_upgrade_clicked", { feature_id: "team", current_tier: accessTier, kind: "package", placement: "inline", destination: "plans" })} className="font-semibold underline underline-offset-2">
                {PLAN_SEATS.pro} kullanıcılı {PLAN_LABELS.pro}&apos;ni inceleyin
              </Link>
              .
            </>
          ) : (
            <>
              {" "}Ek kullanıcı için{" "}
              <Link
                href={getSupportWhatsAppUrl(`Merhaba, BakımX hesabımıza ek kullanıcı eklemek istiyoruz.${workshopName ? ` (${workshopName})` : ""}`)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackMarketingEvent("feature_upgrade_clicked", { feature_id: "team", current_tier: accessTier, kind: "package", placement: "inline", destination: "contact" })}
                className="font-semibold underline underline-offset-2"
              >
                bizimle iletişime geçin
              </Link>
              .
            </>
          )}
          </AlertDescription>
        </Alert>
      )}

      {error && !inviteDialogOpen && errorAlert}

      {lastInviteUrl && (
        <Alert variant="info" role="status" className="mb-4">
          <AlertTitle>Davet oluşturuldu 🎉</AlertTitle>
          <p className="text-xs mb-2">
            Davet bağlantısını kişiye iletin (e-posta da gönderildi). 7 gün geçerlidir.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 truncate text-xs bg-card border rounded px-2 py-1.5">{lastInviteUrl}</code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => copy(lastInviteUrl)}
              className="shrink-0"
            >
              {copied ? <Check className="size-3.5 text-success-strong" /> : <Copy className="size-3.5" />}
              {copied ? "Kopyalandı" : "Kopyala"}
            </Button>
          </div>
        </Alert>
      )}

      <Dialog
        open={showAddLocal && canManage && localAssignable.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            setShowAddLocal(false)
            setAccountMissingId(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {accountMissingId ? "Personelin giriş hesabını tamamla" : "Kullanıcı ekle"}
            </DialogTitle>
          </DialogHeader>
          <AddLocalMemberForm
            key={accountMissingId ?? "new"}
            assignableRoles={localAssignable}
            onCancel={() => {
              setShowAddLocal(false)
              setAccountMissingId(null)
            }}
            technicianId={accountMissingId ?? undefined}
            initialFullName={
              accountMissingPersonnel.find((person) => person.id === accountMissingId)?.fullName
            }
            onCreated={(credentials) => {
              setShowAddLocal(false)
              setAccountMissingId(null)
              setIssued(credentials)
              router.refresh()
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={inviteDialogOpen} onOpenChange={(open) => !open && setShowInvite(false)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ekip üyesi davet et</DialogTitle>
          </DialogHeader>
        <Form {...inviteForm}>
          <form
            onSubmit={inviteForm.handleSubmit((values) => {
              const fd = new FormData()
              fd.set("email", values.email)
              fd.set("role", values.role)
              run(
                () => inviteMemberAction(fd),
                (r) => {
                  setLastInviteUrl(r.inviteUrl || "")
                  inviteForm.reset({ email: "", role: "usta" })
                  setShowInvite(false)
                }
              )
            })}
            className="space-y-3"
          >
            {error && errorAlert}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                control={inviteForm.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>E-posta</FormLabel>
                    <FormControl>
                      <Input {...field} type="email" placeholder="ornek@atolye.com" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={inviteForm.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Rol</FormLabel>
                    <FormControl>
                      <Select value={field.value} onValueChange={(v) => v && field.onChange(v)}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {assignable.map((r) => (
                            <SelectItem key={r} value={r} description={ROLE_DESCRIPTIONS[r]}>
                              {ROLE_LABELS[r]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="flex gap-2">
              <Button variant="foreground"
                type="submit"
                size="lg"
                disabled={isPending}
                className="touch-manipulation"
              >
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                Davet Gönder
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => setShowInvite(false)}
                className="touch-manipulation"
              >
                İptal
              </Button>
            </div>
          </form>
        </Form>
        </DialogContent>
      </Dialog>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ad veya e-posta ara"
            className="pl-8"
          />
        </div>
        <Select value={roleFilter || "all"} onValueChange={(value) => setRoleFilter(value === "all" ? "" : value as UserRole)}>
          <SelectTrigger className="w-full sm:w-36">
            <SelectValue placeholder="Filtre" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm roller</SelectItem>
            {assignable.map((role) => (
              <SelectItem key={role} value={role}>{ROLE_LABELS[role]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canManage ? (
          <div className="flex gap-2">
            {localAssignable.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAccountMissingId(null)
                  setShowInvite(false)
                  setShowAddLocal(true)
                }}
              >
                <UserPlus className="size-3.5" />
                Kullanıcı ekle
              </Button>
            ) : null}
            <Button
              type="button"
              variant="foreground"
              onClick={() => {
                setShowAddLocal(false)
                setAccountMissingId(null)
                // Önceki bir satır işleminin hatası yeni davet diyaloğunda görünmesin.
                clearError()
                setShowInvite(true)
              }}
            >
              <Mail className="size-3.5" />
              Davet et
            </Button>
          </div>
        ) : null}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{seatUsed} / {seatLimit} koltuk</p>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {/* Telefonda (390 px) dört sütun ad hücresine yer bırakmıyordu: Ekip sütunu
            sm altında ad hücresine iner, rol rozeti kendi genişliğini alır (#1447). */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground sm:grid-cols-[1fr_8rem_8rem_2.5rem]">
          <span className="inline-flex items-center gap-1.5"><Users className="size-3.5" /> Kullanıcı</span>
          <span>Rol</span>
          <span className="hidden sm:block">Ekip</span>
          <span />
        </div>
        {members.filter((member) => {
          const needle = query.trim().toLocaleLowerCase("tr")
          const haystack = `${memberName(member)} ${memberIdentity(member)}`.toLocaleLowerCase("tr")
          if (needle && !haystack.includes(needle)) return false
          if (roleFilter && member.role !== roleFilter) return false
          return true
        }).map((m) => {
          const manageable = canManageMember(m)
          // E-posta değiştirme/kaldırma daha sıkı: hedef kesinlikle düşük rütbede
          // olmalı, eşit rütbede yalnız yönetici (#1448; sunucu kuralıyla aynı).
          const emailEditable = canEditMemberEmail(currentUserRole, m.role)
          const isSelf = m.id === currentUserId
          const initial = memberName(m).slice(0, 1).toLocaleUpperCase("tr")
          return (
            <div
              key={m.id}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0 sm:grid-cols-[1fr_8rem_8rem_2.5rem]",
                m.isActive ? "bg-card" : "bg-muted",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-warning/15 text-[11px] font-semibold text-warning-strong">
                  {initial}
                </span>
                <div className="flex min-w-0 flex-col">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn("truncate text-sm font-medium", m.isActive ? "text-foreground" : "text-muted-foreground")}>
                      {memberName(m)}
                      {isSelf ? <span className="ml-1 font-normal text-muted-foreground">(Siz)</span> : null}
                    </span>
                    <span className="hidden truncate text-sm text-muted-foreground sm:inline">{memberIdentity(m)}</span>
                    {!m.isActive ? <span className="text-[10px] text-muted-foreground">Pasif</span> : null}
                  </div>
                  {m.teamName ? (
                    <span className="truncate text-xs text-muted-foreground sm:hidden">Ekip: {m.teamName}</span>
                  ) : null}
                  {m.pendingEmail ? (
                    <span
                      className={cn(
                        "break-all text-xs",
                        m.pendingEmail.expired ? "text-warning-strong" : "text-muted-foreground",
                      )}
                    >
                      {m.email
                        ? m.pendingEmail.expired
                          ? "Yeni adres doğrulamasının süresi doldu"
                          : "Yeni adres doğrulama bekliyor"
                        : m.pendingEmail.expired
                          ? "Doğrulama süresi doldu"
                          : "Doğrulama bekleniyor"}{" "}
                      · {m.pendingEmail.email}
                    </span>
                  ) : null}
                </div>
              </div>
              <span className={cn("inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[10px] font-medium border", ROLE_BADGE[m.role])}>
                {ROLE_LABELS[m.role]}
              </span>
              <span className="hidden truncate text-sm text-foreground sm:block">{m.teamName ?? "—"}</span>
              {manageable ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Üye işlemleri">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>Rol</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {assignable.map((role) => (
                          <DropdownMenuItem key={role} onClick={() => run(() => updateMemberRoleAction(m.id, role))}>
                            {ROLE_LABELS[role]}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    {teams.length > 0 && m.role !== "owner" ? (
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>Ekip</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {teams.map((team) => (
                            <DropdownMenuItem key={team.id} onClick={() => run(() => assignMemberTeamAction(m.id, team.id))}>
                              {team.name}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    ) : null}
                    <DropdownMenuSeparator />
                    {m.pendingEmail ? (
                      <>
                        <DropdownMenuItem
                          disabled={isPending}
                          onClick={() =>
                            run(
                              () => resendMemberEmailVerificationAction(m.id),
                              (result) =>
                                result.emailDelivered === false
                                  ? toast.warning("Bağlantı yenilendi ancak e-posta gönderilemedi. Biraz sonra yeniden deneyin.")
                                  : toast.success("Doğrulama e-postası yeniden gönderildi"),
                            )
                          }
                        >
                          <RotateCw className="size-3.5" /> Doğrulamayı yeniden gönder
                        </DropdownMenuItem>
                        {!m.email || emailEditable ? (
                          <DropdownMenuItem disabled={isPending} onClick={() => openEmailDialog(m)}>
                            <Mail className="size-3.5" /> Farklı adres gir
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem
                          disabled={isPending}
                          onClick={() =>
                            run(
                              () => cancelMemberEmailVerificationAction(m.id),
                              () => toast.success(m.email ? "Değişiklik iptal edildi" : "Doğrulama iptal edildi"),
                            )
                          }
                        >
                          <X className="size-3.5" /> {m.email ? "Değişikliği iptal et" : "Doğrulamayı iptal et"}
                        </DropdownMenuItem>
                      </>
                    ) : null}
                    {m.email && !m.pendingEmail && emailEditable ? (
                      <DropdownMenuItem disabled={isPending} onClick={() => openEmailDialog(m)}>
                        <Mail className="size-3.5" /> E-postayı değiştir
                      </DropdownMenuItem>
                    ) : null}
                    {m.email && m.username && !m.pendingEmail && emailEditable && !roleRequiresEmail(m.role) ? (
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={isPending}
                        onClick={() => {
                          clearError()
                          setRemoveTarget(m)
                          setRemoveOpen(true)
                        }}
                      >
                        <MailX className="size-3.5" /> E-postayı kaldır
                      </DropdownMenuItem>
                    ) : null}
                    {!m.email && !m.pendingEmail ? (
                      <DropdownMenuItem onClick={() => openEmailDialog(m)}>
                        <Mail className="size-3.5" /> E-posta ekle
                      </DropdownMenuItem>
                    ) : null}
                    {isLocalMember(m) ? (
                      <DropdownMenuItem
                        onClick={() =>
                          run(
                            () => resetMemberPasswordAction(m.id),
                            (result) => result.credentials && setIssued(result.credentials),
                          )
                        }
                      >
                        <KeyRound className="size-3.5" /> Şifre sıfırla
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={() => run(() => setMemberActiveAction(m.id, !m.isActive))}>
                      {m.isActive ? "Pasif yap" : "Aktif yap"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : <span />}
            </div>
          )
        })}
      </div>

      {accountMissingPersonnel.length > 0 && (
        <div className="mt-5 space-y-2" aria-label="Hesabı eksik personel">
          <h4 className="text-sm font-semibold text-foreground">Hesabı tamamlanacak personel</h4>
          {accountMissingPersonnel.map((person) => (
            <Alert
              key={person.id}
              variant="warning"
              className="flex items-start gap-3"
            >
              <TriangleAlert className="mt-0.5 size-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium">{person.fullName}</p>
                <p className="text-xs">
                  Bu eski personel kaydının giriş hesabı yok. Yanlış kişiye iş geçmişi bağlanmaması için otomatik eşleştirilmedi.
                </p>
                {canManage && localAssignable.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => {
                      setAccountMissingId(person.id)
                      setShowAddLocal(true)
                      setShowInvite(false)
                    }}
                  >
                    Giriş hesabını tamamla
                  </Button>
                )}
              </div>
            </Alert>
          ))}
        </div>
      )}

      {/* Pending invites */}
      {invites.length > 0 && (
        <div className="mt-5">
          <h4 className="text-sm font-semibold text-foreground mb-2">Bekleyen davetler</h4>
          <div className="space-y-2">
            {invites.map((inv) => (
              <div key={inv.id} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-lg border border-dashed border-border bg-muted/30">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <Mail className="size-4 text-muted-foreground shrink-0" />
                  <span className="text-sm text-foreground truncate">{inv.email}</span>
                  <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border", ROLE_BADGE[inv.role])}>
                    {ROLE_LABELS[inv.role]}
                  </span>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => run(() => resendInviteAction(inv.id), (r) => setLastInviteUrl(r.inviteUrl || ""))}
                      disabled={isPending}
                    >
                      <RotateCw className="size-3.5" /> Yeniden gönder
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => run(() => revokeInviteAction(inv.id))}
                      disabled={isPending}
                    >
                      <X className="size-3.5" /> İptal
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

        {/* Geçici şifre YALNIZ burada görünür; pencere kapanınca geri getirilemez. */}
        <MemberCredentialsDialog
          credentials={issued}
          workshopName={workshopName}
          loginCode={loginCode}
          onClose={() => setIssued(null)}
        />
        <AddMemberEmailDialog
          key={emailSession}
          open={emailOpen}
          member={emailTarget}
          onClose={() => setEmailOpen(false)}
          onAdded={() => {
            setEmailOpen(false)
            router.refresh()
          }}
          mode={emailTarget?.email ? "change" : "add"}
          currentEmail={emailTarget?.email ?? undefined}
        />
        <AlertDialog
          open={removeOpen && removeTarget !== null}
          onOpenChange={(next) => {
            if (!next && !isPending) setRemoveOpen(false)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>E-postayı kaldır</AlertDialogTitle>
              <AlertDialogDescription>
                <span className="break-all">{removeTarget ? memberName(removeTarget) : ""}</span> için{" "}
                <span className="break-all">{removeTarget?.email}</span> kaldırılsın mı? Üye bundan
                sonra yalnız kullanıcı adıyla (<span className="break-all">{removeTarget?.username}</span>)
                giriş yapar; şifresi değişmez.
                “Şifremi unuttum” kullanamaz, şifresini siz sıfırlarsınız.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Vazgeç</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={isPending}
                onClick={() => {
                  if (!removeTarget) return
                  const id = removeTarget.id
                  setRemoveOpen(false)
                  run(
                    () => removeMemberEmailAction(id),
                    () => toast.success("E-posta kaldırıldı"),
                  )
                }}
              >
                E-postayı kaldır
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}
