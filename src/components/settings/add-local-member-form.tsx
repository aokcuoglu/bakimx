"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { Check, Loader2, UserPlus, X } from "lucide-react"
import type { UserRole } from "@prisma/client"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { gateCtaFor } from "@/lib/action-client-error"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/roles"
import { normalizeUsername, suggestUsername } from "@/lib/user-identity"
import {
  checkUsernameAvailabilityAction,
  createLocalMemberAction,
} from "@/app/(app)/settings/team/actions"
import type { IssuedCredentials } from "@/components/settings/member-credentials-dialog"

/** Kullanıcı adı sorgusu tuş başına atılmasın. */
const AVAILABILITY_DEBOUNCE_MS = 400

type Availability =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "available" }
  | { state: "taken"; message: string }

/**
 * E-postası olmayan usta/çırak açma formu (BAK-37).
 *
 * E-posta davet akışının YANINDA durur, onun yerine geçmez: büro personeli ve
 * müdürler davetle gelmeye devam eder (o rollerde e-posta zorunlu — BAK-40).
 */
export function AddLocalMemberForm({
  assignableRoles,
  onCreated,
  onCancel,
  technicianId,
  initialFullName = "",
}: {
  assignableRoles: UserRole[]
  onCreated: (credentials: IssuedCredentials) => void
  onCancel: () => void
  technicianId?: string
  initialFullName?: string
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [errorCode, setErrorCode] = useState<string | undefined>()
  const [lockReason, setLockReason] = useState<string | null | undefined>()
  const nameParts = initialFullName.trim().split(/\s+/)
  const [firstName, setFirstName] = useState(nameParts.shift() ?? "")
  const [lastName, setLastName] = useState(nameParts.join(" "))
  const [username, setUsername] = useState("")
  const [role, setRole] = useState<UserRole>(assignableRoles[0] ?? "usta")
  /** Son gelen sunucu cevabı, HANGİ kullanıcı adına ait olduğuyla birlikte. */
  const [checked, setChecked] = useState<{
    username: string
    available: boolean
    error?: string
  } | null>(null)
  /** Kullanıcı alana bir kez dokunduysa öneri artık üzerine yazmaz. */
  const usernameTouched = useRef(false)

  const normalized = normalizeUsername(username)

  const debouncedUsername = useDebouncedValue(normalized, normalized ? AVAILABILITY_DEBOUNCE_MS : 0)

  // Anlık müsaitlik geri bildirimi. Yarış koşulu kapalı: istek yalnız canlı ve
  // gecikmeli değer eşitken atılır (yazarken önceki cleanup zaten iptal eder),
  // sunucu eylemi iptal edilemediği için `cancelled` bayrağı durur ve cevap
  // kendi kullanıcı adıyla saklanıp aşağıda eşleşme kontrolünden geçiyor.
  useEffect(() => {
    if (!normalized || debouncedUsername !== normalized) return
    let cancelled = false
    void checkUsernameAvailabilityAction(normalized).then((res) => {
      if (!cancelled) {
        setChecked({ username: normalized, available: res.available, error: res.error })
      }
    })
    return () => {
      cancelled = true
    }
  }, [normalized, debouncedUsername])

  // Durum TÜRETİLİR, effect içinde setState ile yazılmaz: yazılsaydı her tuşta
  // fazladan bir render turu doğardı (react-hooks/set-state-in-effect).
  const availability: Availability = !normalized
    ? { state: "idle" }
    : checked?.username !== normalized
      ? { state: "checking" }
      : checked.available
        ? { state: "available" }
        : { state: "taken", message: checked.error ?? "Bu kullanıcı adı kullanılamaz." }

  /** Ad-soyad değiştikçe kullanıcı adı önerisi — sahip her seferinde ad uydurmasın. */
  function handleNameChange(next: { firstName?: string; lastName?: string }) {
    const first = next.firstName ?? firstName
    const last = next.lastName ?? lastName
    if (next.firstName !== undefined) setFirstName(next.firstName)
    if (next.lastName !== undefined) setLastName(next.lastName)
    if (!usernameTouched.current) setUsername(suggestUsername(first, last))
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError("")
    setErrorCode(undefined)
    setLockReason(undefined)
    const fd = new FormData()
    fd.set("firstName", firstName)
    fd.set("lastName", lastName)
    fd.set("username", normalized)
    fd.set("role", role)
    if (technicianId) fd.set("technicianId", technicianId)
    startTransition(async () => {
      const res = await createLocalMemberAction(fd)
      if (res.ok) {
        onCreated(res.credentials)
      } else {
        setError(res.error)
        setErrorCode(res.code)
        setLockReason("lockReason" in res ? res.lockReason : undefined)
      }
    })
  }

  const cta = gateCtaFor(errorCode, lockReason)

  const canSubmit =
    !isPending &&
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    availability.state === "available"

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3"
    >
      <div>
        <p className="text-xs text-muted-foreground">
          E-posta adresi olmayan usta ve çıraklar için. Sistem tek seferlik bir geçici şifre üretir.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          {cta && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild variant="destructive-outline">
                <Link href={cta.href}>{cta.label}</Link>
              </Button>
            </div>
          )}
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="local-first-name" className="text-xs text-muted-foreground">
            Ad *
          </Label>
          <Input
            id="local-first-name"
            value={firstName}
            onChange={(e) => handleNameChange({ firstName: e.target.value })}
            placeholder="Mehmet"
            autoComplete="off"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="local-last-name" className="text-xs text-muted-foreground">
            Soyad *
          </Label>
          <Input
            id="local-last-name"
            value={lastName}
            onChange={(e) => handleNameChange({ lastName: e.target.value })}
            placeholder="Yılmaz"
            autoComplete="off"
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="local-username" className="text-xs text-muted-foreground">
            Kullanıcı adı *
          </Label>
          <Input
            id="local-username"
            value={username}
            onChange={(e) => {
              usernameTouched.current = true
              setUsername(e.target.value)
            }}
            placeholder="mehmet.yilmaz"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="local-username-hint"
            required
          />
          <p
            id="local-username-hint"
            aria-live="polite"
            className={cn(
              "text-xs flex items-center gap-1",
              availability.state === "available" && "text-success-strong",
              availability.state === "taken" && "text-destructive-strong",
              (availability.state === "idle" || availability.state === "checking") &&
                "text-muted-foreground"
            )}
          >
            {availability.state === "checking" && (
              <>
                <Loader2 className="size-3 animate-spin" /> Kontrol ediliyor…
              </>
            )}
            {availability.state === "available" && (
              <>
                <Check className="size-3" /> Bu kullanıcı adı müsait
              </>
            )}
            {availability.state === "taken" && (
              <>
                <X className="size-3" /> {availability.message}
              </>
            )}
            {availability.state === "idle" && "Kullanıcı adı iş yerinizde benzersiz olmalıdır."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="local-role" className="text-xs text-muted-foreground">
            Rol *
          </Label>
          <Select
            value={role}
            onValueChange={(v) => v && setRole(v as UserRole)}
          >
            <SelectTrigger id="local-role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {assignableRoles.map((r) => (
                <SelectItem key={r} value={r} description={ROLE_DESCRIPTIONS[r]}>
                  {ROLE_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Yönetici ve Servis Müdürü için e-posta zorunludur — onları davet edin.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Button variant="foreground" type="submit" size="lg" disabled={!canSubmit} className="touch-manipulation">
          {isPending ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
          Kullanıcıyı Oluştur
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={onCancel}
          className="touch-manipulation"
        >
          İptal
        </Button>
      </div>
    </form>
  )
}
