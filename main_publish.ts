import { RabbitMQPublisher } from "./rabbitmq/RabbitMQPublisher.ts";

const pub = new RabbitMQPublisher("nixi_topic", "amqp://user:changeme@localhost", "topic")
await pub.connect()

while (true) {
  const input = await prompt("> ")
  await pub.publish("ai.chatcompletion", JSON.stringify({
    "method": "chatcompletion",
    "params": input
  }))
}