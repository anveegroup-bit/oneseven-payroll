"use client";

import { useState, useTransition } from "react";
import { whatsappLink } from "@/lib/mobile";
import { IconWhatsApp } from "./icons";

/** Emails a new app invitation and opens WhatsApp with the same link, ready to send from HR's own phone. */
export function InviteButton({ id, org, action, label = "Invite on WhatsApp" }: { id: string; org: string; action: (id: string) => Promise<{ error?: string; link?: string; phone?: string | null; name?: string }>; label?: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button type="button" className="btn-primary gap-2" disabled={pending} onClick={() => {
        const w = window.open("about:blank", "_blank"); // open now, so the popup isn't blocked after the await
        start(async () => {
          const r = await action(id);
          if (r.error || !r.link) { w?.close(); setMsg({ ok: false, text: r.error ?? "Couldn't create the invitation." }); return; }
          const text = `Hi ${r.name?.split(" ")[0] ?? ""}, ${org} uses oneSEVEN Payroll. Join to see your payslips and Form 16, request salary advances and upload tax proofs: ${r.link}`;
          if (w) w.location.href = whatsappLink(r.phone ?? null, text);
          setMsg({ ok: true, text: "Invitation emailed and opened in WhatsApp." });
        });
      }}><IconWhatsApp className="h-5 w-5" />{label}</button>
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
    </div>
  );
}
