import { Building2 } from "lucide-react"
import { Alert } from "@/components/ui/alert"

/** Şubede paket ve ek özellikler yönetilmez; ana şubeye yönlendirir (#1050). */
export function BranchManagedNotice({ accountName }: { accountName: string }) {
  return (
    <Alert variant="info" role="status" className="flex items-start gap-2.5">
      <Building2 className="mt-0.5 size-4 shrink-0 text-primary-strong" aria-hidden="true" />
      <p className="text-sm text-foreground">
        Paket ve ek özellikler ana şubeden ({accountName}) yönetilir.
      </p>
    </Alert>
  )
}
