"use client"

import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { useRouter } from "next/navigation"
import { RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { reopenBranch } from "@/app/admin/branch-actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel } from "@/components/ui/form"
import { reopenBranchSchema, type ReopenBranchInput } from "@/lib/validations/branch"
import { typedResolver } from "@/lib/validations/resolver"

type Props = {
  workshopId: string
  name: string
  slots: { used: number; limit: number; canCreate: boolean; pendingCancel: number }
  restorable: { memberships: number; users: number; homes: number; links: number }
  /** Hesabın ana şubesindeki aktif sahip sayısı; 0 ise uyarı gösterilir. */
  activeOwners: number
}

const OWNER_ACCESS_NOTE = "İş yeri sahibinin erişimi her durumda açılır. "
const NOTE =
  "İptal edilen davetler geri gelmez. Başka yere geçmiş ya da koşulu tutmayan kayıtlar atlanır; nedeni denetim kaydına yazılır."

export function ReopenBranchButton({ workshopId, name, slots, restorable, activeOwners }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()
  const noOwner = activeOwners === 0
  const note = noOwner ? NOTE : OWNER_ACCESS_NOTE + NOTE
  const hasRestorable = restorable.memberships + restorable.users + restorable.homes + restorable.links > 0
  const form = useForm<ReopenBranchInput, unknown, ReopenBranchInput>({
    resolver: typedResolver(reopenBranchSchema),
    defaultValues: { workshopId, restoreAccess: true },
  })

  function onSubmit(values: ReopenBranchInput) {
    setError("")
    startTransition(async () => {
      const res = await reopenBranch(values)
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.notified && res.notifiedTo === "owner") {
        toast.success("Şube yeniden açıldı, iş yeri sahibine e-posta gönderildi")
      } else {
        toast.warning("Şube yeniden açıldı", { description: res.notifyReason, duration: 10000 })
      }
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending && !next) return
        setOpen(next)
        if (!next) {
          setError("")
          form.reset()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <RotateCcw /> Şubeyi yeniden aç
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Şubeyi yeniden aç</DialogTitle>
              <DialogDescription>
                “{name}” yeniden açılır ve hesabın şube hakkından bir hak kullanır.
              </DialogDescription>
            </DialogHeader>
            <p className="rounded-md bg-muted p-3 text-sm">
              Şube hakkı: <strong>{slots.used} / {slots.limit}</strong>
              {slots.canCreate && (
                <>
                  {" "}· yeniden açınca <strong>{slots.used + 1} / {slots.limit}</strong>
                </>
              )}
            </p>
            {!slots.canCreate && (
              <Alert variant="destructive">
                <AlertDescription>
                  Şube hakkı yetersiz. Önce hesabın ek şube hakkını artırın.
                  {slots.pendingCancel > 0
                    ? ` Dönem sonunda iptal edilecek ${slots.pendingCancel} şube hakkı yeni şube açmaya yetmez.`
                    : ""}
                </AlertDescription>
              </Alert>
            )}
            {noOwner && (
              <Alert variant="warning">
                <AlertDescription>
                  Hesabın ana şubesinde aktif iş yeri sahibi yok. Şube açılacak ancak sahip erişimi geri verilemez; önce ana şubede bir sahibi etkinleştirin.
                </AlertDescription>
              </Alert>
            )}
            {hasRestorable ? (
              <>
                <FormField
                  control={form.control}
                  name="restoreAccess"
                  render={({ field }) => (
                    <FormItem className="flex min-h-11 flex-row items-start gap-2 space-y-0 md:min-h-0">
                      <FormControl>
                        <Checkbox checked={field.value} disabled={pending} onCheckedChange={(c) => field.onChange(c === true)} />
                      </FormControl>
                      <FormLabel className="font-normal">
                        Kapatmada pasiflenen üyelik ve kullanıcıları, taşınan kullanıcıların ana şubesini ve
                        ekip/personel bağlarını geri aç ({restorable.memberships} üyelik, {restorable.users}{" "}
                        kullanıcı, {restorable.homes} taşınan kullanıcı, {restorable.links} bağ)
                      </FormLabel>
                    </FormItem>
                  )}
                />
                <p className="text-xs text-muted-foreground">{note}</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Geri açılacak kayıt yok. {note}</p>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={pending}>
                  Vazgeç
                </Button>
              </DialogClose>
              <Button type="submit" variant="foreground" disabled={pending || !slots.canCreate}>
                {pending ? "Açılıyor…" : "Yeniden aç"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
