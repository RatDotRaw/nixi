// deno run --allow-env --allow-net --allow-read rabbitmq_pub.ts
import amqp from "amqplib";

const EXCHANGE = "nixi_topic";      // topic exchange name
const ROUTING_KEY = "ai.chatcompletion";        // routing key (consumer should bind to this)
const RABBITMQ_URL = "amqp://user:changeme@localhost:5672"; // adjust as needed

async function main() {
  const conn = await amqp.connect(RABBITMQ_URL, {
    frameMax: 0x10000, // 65536 bytes, >= 8192
  });

  console.log("✅ Connected to RabbitMQ");

  const channel = await conn.createChannel();
  await channel.assertExchange(EXCHANGE, "topic", { durable: true });

  console.log(`📨 Publishing to exchange: ${EXCHANGE}, routingKey: ${ROUTING_KEY}`);
  console.log("⌨️  Type messages, press Ctrl+D to stop");

  const decoder = new TextDecoder();
  for await (const chunk of Deno.stdin.readable) {
    const line = decoder.decode(chunk).trim();
    if (!line) continue;

    channel.publish(EXCHANGE, ROUTING_KEY, Buffer.from(line));
    console.log(`=> Sent [${ROUTING_KEY}]: ${line}`);
  }

  console.log("❌ Closing connection");
  await channel.close();
  await conn.close();
}

main();
