import { PrismaClient } from "../../api/node_modules/@prisma/client";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { createPublicClient, http } from "viem";

// ---- env guards ----
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing in worker .env");
if (!process.env.REDIS_URL) throw new Error("REDIS_URL is missing in worker .env");
if (!process.env.CHAIN_RPC_URL) throw new Error("CHAIN_RPC_URL is missing in worker .env");

const prisma = new PrismaClient();

// ✅ BullMQ requires this option for blocking commands
const connection = new IORedis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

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

// Use string enum values (fast + avoids Prisma enum runtime issues)
const STATUS = {
  SEEN: "SEEN",
  PAID: "PAID",
  FAILED: "FAILED",
} as const;

// Enqueue pending SEEN intents every few seconds
setInterval(async () => {
  try {
    const intents = await prisma.paymentIntent.findMany({
      where: {
        status: STATUS.SEEN as any,
        txHash: { not: null },
      },
      take: 25,
    });

    for (const i of intents) {
      await queue.add(
        "confirmTx",
        { intentId: i.id, txHash: i.txHash as string },
        {
          jobId: i.id, // one job per intent
          attempts: 20,
          backoff: { type: "fixed", delay: 3000 },
          removeOnComplete: true,
          removeOnFail: false,
        }
      );
    }
  } catch (e) {
    console.error("enqueue error:", e);
  }
}, 4000);

new Worker(
  queueName,
  async (job) => {
    const { intentId, txHash } = job.data as { intentId: string; txHash: string };

    const intent = await prisma.paymentIntent.findUnique({ where: { id: intentId } });
    if (!intent) return;

    // already finalized
    if (intent.status === STATUS.PAID || intent.status === STATUS.FAILED) return;

    const hash = ((intent.txHash ?? txHash) as string) as `0x${string}`;

    const receipt = await publicClient.getTransactionReceipt({ hash }).catch(() => null);

    // Not mined yet => retry
    if (!receipt) throw new Error("Receipt not found yet");

    if (receipt.status !== "success") {
      await prisma.paymentIntent.update({
        where: { id: intentId },
        data: { status: STATUS.FAILED as any },
      });
      return;
    }

    await prisma.paymentIntent.update({
      where: { id: intentId },
      data: { status: STATUS.PAID as any },
    });
  },
  {
    connection,
    concurrency: 5,
  }
);

console.log("Worker running...");
