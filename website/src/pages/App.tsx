import { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";

const API = "http://localhost:4000/api";

type Intent = {
  id: string;
  amountInInr: number;
  ethAmount: string;
  status: string;
  payUrl?: string;
};

export default function App() {
  const [merchantId, setMerchantId] = useState<string>(() => localStorage.getItem("merchantId") || "");
  const [merchantName, setMerchantName] = useState<string>("");
  const [amountInr, setAmountInr] = useState<number>(250);

  const [intent, setIntent] = useState<Intent | null>(null);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    if (merchantId) localStorage.setItem("merchantId", merchantId);
  }, [merchantId]);

  const payUrl = useMemo(() => {
    if (intent?.payUrl) return intent.payUrl;
    if (intent?.id) return `${window.location.origin}/pay/${intent.id}`;
    return "";
  }, [intent]);

  const resetMerchant = () => {
    localStorage.removeItem("merchantId");
    setMerchantId("");
    setMerchantName("");
    setIntent(null);
    setIntents([]);
    setError("");
  };

  const createMerchant = async () => {
    setError("");
    try {
      const res = await fetch(`${API}/merchants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: merchantName.trim() }),
      });

      const text = await res.text();
      if (!res.ok) {
        setError(`Create merchant failed (${res.status}): ${text}`);
        return;
      }

      const data = JSON.parse(text) as { id: string };
      setMerchantId(data.id);
    } catch (e: any) {
      setError(e?.message ?? "Create merchant error");
    }
  };

  const createIntent = async () => {
    setError("");
    if (!merchantId) {
      setError("Merchant not created. Click Reset and create merchant again.");
      return;
    }

    try {
      const res = await fetch(`${API}/intents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ merchantId, amountInInr: amountInr }), // ✅ correct field name
      });

      const text = await res.text();
      if (!res.ok) {
        setError(`Create intent failed (${res.status}): ${text}`);
        return;
      }

      const data = JSON.parse(text) as Intent;
      setIntent(data);

      // refresh list
      await loadIntents(merchantId);
    } catch (e: any) {
      setError(e?.message ?? "Create intent error");
    }
  };

  const loadIntents = async (mid: string) => {
    if (!mid) return;
    try {
      const res = await fetch(`${API}/merchants/${mid}/intents?limit=20`);
      if (!res.ok) return;
      const data = (await res.json()) as Intent[];
      setIntents(data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!merchantId) return;
    loadIntents(merchantId);
    const t = setInterval(() => loadIntents(merchantId), 2000);
    return () => clearInterval(t);
  }, [merchantId]);

  return (
    <div style={{ padding: 24, fontFamily: "system-ui" }}>
      <h2>Merchant Dashboard (Week 2)</h2>

      {!merchantId ? (
        <div style={{ marginTop: 16, display: "flex", gap: 8, alignItems: "center" }}>
          <input
            placeholder="Merchant name"
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
          />
          <button onClick={createMerchant} disabled={merchantName.trim().length < 2}>
            Create Merchant
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <p style={{ margin: 0 }}>
            <b>Merchant ID:</b> {merchantId}
          </p>
          <button onClick={resetMerchant}>Reset</button>
        </div>
      )}

      <hr style={{ margin: "24px 0" }} />

      <div>
        <h3>Create Payment</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            type="number"
            value={amountInr}
            onChange={(e) => setAmountInr(Number(e.target.value))}
            style={{ width: 160 }}
            min={1}
          />
          <button disabled={!merchantId || amountInr <= 0} onClick={createIntent}>
            Generate QR
          </button>
        </div>
      </div>

      {error && <p style={{ color: "red", marginTop: 12, whiteSpace: "pre-wrap" }}>{error}</p>}

      {intent && (
        <div style={{ marginTop: 20 }}>
          <p>
            <b>Amount:</b> ₹{intent.amountInInr}
          </p>
          <p>
            <b>ETH (quote):</b> {intent.ethAmount}
          </p>

          <p>
            <b>Pay URL:</b>{" "}
            {payUrl ? (
              <a href={payUrl} target="_blank" rel="noreferrer">
                {payUrl}
              </a>
            ) : (
              <span style={{ color: "red" }}>(empty — intent creation failed)</span>
            )}
          </p>

          {payUrl && (
            <div style={{ marginTop: 12 }}>
              <QRCodeCanvas value={payUrl} size={220} />
            </div>
          )}

          <p style={{ marginTop: 12 }}>
            <b>Status:</b> {intent.status}
          </p>
        </div>
      )}

      <hr style={{ margin: "24px 0" }} />

      <h3>Recent Transactions</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ddd", padding: 8 }}>Intent</th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ddd", padding: 8 }}>₹</th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ddd", padding: 8 }}>ETH</th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ddd", padding: 8 }}>Status</th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ddd", padding: 8 }}>Link</th>
          </tr>
        </thead>
        <tbody>
          {intents.map((it) => {
            const url = it.payUrl ?? `${window.location.origin}/pay/${it.id}`;
            return (
              <tr key={it.id}>
                <td style={{ padding: 8 }}>{it.id.slice(0, 8)}…</td>
                <td style={{ padding: 8 }}>₹{it.amountInInr}</td>
                <td style={{ padding: 8 }}>{it.ethAmount}</td>
                <td style={{ padding: 8 }}>{it.status}</td>
                <td style={{ padding: 8 }}>
                  <a href={url} target="_blank" rel="noreferrer">
                    Open
                  </a>
                </td>
              </tr>
            );
          })}
          {intents.length === 0 && (
            <tr>
              <td colSpan={5} style={{ padding: 8, color: "#666" }}>
                No transactions yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
