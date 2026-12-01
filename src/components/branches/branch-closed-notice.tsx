"use client"

import { Suspense, useEffect } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import {
  BRANCH_CLOSED_NOTICE_PARAM,
  BRANCH_CLOSED_NOTICE_VALUE,
  BRANCH_CLOSED_SWITCHED_NOTICE,
} from "@/lib/branches/branch-open"

function BranchClosedNoticeInner() {
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const active = searchParams.get(BRANCH_CLOSED_NOTICE_PARAM) === BRANCH_CLOSED_NOTICE_VALUE

  useEffect(() => {
    if (!active) return
    toast.warning(BRANCH_CLOSED_SWITCHED_NOTICE, { id: "branch-closed" })
    const rest = new URLSearchParams(searchParams.toString())
    rest.delete(BRANCH_CLOSED_NOTICE_PARAM)
    const query = rest.toString()
    router.replace(query ? `${pathname}?${query}` : pathname)
  }, [active, pathname, router, searchParams])

  return null
}

/** Kapalı şubeden geçişin ardından tek seferlik bilgi toast'ı; bayrağı URL'den siler (#1210). */
export function BranchClosedNotice() {
  return (
    <Suspense fallback={null}>
      <BranchClosedNoticeInner />
    </Suspense>
  )
}
