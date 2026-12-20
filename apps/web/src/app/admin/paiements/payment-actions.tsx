"use client"

import { useState } from "react"
import { CheckIcon, FileTextIcon, XIcon } from "lucide-react"

import { Field } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { confirmPaymentAction, rejectPaymentAction, retryInvoiceAction } from "../actions"
import { useRunAction } from "../use-run-action"

export function PendingPaymentActions({ paymentId, summary }: { paymentId: string; summary: string }) {
  const { pending, run } = useRunAction()
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState("")

  return (
    <div className="flex justify-end gap-1.5">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => {
          if (
            window.confirm(
              `Valider ce paiement ?\n${summary}\n\nVérifiez d'abord sa réception sur le compte Orange Money. L'abonnement sera activé et la facture émise.`
            )
          ) {
            run(() => confirmPaymentAction(paymentId))
          }
        }}
      >
        <CheckIcon data-icon="inline-start" />
        Valider
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejectOpen(true)}>
        <XIcon data-icon="inline-start" />
        Refuser
      </Button>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Refuser le paiement</DialogTitle>
            <DialogDescription>{summary}</DialogDescription>
          </DialogHeader>
          <Field id="reject-reason" label="Motif (visible par le client)">
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder="Ex. Aucun transfert reçu avec cette référence."
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" className="h-9" onClick={() => setRejectOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              className="h-9"
              disabled={pending || reason.trim().length < 3}
              onClick={() => run(() => rejectPaymentAction(paymentId, reason), () => setRejectOpen(false))}
            >
              Refuser le paiement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function RetryInvoiceButton({ paymentId }: { paymentId: string }) {
  const { pending, run } = useRunAction()
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryInvoiceAction(paymentId))}>
      <FileTextIcon data-icon="inline-start" />
      Générer la facture
    </Button>
  )
}
