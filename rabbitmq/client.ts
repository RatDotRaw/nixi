// src/rabbitmq/client.ts
import * as amqplib from "npm:amqplib";
import type { ConsumeMessage } from "npm:@types/amqplib@0.10.5";
import { RabbitMQBase } from "./RabbitMQBase.ts";

export class TopicClient extends RabbitMQBase {
  private replyQueue: string | undefined;

  async connect() {
    this.conn = await amqplib.connect(this.url);
    this.channel = await this.conn.createChannel();
    await this.channel.assertExchange(this.exchangeName, "topic", { durable: true });

    // Create callback queue
    const q = await this.channel.assertQueue("", { exclusive: true });
    this.replyQueue = q.queue;

    // Listen for replies
    this.channel.consume(this.replyQueue, (msg) => {
      if (!msg) return;
      const text = msg.content.toString();
      const response = JSON.parse(text);

      if (this.pending.has(response.id)) {
        const resolver = this.pending.get(response.id)!;
        this.pending.delete(response.id);
        resolver(response);
      }
      this.channel?.ack(msg);
    });
  }

  private pending = new Map<string, (response: any) => void>();

  async call(routingKey: string, method: string, params: unknown): Promise<any> {
    const id = crypto.randomUUID();
    const request = { id, method, params };

    const promise = new Promise((resolve) => {
      this.pending.set(id, resolve);
    });

    // PUBLISH to exchange with routingKey
    this.channel.publish(
      this.exchangeName, // ← Topic Exchange
      routingKey,        // ← e.g., "ai.text.gpt"
      Buffer.from(JSON.stringify(request)),
      {
        replyTo: this.replyQueue,
        correlationId: id,
      }
    );

    return promise;
  }

  async close() {
    await this.channel?.close();
    await this.conn?.close();
  }
}