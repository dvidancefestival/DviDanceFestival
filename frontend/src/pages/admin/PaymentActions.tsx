import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Image, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost } from "@/lib/api";
import { errMsg, inr } from "@/lib/format";
import type { PaymentRow } from "@/lib/types";

type Mode = null | "approve" | "reject" | "refund";

export function PaymentActions({ p, onDone }: { p: PaymentRow; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(null);
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [refDate, setRefDate] = useState(new Date().toISOString().slice(0, 10));
  const [refNo, setRefNo] = useState("");
  const [confirmBank, setConfirmBank] = useState(false);

  const act = useMutation({
    mutationFn: async () => {
      if (mode === "approve") return apiPost<{ already_approved: boolean; tickets: number }>(`/admin/payments/${p.id}/approve`, { remarks: text || null });
      if (mode === "reject") return apiPost(`/admin/payments/${p.id}/reject`, { reason: text });
      return apiPost(`/admin/payments/${p.id}/refunds`, { amount: Number(amount), refund_date: refDate, reference: refNo || null, remarks: text || null });
    },
    onSuccess: (r) => {
      if (mode === "approve") {
        const res = r as { already_approved: boolean; tickets: number };
        toast.success(res.already_approved ? "Already approved — no new tickets created" : `Payment approved — ${res.tickets} ticket(s) generated`);
      } else toast.success(mode === "reject" ? "Payment rejected" : "Refund recorded (manual — not processed automatically)");
      setMode(null); setText(""); setConfirmBank(false); onDone();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const viewShot = async () => {
    try { const { url } = await apiGet<{ url: string }>(`/admin/payments/${p.id}/screenshot`); window.open(url, "_blank", "noopener"); }
    catch (e) { toast.error(errMsg(e)); }
  };

  const canDecide = p.status === "SUBMITTED" || (p.status === "PENDING" && p.method === "CASH");
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {p.has_screenshot && <Button size="xs" variant="outline" onClick={viewShot} data-testid={`view-screenshot-${p.id}`}><Image />Screenshot</Button>}
      {canDecide && <Button size="xs" className="bg-emerald-600 text-white hover:bg-emerald-500" onClick={() => setMode("approve")} data-testid={`approve-payment-${p.id}`}><Check />Approve</Button>}
      {p.status === "SUBMITTED" && <Button size="xs" variant="destructive" onClick={() => setMode("reject")} data-testid={`reject-payment-${p.id}`}><X />Reject</Button>}
      {(p.status === "VERIFIED" || p.status === "PARTIALLY_REFUNDED") && <Button size="xs" variant="outline" onClick={() => setMode("refund")} data-testid={`refund-payment-${p.id}`}><Undo2 />Record refund</Button>}

      <Dialog open={!!mode} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="bg-[#1d0221]" data-testid="payment-action-dialog">
          <DialogHeader><DialogTitle>{mode === "approve" ? "Approve payment" : mode === "reject" ? "Reject payment" : "Record manual refund"}</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-plum/60 p-3">{p.reference} · {p.method} · UTR <span className="font-mono">{p.utr ?? "—"}</span> · <span className="font-mono text-saffron">{inr(p.amount)}</span></p>
            {mode === "approve" && (
              <label className="flex items-start gap-2 text-cream/80">
                <input type="checkbox" className="mt-1 accent-[#ffad00]" checked={confirmBank} onChange={(e) => setConfirmBank(e.target.checked)} data-testid="confirm-bank-checkbox" />
                {p.method === "CASH" ? "I confirm the cash amount was collected." : "I have checked the bank statement / UPI app and this exact amount with this UTR was received. A screenshot alone is not proof."}
              </label>
            )}
            {mode === "refund" && (
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Amount (max {inr(p.amount - p.refunded_amount)})</Label><Input type="number" min={1} className="mt-1" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="refund-amount-input" /></div>
                <div><Label>Refund date</Label><Input type="date" className="mt-1" value={refDate} onChange={(e) => setRefDate(e.target.value)} data-testid="refund-date-input" /></div>
                <div className="col-span-2"><Label>Refund reference</Label><Input className="mt-1" value={refNo} onChange={(e) => setRefNo(e.target.value)} data-testid="refund-reference-input" /></div>
              </div>
            )}
            <Textarea placeholder={mode === "reject" ? "Rejection reason (shown to the customer)" : "Remarks (optional)"} value={text} onChange={(e) => setText(e.target.value)} data-testid="payment-action-text" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMode(null)} data-testid="payment-action-cancel">Cancel</Button>
            <Button onClick={() => act.mutate()} data-testid="payment-action-confirm"
              disabled={act.isPending || (mode === "approve" && !confirmBank) || (mode === "reject" && text.trim().length < 3) || (mode === "refund" && !(Number(amount) > 0))}>
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
