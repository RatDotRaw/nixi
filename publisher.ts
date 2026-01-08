// publisher.ts
import * as amqplib from "amqplib";
import { Buffer } from "node:buffer";

async function main() {
  const url = "amqp://nixi_project_rabMQ_PM:YoulNeverGuessThisPasswordAndIllChangeItIfYouDo@localhost:36675",;
  const exchange = "nixi_topic";
  const routingKey = process.argv[2];
  let payload = process.argv[3];

  if (!routingKey) {
    console.error("Usage: deno publisher.ts <routingKey> <jsonString>");
    process.exit(1);
  }
  if (!payload) {
    // preprogrammed payload
    payload = JSON.stringify({ 
      method: "chatcompletion", 
      replyTo: ["testchannel"],
      params: { 
        role: "user", 
        content: "sorry say again, i didn't hear."
      } 
    })
  }


  try {
    const conn = await amqplib.connect(url);
    const channel = await conn.createChannel();

    console.log("Connected to RabbitMQ");

    channel.on("return", msg => {
      console.error("Message returned:", msg.content.toString());
      console.error("Routing key:", msg.fields.routingKey);
    });

    // only check the exchange; do NOT auto-create for testing
    await channel.checkExchange(exchange);

    const success = channel.publish(
      exchange,
      routingKey,
      Buffer.from(payload),
      { mandatory: true }
    );

    console.log("publish() returned:", success);

    // allow the return event to fire if needed
    setTimeout(async () => {
      await channel.close();
      await conn.close();
      process.exit(0);
    }, 200);
  } catch (err) {
    console.error("Error:", err);
    process.exit(1);
  }
}

main();
