import { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";

const API = "http://localhost:4000/api";

export default function App() {
  const [merchantId, setMerchantId] = useState<string>(() => localStorage.getItem("merchantId") || "");
  const [merchantName, setMerchantName] = useState("");
  const [amountInr, setAmountInr] = useState(250);
  const [intent, setIntent] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (merchantId) localStorage.setItem("merchantId", merchantId);
  }, [merchantId]);

  const createMerchant = async () => {
    setError("");
    try {
      const res = await fetch(`${API}/merchants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: merchantName.trim() }),
      });

      if (!res.ok) throw new Error(`Create merchant failed (${res.status})`);
      const data = await res.json();
      setMerchantId(data.id);
    } catch (e: any) {
      setError(e.message ?? "Error creating merchant");
    }
  };

  const createIntent = async () => {
    setError("");
    try {
      const res = await fetch(`${API}/intents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ merchantId, amountInInr: Number(amountInr) }),
      });

      if (!res.ok) throw new Error(`Create intent failed (${res.status})`);
      const data = await res.json();
      setIntent(data);
    } catch (e: any) {
      setError(e.message ?? "Error creating intent");
    }
  };

  // ✅ Pay URL should use current origin (works on any machine/host)
  const payUrl = useMemo(() => {
    if (!intent?.id) return "";
    return `${window.location.origin}/pay/${intent.id}`;
  }, [intent]);

  // ✅ Poll intent status so merchant sees PAID without refresh
  useEffect(() => {
    if (!intent?.id) return;

    const poll = async () => {
      try {
        const res = await fetch(`${API}/intents/${intent.id}`);
        if (!res.ok) return;
        const data = await res.json();
        setIntent((prev: any) => ({ ...prev, ...data }));
      } catch {
        // ignore polling errors
      }
    };

    poll();
    const t = setInterval(poll, 2000);
    return () => clearInterval(t);
  }, [intent?.id]);

  const resetMerchant = () => {
    localStorage.removeItem("merchantId");
    setMerchantId("");
    setIntent(null);
    setMerchantName("");
    setError("");
  };

  return (
    <div style={{ padding: 24, fontFamily: "system-ui" }}>
      <h2>Merchant Dashboard (Week 1 MVP)</h2>

      {!merchantId ? (
        <div style={{ marginTop: 16 }}>
          <input
            placeholder="Merchant name"
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
          />
          <button onClick={createMerchant} style={{ marginLeft: 8 }}>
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
        <input
          type="number"
          value={amountInr}
          onChange={(e) => setAmountInInrSafe(e.target.value, setAmountInr)}
          style={{ width: 160 }}
        />
        <button disabled={!merchantId} onClick={createIntent} style={{ marginLeft: 8 }}>
          Generate QR
        </button>
      </div>

      {error && <p style={{ color: "red", marginTop: 12 }}>{error}</p>}

      {intent && (
        <div style={{ marginTop: 20 }}>
          <p>
            <b>Amount:</b> ₹{intent.amountInInr}
          </p>
          <p>
            <b>ETH (quote):</b> {intent.ethAmount}
          </p>
          <p>
            <b>Pay link:</b>{" "}
            <a href={payUrl} target="_blank" rel="noreferrer">
              {payUrl}
            </a>
          </p>

          <div style={{ marginTop: 12 }}>
            <QRCodeCanvas value={payUrl} size={220} />
          </div>

          <p style={{ marginTop: 12 }}>
            <b>Status:</b> {intent.status}
          </p>
        </div>
      )}
    </div>
  );
}

// small helper to avoid NaN / empty string weirdness
function setAmountInInrSafe(value: string, setter: (n: number) => void) {
  const n = Number(value);
  if (Number.isFinite(n)) setter(n);
}
