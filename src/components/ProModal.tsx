import React, { useState } from "react";

interface ProModalProps {
  open: boolean;
  onClose: () => void;
}

const WAITLIST_ENDPOINT = import.meta.env.VITE_WAITLIST_ENDPOINT as string | undefined;

export const ProModal: React.FC<ProModalProps> = ({ open, onClose }) => {
  const [email, setEmail] = useState("");
  const [readerNote, setReaderNote] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "saved" | "error">("idle");

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    if (WAITLIST_ENDPOINT) {
      setStatus("submitting");
      try {
        const res = await fetch(WAITLIST_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ email: trimmed, reader: readerNote.trim(), product: "WellBench Pro" }),
        });
        if (!res.ok) throw new Error("Request failed");
        setStatus("saved");
        return;
      } catch {
        setStatus("error");
        return;
      }
    }

    // Without a configured external form endpoint, keep local-only promise and open mailto draft
    const subject = encodeURIComponent("WellBench Pro Early Access");
    const body = encodeURIComponent(
      `Work email: ${trimmed}\nPlate reader / assay volume: ${readerNote.trim() || "(not specified)"}\n\nInterested in multi-plate batch processing and saved lab SOP templates.`,
    );
    window.location.href = `mailto:jasonxu.coding@gmail.com?subject=${subject}&body=${body}`;
    setStatus("saved");
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-box">
        <div className="modal-head">
          <h2 id="pro-modal-title">WellBench Free vs. Pro (Lab Batch Mode)</h2>
          <button type="button" className="btn btn-dark btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
            Single-plate analysis stays free and local-only forever. Pro adds multi-plate batch runs and
            reusable SOP templates for small biotech teams and CROs.
          </div>

          <div className="tier-grid">
            <div className="tier-card">
              <h3>Bench Free</h3>
              <div className="tier-price">$0</div>
              <ul>
                <li>Unlimited single 96-well plates</li>
                <li>4PL, 5PL, Linear + 1/Y^2 weighting</li>
                <li>ICH Q2(R1) LOD / LOQ + %CV flags</li>
                <li>100% offline browser execution</li>
                <li>CSV, vector SVG, and PDF report export</li>
              </ul>
            </div>

            <div className="tier-card featured">
              <h3>Lab Pro (Early Access)</h3>
              <div className="tier-price">$49/mo</div>
              <ul>
                <li>Batch-process 20+ plates in one drop</li>
                <li>Saved reusable plate layouts &amp; SOPs</li>
                <li>Cross-plate QC control Levey-Jennings chart</li>
                <li>Custom reader parsers (SoftMax/Gen5/Tecan)</li>
                <li>Signed audit pack + team license</li>
              </ul>
            </div>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="waitlist-form">
              <input
                type="email"
                required
                placeholder="Work or lab email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                type="text"
                placeholder="Reader & plates/wk (e.g. BioTek, 15/wk)"
                value={readerNote}
                onChange={(e) => setReaderNote(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={status === "submitting"}>
                {status === "submitting" ? "Sending..." : "Request Pro Access"}
              </button>
            </div>
            {status === "saved" && (
              <div className="notice-bar ok">
                Request prepared. Direct contact: jasonxu.coding@gmail.com (founding lab pricing locked at $49/mo).
              </div>
            )}
            {status === "error" && (
              <div className="notice-bar error">
                Could not reach waitlist endpoint. Email jasonxu.coding@gmail.com directly for early access.
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
