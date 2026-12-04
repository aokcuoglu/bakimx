"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useForm } from "react-hook-form"
import { Loader2, Mail } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, gateCtaFor, isNextRedirectError } from "@/lib/action-client-error"
import { typedResolver } from "@/lib/validations/resolver"
import { addMemberEmailSchema, type AddMemberEmailFormValues } from "@/lib/validations/member-email"
import { addMemberEmailAction } from "@/app/(app)/settings/team/actions"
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

export type AddMemberEmailTarget = { id: string; name: string; username: string | null }

/**
 * Kullanıcı adıyla açılmış üyeye e-posta ekleme penceresi (#1442).
 *
 * Çağrı yeri pencereyi `key={member?.id}` ile verir; her üye temiz bir formla açılır.
 */
export function AddMemberEmailDialog({
  member,
  onClose,
  onAdded,
}: {
  member: AddMemberEmailTarget | null
  onClose: () => void
  onAdded: () => void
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
        const res = await addMemberEmailAction(member.id, values.email)
        if (!res.ok) {
          setError(res.error || GENERIC_ACTION_ERROR)
          setErrorCode(res.code)
          setLockReason("lockReason" in res ? res.lockReason : undefined)
          return
        }
        toast.success("E-posta eklendi")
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
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>E-posta ekle</DialogTitle>
          <DialogDescription>
            {member?.name} için e-posta adresi ekleyin. Kullanıcı adıyla giriş çalışmaya devam eder;
            şifresini bundan sonra “Şifremi unuttum” ile kendisi sıfırlar.
          </DialogDescription>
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
                  <FormLabel>E-posta</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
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
                E-posta ekle
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
