import { PrismaClient } from "../../api/node_modules/@prisma/client";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { createPublicClient, http } from "viem";

if (!process.env.REDIS_URL) throw new Error("REDIS_URL missing");
if (!process.env.CHAIN_RPC_URL) throw new Error("CHAIN_RPC_URL missing");

const prisma = new PrismaClient();

const connection = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });

const queueName = "confirmations";
const queue = new Queue(queueName, { connection });

const chainId = Number(process.env.CHAIN_ID ?? "11155111");
const rpcUrl = process.env.CHAIN_RPC_URL;

const publicClient = createPublicClient({
  chain: {
    id: chainId,
    name: "chain",
    nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  },
  transport: http(rpcUrl),
});

const STATUS = {
  SEEN: "SEEN",
  PAID: "PAID",
  SETTLING: "SETTLING",
  SETTLED: "SETTLED",
  FAILED: "FAILED",
} as const;

const SETTLE_DELAY_MS = 45_000; // mock settlement delay

// enqueue confirm jobs
setInterval(async () => {
  const intents = await prisma.paymentIntent.findMany({
    where: { status: STATUS.SEEN as any, txHash: { not: null } },
    take: 25,
  });

  for (const i of intents) {
    await queue.add(
      "confirmTx",
      { intentId: i.id },
      { jobId: `confirm:${i.id}`, attempts: 20, backoff: { type: "fixed", delay: 3000 }, removeOnComplete: true }
    );
  }
}, 4000);

new Worker(
  queueName,
  async (job) => {
    const { intentId } = job.data as { intentId: string };

    if (job.name === "settleIntent") {
      const intent = await prisma.paymentIntent.findUnique({ where: { id: intentId } });
      if (!intent) return;

      if (intent.status !== STATUS.SETTLING) return;

      await prisma.paymentIntent.update({
        where: { id: intentId },
        data: { status: STATUS.SETTLED as any, settledAt: new Date() },
      });
      return;
    }

    // confirmTx
    const intent = await prisma.paymentIntent.findUnique({ where: { id: intentId } });
    if (!intent || !intent.txHash) return;

    if (![STATUS.SEEN].includes(intent.status as any)) return;

    const hash = intent.txHash as `0x${string}`;

    // 1) receipt must exist
    const receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);
    if (!receipt) throw new Error("Receipt not found yet");

    if (receipt.status !== "success") {
      await prisma.paymentIntent.update({
        where: { id: intentId },
        data: { status: STATUS.FAILED as any, failureReason: "TX_REVERTED" },
      });
      return;
    }

    // 2) fetch tx to validate to/value/from
    const tx = await publicClient.getTransaction({ hash }).catch(() => null);
    if (!tx) throw new Error("Transaction not found yet");

    const toOk = (tx.to ?? "").toLowerCase() === intent.toAddress.toLowerCase();
    if (!toOk) {
      await prisma.paymentIntent.update({
        where: { id: intentId },
        data: { status: STATUS.FAILED as any, failureReason: "WRONG_TO_ADDRESS" },
      });
      return;
    }

    const requiredWei = BigInt(intent.requiredValueWei);
    const sentWei = BigInt(tx.value ?? 0n);

    if (sentWei < requiredWei) {
      await prisma.paymentIntent.update({
        where: { id: intentId },
        data: {
          status: STATUS.FAILED as any,
          failureReason: "UNDERPAID",
          fromAddress: (tx.from ?? null) as any,
          receivedValueWei: sentWei.toString(),
          confirmedBlock: Number(receipt.blockNumber),
          confirmedAt: new Date(),
        },
      });
      return;
    }

    // ✅ success → mark SETTLING (Week2), enqueue settle job
    await prisma.paymentIntent.update({
      where: { id: intentId },
      data: {
        status: STATUS.SETTLING as any,
        fromAddress: (tx.from ?? null) as any,
        receivedValueWei: sentWei.toString(),
        confirmedBlock: Number(receipt.blockNumber),
        confirmedAt: new Date(),
      },
    });

    // mock settlement after delay
    await queue.add(
      "settleIntent",
      { intentId },
      {
        jobId: `settle:${intentId}`,
        delay: SETTLE_DELAY_MS,
        removeOnComplete: true,
      }
    );
  },
  { connection, concurrency: 5 }
);

console.log("Worker running...");
