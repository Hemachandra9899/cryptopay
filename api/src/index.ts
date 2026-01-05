import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { parseEther } from "viem";

const prisma = new PrismaClient();
const app = Fastify({ logger: true });

const RECEIVE_ADDRESS = process.env.RECEIVE_ADDRESS;
if (!RECEIVE_ADDRESS) throw new Error("Missing env: RECEIVE_ADDRESS (set in api/.env)");

const CHAIN_ID = Number(process.env.CHAIN_ID ?? "11155111"); // Sepolia default
const TTL = Number(process.env.INTENT_TTL_SECONDS ?? "90");

function nowPlusSeconds(s: number) {
  return new Date(Date.now() + s * 1000);
}

function quoteEthForInr(amountInInr: number): string {
  const inrPerEth = 250000; // placeholder (Week 3 replace)
  const eth = amountInInr / inrPerEth;
  return eth.toFixed(8);
}

async function start() {
  await app.register(cors, { origin: true, methods: ["GET", "POST", "OPTIONS"] });

  app.post("/api/merchants", async (req, reply) => {
    const body = z.object({ name: z.string().min(2) }).parse(req.body);
    const merchant = await prisma.merchant.create({ data: { name: body.name } });
    return reply.send(merchant);
  });

  // ✅ Week 2: list intents for merchant
  app.get("/api/merchants/:id/intents", async (req, reply) => {
    const params = z.object({ id: z.string() }).parse(req.params);
    const query = z.object({ limit: z.coerce.number().min(1).max(50).optional() }).parse(req.query);

    const intents = await prisma.paymentIntent.findMany({
      where: { merchantId: params.id },
      orderBy: { createdAt: "desc" },
      take: query.limit ?? 20,
    });

    return reply.send(intents);
  });

  app.post("/api/intents", async (req, reply) => {
    const body = z.object({
      merchantId: z.string(),
      amountInInr: z.number().int().positive(),
    }).parse(req.body);

    const ethAmount = quoteEthForInr(body.amountInInr);

    // ✅ exact required wei stored
    const requiredValueWei = parseEther(ethAmount).toString();

    const intent = await prisma.paymentIntent.create({
      data: {
        merchantId: body.merchantId,
        amountInInr: body.amountInInr,
        ethAmount,
        requiredValueWei,
        toAddress: RECEIVE_ADDRESS,
        chainId: CHAIN_ID,
        status: "PENDING",
        expiresAt: nowPlusSeconds(TTL),
      },
    });

    return reply.send({
      ...intent,
      payUrl: `http://localhost:5173/pay/${intent.id}`,
    });
  });

  app.get("/api/intents/:id", async (req, reply) => {
    const params = z.object({ id: z.string() }).parse(req.params);

    const intent = await prisma.paymentIntent.findUnique({ where: { id: params.id } });
    if (!intent) return reply.code(404).send({ error: "Not found" });

    // auto-expire only if still pending/seen
    if ((intent.status === "PENDING" || intent.status === "SEEN") && intent.expiresAt.getTime() < Date.now()) {
      const updated = await prisma.paymentIntent.update({
        where: { id: intent.id },
        data: { status: "EXPIRED" },
      });
      return reply.send(updated);
    }

    return reply.send(intent);
  });

  app.post("/api/intents/:id/tx", async (req, reply) => {
    const params = z.object({ id: z.string() }).parse(req.params);
    const body = z.object({ txHash: z.string().min(10) }).parse(req.body);

    const intent = await prisma.paymentIntent.findUnique({ where: { id: params.id } });
    if (!intent) return reply.code(404).send({ error: "Not found" });

    if (intent.expiresAt.getTime() < Date.now()) {
      return reply.code(400).send({ error: "Intent expired" });
    }

    // don't overwrite if already paid/settling/settled
    if (["PAID", "SETTLING", "SETTLED"].includes(intent.status)) return reply.send(intent);

    const updated = await prisma.paymentIntent.update({
      where: { id: params.id },
      data: { txHash: body.txHash, status: "SEEN" },
    });

    return reply.send(updated);
  });

  app.get("/api/health", async () => ({ ok: true }));

  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });

  await app.listen({ port: 4000, host: "0.0.0.0" });
}

start().catch((err) => {
  app.log.error(err);
  process.exit(1);
});
