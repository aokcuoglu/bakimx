import { Building2 } from "lucide-react"
import { SwitchToAccountButton } from "@/components/billing/switch-to-account-button"
import { Alert } from "@/components/ui/alert"

/**
 * Şubede paket ve ek özellikler yönetilmez; ana şubeye yönlendirir (#1050).
 * `accountSwitch` doluysa (sunucuda üyelik doğrulanmış) ana şubeye geçiş düğmesi çıkar (#1132).
 */
export function BranchManagedNotice({
  accountName,
  accountSwitch,
}: {
  accountName: string
  accountSwitch?: { workshopId: string } | null
}) {
  return (
    <Alert
      variant="info"
      role="status"
      className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Building2 className="mt-0.5 size-4 shrink-0 text-primary-strong" aria-hidden="true" />
        <p className="text-sm text-foreground">
          Paket ve ek özellikler ana şubeden ({accountName}) yönetilir.
        </p>
      </div>
      {accountSwitch && <SwitchToAccountButton workshopId={accountSwitch.workshopId} />}
    </Alert>
  )
}
