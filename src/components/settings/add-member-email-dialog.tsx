"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useForm } from "react-hook-form"
import { Loader2, Mail } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, gateCtaFor, isNextRedirectError } from "@/lib/action-client-error"
import { typedResolver } from "@/lib/validations/resolver"
import {
  addMemberEmailSchema,
  MEMBER_EMAIL_VERIFICATION_TTL_DAYS,
  type AddMemberEmailFormValues,
} from "@/lib/validations/member-email"
import { addMemberEmailAction, changeMemberEmailAction } from "@/app/(app)/settings/team/actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"

export type AddMemberEmailTarget = {
  id: string
  name: string
  username: string | null
  email: string | null
  /** Bekleyen bir doğrulama var mı? ("Farklı adres gir" — yeni istek onu değiştirir.) */
  hasPending?: boolean
}

/**
 * Kullanıcı adıyla açılmış üyeye e-posta ekleme penceresi (#1442). Adres
 * doğrudan hesaba yazılmaz; doğrulama bağlantısı gönderilir (#1447).
 * `mode="change"`: e-postası olan üyenin adresini değiştirir (#1448); üye
 * onaylayana kadar mevcut adres (`currentEmail`) geçerli kalır.
 *
 * Açıklık (`open`) ile hedef üye (`member`) ayrı tutulur: kapanırken üye bilgisi
 * yerinde kalır, kapanış animasyonu boş içerikle oynamaz. Çağrı yeri her açılışta
 * değişen bir `key` verir; aynı üye yeniden açılsa da form ve hata temiz başlar.
 */
export function AddMemberEmailDialog({
  open,
  member,
  onClose,
  onAdded,
  mode = "add",
  currentEmail,
}: {
  open: boolean
  member: AddMemberEmailTarget | null
  onClose: () => void
  onAdded: () => void
  mode?: "add" | "change"
  currentEmail?: string
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [errorCode, setErrorCode] = useState<string | undefined>()
  const [lockReason, setLockReason] = useState<string | null | undefined>()

  const form = useForm<AddMemberEmailFormValues, unknown, AddMemberEmailFormValues>({
    resolver: typedResolver(addMemberEmailSchema),
    defaultValues: { email: "" },
  })

  function onSubmit(values: AddMemberEmailFormValues) {
    if (!member) return
    setError("")
    setErrorCode(undefined)
    setLockReason(undefined)
    startTransition(async () => {
      try {
        const res =
          mode === "change"
            ? await changeMemberEmailAction(member.id, values.email)
            : await addMemberEmailAction(member.id, values.email)
        if (!res.ok) {
          setError(res.error || GENERIC_ACTION_ERROR)
          setErrorCode(res.code)
          setLockReason("lockReason" in res ? res.lockReason : undefined)
          return
        }
        if (res.emailDelivered === false) {
          toast.warning("Doğrulama kaydedildi ancak e-posta gönderilemedi. Listeden yeniden gönderin.")
        } else {
          toast.success("Doğrulama e-postası gönderildi")
        }
        form.reset({ email: "" })
        onAdded()
      } catch (err) {
        if (isNextRedirectError(err)) return
        setError(GENERIC_ACTION_ERROR)
      }
    })
  }

  const cta = gateCtaFor(errorCode, lockReason)

  return (
    <Dialog
      open={open && member !== null}
      onOpenChange={(next) => {
        // Kayıt sürerken pencere kapanmasın: sonuç (hata/başarı) kaybolurdu.
        if (!next && !isPending) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mode === "change" ? "E-postayı değiştir" : "E-posta ekle"}</DialogTitle>
          {mode === "change" ? (
            <DialogDescription>
              {member?.name} için yeni adrese doğrulama bağlantısı gönderilir; bağlantı{" "}
              {MEMBER_EMAIL_VERIFICATION_TTL_DAYS} gün geçerlidir. Üye onaylayana kadar mevcut adres
              {currentEmail ? <> (<span className="break-all">{currentEmail}</span>)</> : null} geçerli
              kalır.
              {member?.hasPending ? " Bekleyen önceki değişiklik isteği bununla değiştirilir." : null}
            </DialogDescription>
          ) : (
            <DialogDescription>
              {member?.name} için girdiğiniz adrese doğrulama bağlantısı gönderilir; üye tıklayınca
              adres hesabına bağlanır. Bağlantı {MEMBER_EMAIL_VERIFICATION_TTL_DAYS} gün geçerlidir,
              kullanıcı adıyla girişi değişmez.
            </DialogDescription>
          )}
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
                {cta ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild variant="destructive-outline">
                      <Link href={cta.href}>{cta.label}</Link>
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{mode === "change" ? "Yeni e-posta" : "E-posta"}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      autoFocus
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      placeholder="ornek@atolye.com"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onClose}
                disabled={isPending}
                className="touch-manipulation"
              >
                İptal
              </Button>
              <Button
                variant="foreground"
                type="submit"
                size="lg"
                disabled={isPending}
                className="touch-manipulation"
              >
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                Doğrulama gönder
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
