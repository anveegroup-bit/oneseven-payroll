"use client";

import { useState } from "react";

export function PrintButton({ label = "Print / save as PDF" }: { label?: string }) {
  return <button type="button" className="btn-secondary w-full" onClick={() => window.print()}>{label}</button>;
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <label className="label" htmlFor="paylink">Payment link for the customer</label>
      <div className="flex gap-2">
        <input id="paylink" className="input min-h-10 py-2 text-sm" readOnly value={url} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn-secondary min-h-10 px-3 text-sm"
          onClick={async () => { await navigator.clipboard?.writeText(url).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
