// To run: npx tsx test_client.ts
import amqp from "amqplib";
import { Buffer } from "node:buffer";
import { createInterface } from "node:readline";

const EXCHANGE = "nixi_topic";      // topic exchange name
const ROUTING_KEY = "ai.chatcompletion";        // routing key (consumer should bind to this)
const RABBITMQ_URL = "amqp://user:changeme@localhost:5672"; // adjust as needed

async function main() {
  const conn = await amqp.connect(RABBITMQ_URL);

  console.log("✅ Connected to RabbitMQ");

  const channel = await conn.createChannel();
  await channel.assertExchange(EXCHANGE, "topic", { durable: false });

  console.log(`📨 Publishing to exchange: ${EXCHANGE}, routingKey: ${ROUTING_KEY}`);
  console.log("⌨️  Type messages, press Ctrl+D to stop");

  for await (const readLine of createInterface({ input: process.stdin })) {
    const line = readLine.trim();
    if (!line) continue;

    channel.publish(EXCHANGE, ROUTING_KEY, Buffer.from(line));
    console.log(`=> Sent [${ROUTING_KEY}]: ${line}`);
  }

  console.log("❌ Closing connection");
  await channel.close();
  await conn.close();
}

main();
