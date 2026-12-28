"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import type { Analysis } from "@/lib/analysis";
export function Downloads({ a, source }: { a: Analysis; source: string }) {
  const [busy, setBusy] = useState(false),
    [error, showError] = useState(false);
  async function save(kind: "csv" | "pdf") {
    setBusy(true);
    showError(false);
    try {
      const api = await import("@/lib/exports");
      if (kind === "csv") api.downloadCsv(a, source);
      else await api.downloadPdf(a, source);
    } catch {
      showError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn" disabled={busy} onClick={() => void save("csv")}>
        <Download />
        CSV
      </button>
      <button className="btn" disabled={busy} onClick={() => void save("pdf")}>
        <Download />
        PDF report
      </button>
      {error && <span role="alert">Export failed. Please retry.</span>}
    </div>
  );
}
