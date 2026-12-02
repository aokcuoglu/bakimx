"use client"

import { useState } from "react"
import { Send, Loader2, CheckCircle2, AlertCircle, MessageSquare } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { formatTRY } from "@/lib/format"
import { Alert } from "@/components/ui/alert"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

type ReminderResult = {
  sms?: { success: boolean; error?: string }
  email?: { success: boolean; error?: string }
}

export function SendReminderButton({
  customerId,
  serviceOrderId,
  customerName,
  vehiclePlate,
  remainingAmount,
}: {
  customerId: string
  serviceOrderId?: string
  customerName: string
  vehiclePlate?: string | null
  remainingAmount: number
}) {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ReminderResult | null>(null)
  const [error, setError] = useState("")
  const [showConfirm, setShowConfirm] = useState(false)

  async function handleSend() {
    setLoading(true)
    setError("")
    setResult(null)
    try {
      const res = await branchFetch("/api/cashbox/collections/send-reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, serviceOrderId }),
      })
      const data = await res.json()
      if (data.error) {
        setError(data.error)
      } else {
        setResult(data.result || {})
        setShowConfirm(false)
      }
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Hatırlatma gönderilemedi"))
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setShowConfirm(true)}>
        <Send className="size-3.5 mr-1" />
        Hatırlatma Gönder
      </Button>

      {result && (
        <Alert variant="success" role="status" className="space-y-1">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-success-strong" />
            {/* `text-success-foreground` DEĞİL: o token dolu yeşil zemin için
                (koyu metin); buradaki zemin `bg-success/10` yani neredeyse beyaz. */}
            <p className="text-sm font-medium text-foreground">Hatırlatma gönderildi</p>
          </div>
          <p className="text-xs text-success-strong">
            {customerName}{vehiclePlate ? ` — ${vehiclePlate}` : ""} için tahsilat hatırlatması gönderildi.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => { setResult(null) }}
            className="text-muted-foreground"
          >
            Kapat
          </Button>
        </Alert>
      )}

      <Dialog open={showConfirm} onOpenChange={setShowConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <MessageSquare className="size-4 text-primary" />
                Tahsilat Hatırlatması Gönder
              </span>
            </DialogTitle>
            <DialogDescription>
              {customerName} müşterisine{vehiclePlate ? ` (${vehiclePlate})` : ""} {formatTRY(remainingAmount)} tutarındaki alacak için hatırlatma gönderilecek.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">Müşterinin SMS iznine göre SMS gönderilir.</p>
          <div className="flex items-center gap-2 justify-end">
            <Button variant="outline" size="sm" onClick={() => setShowConfirm(false)}>Vazgeç</Button>
            <Button variant="foreground" size="sm" onClick={handleSend} disabled={loading}>
              {loading ? <Loader2 className="size-3.5 mr-1 animate-spin" /> : <Send className="size-3.5 mr-1" />}
              Gönder
            </Button>
          </div>
          {error && (
            <div className="flex items-center gap-1.5 text-xs text-destructive-strong">
              <AlertCircle className="size-3.5" />
              {error}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
