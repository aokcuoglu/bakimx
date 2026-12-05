"use client"

import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { Loader2, MailPlus } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, isNextRedirectError } from "@/lib/action-client-error"
import { typedResolver } from "@/lib/validations/resolver"
import { addMemberEmailSchema, type AddMemberEmailFormValues } from "@/lib/validations/member-email"
import { addWorkshopUserEmail } from "@/app/admin/actions"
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
 * Yönetim konsolundan e-postasız kullanıcıya e-posta ekleme penceresi (#1450).
 *
 * Kiracı tarafındaki `AddMemberEmailDialog` (#1442) ile aynı iskelet; konsolda
 * kiracı kapısı (salt-okunur/plan) olmadığı için kapı CTA'sı yoktur. Çağrı yeri
 * her açılışta değişen bir `key` verir; form ve hata temiz başlar. Kapanırken
 * `key` değişmez, kapanış animasyonu bozulmaz.
 */
export function AddWorkshopUserEmailDialog({
  open,
  workshopId,
  user,
  onClose,
}: {
  open: boolean
  workshopId: string
  user: { id: string; label: string }
  onClose: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")

  const form = useForm<AddMemberEmailFormValues, unknown, AddMemberEmailFormValues>({
    resolver: typedResolver(addMemberEmailSchema),
    defaultValues: { email: "" },
  })

  function onSubmit(values: AddMemberEmailFormValues) {
    setError("")
    startTransition(async () => {
      try {
        const res = await addWorkshopUserEmail(workshopId, user.id, values.email)
        if (!res.ok) {
          setError(res.error || GENERIC_ACTION_ERROR)
          return
        }
        toast.success("E-posta eklendi")
        onClose()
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
            {user.label} için e-posta adresi ekleyin. Adres doğrulanmadan doğrudan kaydedilir; kullanıcı adıyla
            giriş aynen devam eder. İş yeri sahiplerine bilgi e-postası gider.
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
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <MailPlus className="size-4" />}
                E-posta ekle
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
