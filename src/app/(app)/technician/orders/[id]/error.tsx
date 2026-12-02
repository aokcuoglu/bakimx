"use client"

import { BranchClosedBoundary, isBranchClosedError } from "@/components/branches/branch-closed-boundary"
import { UserInactiveBoundary, isUserInactiveError } from "@/components/layout/user-inactive-boundary"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

export default function TechnicianOrderError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  if (isBranchClosedError(error)) return <BranchClosedBoundary />
  if (isUserInactiveError(error)) return <UserInactiveBoundary />
  return (
    <div className="mx-auto max-w-lg space-y-4 py-10">
      <Alert variant="destructive">
        <AlertTitle>Araç kabulü açılamadı</AlertTitle>
        <AlertDescription>Bağlantınızı kontrol edip yeniden deneyin. Girdiğiniz bilgiler silinmedi.</AlertDescription>
      </Alert>
      <Button variant="foreground" size="lg" onClick={reset}>Tekrar dene</Button>
    </div>
  )
}
