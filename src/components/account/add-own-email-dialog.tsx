"use client"

import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { Loader2, Mail } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, isNextRedirectError } from "@/lib/action-client-error"
import { typedResolver } from "@/lib/validations/resolver"
import {
  addOwnEmailSchema,
  MEMBER_EMAIL_VERIFICATION_TTL_DAYS,
  type AddOwnEmailFormValues,
} from "@/lib/validations/member-email"
import { addOwnEmailAction } from "@/app/(app)/account/actions"
import { WRONG_CURRENT_PASSWORD } from "@/lib/member-email-rules"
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

/**
 * Kullanıcının kendi e-postasını profilden eklemesi (#1449). Adres doğrudan
 * hesaba yazılmaz; doğrulama bağlantısı gönderilir (#1447). Mevcut şifre yeniden
 * sorulur.
 *
 * Çağrı yeri her açılışta değişen bir `key` verir; form ve hata temiz başlar.
 */
export function AddOwnEmailDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean
  onClose: () => void
  onAdded: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")

  const form = useForm<AddOwnEmailFormValues, unknown, AddOwnEmailFormValues>({
    resolver: typedResolver(addOwnEmailSchema),
    defaultValues: { email: "", currentPassword: "" },
  })

  function onSubmit(values: AddOwnEmailFormValues) {
    setError("")
    startTransition(async () => {
      try {
        const res = await addOwnEmailAction(values.email, values.currentPassword)
        if (!res.ok) {
          // Şifre her hatada temizlenir ve yeniden yazılmak üzere odaklanır; adres yerinde kalır.
          form.setValue("currentPassword", "")
          if (res.error === WRONG_CURRENT_PASSWORD) {
            // Alana bağlı hata: FormMessage aria-describedby ile duyurulur.
            form.setError("currentPassword", { message: res.error })
          } else {
            setError(res.error || GENERIC_ACTION_ERROR)
          }
          form.setFocus("currentPassword")
          return
        }
        if (res.emailDelivered === false) {
          toast.warning("Doğrulama kaydedildi ancak e-posta gönderilemedi. Yeniden gönderin.")
        } else {
          toast.success("Doğrulama e-postası gönderildi")
        }
        form.reset({ email: "", currentPassword: "" })
        onAdded()
      } catch (err) {
        if (isNextRedirectError(err)) return
        setError(GENERIC_ACTION_ERROR)
      }
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Kayıt sürerken pencere kapanmasın: sonuç (hata/başarı) kaybolurdu.
        if (!next && !isPending) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>E-posta ekle</DialogTitle>
          <DialogDescription>
            Girdiğiniz adrese doğrulama bağlantısı gönderilir; tıkladığınızda adres hesabınıza
            bağlanır. Bağlantı {MEMBER_EMAIL_VERIFICATION_TTL_DAYS} gün geçerlidir. Güvenlik için
            mevcut şifrenizi girmeniz gerekir.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>E-posta</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      autoFocus
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      placeholder="ornek@eposta.com"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="currentPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mevcut Şifre</FormLabel>
                  <FormControl>
                    <Input {...field} type="password" autoComplete="current-password" />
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
