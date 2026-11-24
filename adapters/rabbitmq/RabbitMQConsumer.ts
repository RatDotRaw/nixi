import * as amqplib from "amqplib";
import { Buffer } from "node:buffer";
import type { IMessageConsumer, IMessageProducer } from "../../types/ports.types";
import type { Task } from "../../types/domain.types";
import { RpcRequestSchema } from "../../types/domain.schemas";
import type { RpcRequest, RpcResponse } from "../../types/rpc.types";

export class RabbitMQConsumer implements IMessageConsumer, IMessageProducer {
  channel: amqplib.Channel | null = null;
  queueName: string = "";

  constructor(
    protected rabbitMQConnection: amqplib.ChannelModel,
    protected exchangeName: string = "nixi_topic",
    protected topics: string[],
    public defaultRoutingKey: string,
    private handler: (msg: Task) => void,
  ) {}

  async connect() {
    // create channel
    const channel = await this.rabbitMQConnection.createChannel();
    this.channel = channel;

    await channel.prefetch(1); // limit amount of jobs at a time on this channel

    // create exhange
    await channel.assertExchange(this.exchangeName, "topic", {
      durable: false,
    });

    // create queue
    const assertQueue = await channel.assertQueue("", { exclusive: true });
    this.queueName = assertQueue.queue;

    // bind queue to exchange
    for (const topic of this.topics) {
      await channel.bindQueue(this.queueName, this.exchangeName, topic);
    }

    // consume, yummie
    channel.consume(
      this.queueName,
      async (msg) => {
        if (!msg) return;
        try {
          await this.onMessage(msg);
        } finally {
          // Acknowledge so the next message can be sent to this agen t
          // channel.ack(msg);
        }
      },
      { noAck: true }, // auto acknowledge true = auto act
    );
  }

  disconnect(): Promise<void> {
    throw new Error("Method not implemented.");
  }

  async onMessage(msg: amqplib.ConsumeMessage) {
    if (this.channel === null)
      throw new Error("Channel is null, run connect() first");

    try {
      // decode + validate the body
      const request: RpcRequest = RpcRequestSchema.parse(
        JSON.parse(msg.content.toString()),
      );
      const method = request.method;
      console.log(`rabbitMQ message received: ${msg.fields.routingKey}:${method}`);
      
      const task: Task = {
        message: request.params,
        replyTo: async (resp: RpcResponse) => {
          resp.id = request.id;
          this.send(msg.properties.replyTo, resp)
        }
      }
      this.handler(task);
    } catch (error) {
      console.error("Task failed:", error);
      const rpcError = {
        success: false,
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      };
      this.send(msg.properties.replyTo, rpcError)
    }
  }

  async send(
    replyTo: string | undefined,
    payload: RpcResponse,
    options: amqplib.Options.Publish = {},
  ): Promise<void> {
    if (!this.channel)
      throw new Error("Channel not initialized. Call connect() first.");

    const { correlationId } = payload;
    const publishOptions = { correlationId, ...options };
    const buffer = Buffer.from(JSON.stringify(payload));

    const ok = replyTo
      ? this.channel.publish("", replyTo, buffer, publishOptions)
      : this.channel.publish(
          this.exchangeName,
          this.defaultRoutingKey,
          buffer,
          publishOptions,
        );

    if (!ok) {
      throw new Error("Publish failed, channel buffer is full (backpressure).");
    }
  }
}
