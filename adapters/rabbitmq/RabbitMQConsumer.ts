import {
  BaseAgent,
  Message,
  MessageContext,
  MessageJSONOptions,
  MiddlewareAgent,
  Role,
} from "../../deps/dialogic/mod.ts";
import * as amqplib from "amqplib";
import { Buffer } from "node:buffer";
import { Nixi } from "../../nixi/nixi_agent.ts";
import { IMessageConsumer, IMessageProducer } from "../../types/ports.types.ts";
import { RPCRequest, RPCResponse, Task } from "../../types/domain.types.ts";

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
          channel.ack(msg);
        }
      },
      { noAck: true }, // auto acknowledge true = auto act
    );
  }

  private async onMessage(msg: amqplib.ConsumeMessage) {
    if (this.channel === null)
      throw new Error("Channel is null, run connect() first");

    try {
      // decode the body
      const request: RPCRequest = JSON.parse(msg.content.toString());
      const method = request.type;
      console.log(`message received: ${msg.fields.routingKey}:${method}`);
      
      const task: Task = {
        message: request,
        replyTo: (resp: RPCResponse) => this.send(msg.properties.replyTo, resp)
      }
      this.handler(task);

      // const params: object = request.payload as Object;
      // if (method == "chatCompletion") {
      //     await this.chatCompletion(msg, params)
      // } else if (method == "chatStreamCompletion") {
      //     await this.chatStreamCompletion(msg, params)
      // }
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
    payload: RPCResponse,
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

  async chatStreamCompletion(msg: amqplib.ConsumeMessage, params: object) {
    if (typeof params !== "object" || params === null) {
      // Basic guard: must be a non-null object
      throw new Error("Missing or invalid parameters: " + String(params));
    }

    const paramObj = params as Record<string, unknown>; // Safe cast for quick access

    const content =
      typeof paramObj.content === "string" ? paramObj.content : "";
    const role =
      typeof paramObj.role === "string" ? (paramObj.role as Role) : undefined;

    const queryMsg: Message = { content, roleOverride: role };
    if (this.agent instanceof Nixi) {
      let lastResponse: Message | MessageContext | undefined;
      for await (const respMsg of this.agent.actStream(queryMsg)) {
        console.log(respMsg);
        if (lastResponse !== undefined) {
          const rpcResponse: RPCResponse = {
            success: true,
            done: false,
            result: lastResponse,
          };
          this.sendRPCResponse(msg, "testchannel", rpcResponse);
        }
        lastResponse = respMsg;
      }
      // send final response with done: true
      console.log({
        success: true,
        done: true,
        result: lastResponse,
      });
      if (lastResponse !== undefined) {
        this.sendRPCResponse(msg, "testchannel", {
          success: true,
          done: true,
          result: lastResponse,
        });
      }
    }
  }
}
