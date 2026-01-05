import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { parseEther } from "viem";

const API = "http://localhost:4000/api";

export default function Pay() {
  const { intentId } = useParams();
  const [intent, setIntent] = useState<any>(null);
  const [txHash, setTxHash] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loadingPay, setLoadingPay] = useState(false);

  const load = async () => {
    const res = await fetch(`${API}/intents/${intentId}`);
    const data = await res.json();
    setIntent(data);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [intentId]);

  const pay = async () => {
    setError("");
    setLoadingPay(true);

    try {
      // @ts-ignore
      const eth = window.ethereum;
      if (!eth) throw new Error("MetaMask not found. Install MetaMask and try again.");

      await eth.request({ method: "eth_requestAccounts" });
      const accounts: string[] = await eth.request({ method: "eth_accounts" });
      const from = accounts?.[0];
      if (!from) throw new Error("No wallet account available.");

      if (!intent?.toAddress) throw new Error("Missing receiver address.");
      if (!intent?.ethAmount) throw new Error("Missing ETH amount.");

      // Convert decimal ETH string to hex wei
      const value = `0x${parseEther(intent.ethAmount).toString(16)}`;

      const hash: string = await eth.request({
        method: "eth_sendTransaction",
        params: [{ from, to: intent.toAddress, value }],
      });

      setTxHash(hash);

      // Tell backend which tx hash belongs to this intent
      const res2 = await fetch(`${API}/intents/${intentId}/tx`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txHash: hash }),
      });

      if (!res2.ok) {
        const msg = await res2.text();
        throw new Error(`Failed to record tx hash: ${msg}`);
      }
    } catch (e: any) {
      setError(e.message ?? "Payment failed");
    } finally {
      setLoadingPay(false);
    }
  };

  if (!intent) return <div style={{ padding: 24 }}>Loading...</div>;

  const canPay = intent.status === "PENDING" || intent.status === "SEEN";

  return (
    <div style={{ padding: 24, fontFamily: "system-ui" }}>
      <h2>Pay Merchant</h2>

      <p>
        <b>INR:</b> ₹{intent.amountInInr}
      </p>
      <p>
        <b>ETH:</b> {intent.ethAmount}
      </p>
      <p>
        <b>Status:</b> {intent.status}
      </p>

      {canPay && (
        <button onClick={pay} disabled={loadingPay}>
          {loadingPay ? "Opening wallet..." : "Pay with MetaMask"}
        </button>
      )}

      {txHash && (
        <p style={{ marginTop: 12 }}>
          <b>Tx:</b> {txHash}
        </p>
      )}

      {error && <p style={{ color: "red", marginTop: 12 }}>{error}</p>}
    </div>
  );
}
