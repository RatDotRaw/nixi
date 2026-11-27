import * as amqplib from "amqplib";
import { Buffer } from "node:buffer";
import type { JsonRpcConsumer, JsonRpcProducer } from "../../core/ports.types";
import { RpcRequestBaseSchema } from "../../domain/domain.schemas";
import type { RpcRequest, RpcResponse } from "../../domain/domain.types";
import type { Dispatcher } from "../../core/dispatcher";

export class RabbitMQConsumer implements JsonRpcConsumer, JsonRpcProducer {
  channel: amqplib.Channel | null = null;
  queueName: string = "";

  constructor(
    protected rabbitMQConnection: amqplib.ChannelModel,
    protected exchangeName: string = "nixi_topic",
    protected topics: string[],
    public defaultRoutingKey: string,
    private dispatcher: Dispatcher,
  ) {}

  async connect() {
    // create channel
    const channel = await this.rabbitMQConnection.createChannel();
    this.channel = channel;

    await channel.prefetch(1); // limit amount of jobs at a time on this channel

    // create exchange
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
      const request: RpcRequest = RpcRequestBaseSchema.parse(
        JSON.parse(msg.content.toString())
      );
      const method = request.method;
      console.log(`rabbitMQ message received: ${msg.fields.routingKey}:${method}`);
      
      this.dispatcher(request, {
        emit: async (event: string, data: unknown) => {
          this.send(msg.properties.replyTo, {
            id: request.id,
            result: data,
          })
        },
        emitError: async (code, message) => {
          this.send(msg.properties.replyTo, {
            id: request.id,
            error: {
              code,
              message
            }
          })
        }
      });
    } catch (error) {
      console.error("Task failed:", error);
      const rpcError = {
        success: false,
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      };
      // TODO: Send error to client
      // this.send(msg.properties.replyTo, rpcError)
    }
  }

  async send(
    replyTo: string | undefined,
    payload: RpcResponse,
    publishOptions: amqplib.Options.Publish = {},
  ): Promise<void> {
    if (!this.channel)
      throw new Error("Channel not initialized. Call connect() first.");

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
