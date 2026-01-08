import * as amqplib from "amqplib";
import { Buffer } from 'node:buffer';
import { RabbitMQBase } from "./RabbitMQBase.ts";
import { RPCRequest, RPCResponse } from "./types.ts";

type RpcHandler = (params: unknown) => Promise<unknown>;

/**
 * TopicWorker provides a lightweight RPC-style worker built on RabbitMQ topic exchanges.
 *
 * The worker:
 *   - Connects to a RabbitMQ server
 *   - Declares a topic exchange
 *   - Creates a unique, exclusive queue for this worker instance
 *   - Binds that queue to one or more routing keys
 *   - Listens for incoming RPC-style messages
 *   - Dispatches requests to registered handler functions based on `request.method`
 *   - Sends replies back to the requester using `replyTo` and `correlationId`
 *
 * This class is intended for modular, reusable workers that respond to
 * topic-based messages and return structured results. Handlers can be
 * registered for different logical operations, allowing a single worker
 * instance to support multiple RPC methods.
 *
 * Typical lifecycle:
 *   1. connect()
 *   2. bind() one or more routing keys
 *   3. register() RPC handlers
 *   4. listen() to start consuming messages
 *
 * Use close() to gracefully shut down the worker when stopping the service.
 */
export class TopicWorker extends RabbitMQBase {
  private handlers = new Map<string, RpcHandler>();
  
  /**
   * Binds the worker's queue to the specified routing key.
   * Multiple bindings are allowed, enabling the worker to listen to
   * several topic patterns (e.g. "ai.text.*" or "service.user.*").
   *
   * This must be called after `connect()`, since the queue is created
   * during the connection phase.
   *
   * @param routingKey The topic pattern the worker should listen to.
   */
  async bind(routingKey: string) {
    if (!this.channel) throw new Error("Channel not ready");
    if (!this.queueName) throw new Error("Queue not declared yet");
    
    await this.channel.bindQueue(this.queueName, this.exchangeName, routingKey);
  }

  /**
   * Registers an RPC handler for a specific method name.
   * When a message arrives containing a matching `method` field,
   * the associated handler function will be executed.   * 
   * 
   * @param method The name used in incoming RPC requests. 
   * @param handler The function that processes the request payload.
   */
  register(method: string, handler: RpcHandler) {
    this.handlers.set(method, handler);
  }
  
  /**
   * Starts consuming messages from the worker's queue.
   * Each incoming message will be passed to the internal handler logic,
   * which resolves the requested method and executes the appropriate
   * registered function.
   *
   * This should be called only after all desired routing keys have been
   * bound via `bind()`.
   *
   * Once started, the worker will continue listening until the process
   * exits or `close()` is called.
   */
  async listen() {
    if (!this.channel) throw new Error("Channel not ready");
    if (!this.queueName) throw new Error("Queue not declared yet");

    console.log("RPC Worker ready. Awaiting requests...");

    await this.channel.consume(this.queueName, msg => {
      if (!msg) throw new Error("Message is undefined");
      this.handleMessage(msg);
    });
  }
  
  private async handleMessage(msg: amqplib.ConsumeMessage) {
    const channel = this.channel;
    if (channel == null) {
      throw new Error("Channel not available to send reply.");
    }
    // if (!msg.properties.) {
    //   throw new Error
    // }
    
    console.info("Request received with id:", msg.properties.messageId)
    try {
      const request: RPCRequest = JSON.parse(msg.content.toString());
      const handler = this.handlers.get(request.method);

      if (!handler) throw new Error(`No handler for ${request.method}`);
      
      const rpcResp: RPCResponse = {
        success: true
      }

      // run handler function
      try {
        rpcResp.result = await handler(request.params);
      } catch (e) {
        console.error("--- ERROR ---\n", e, "\n--- END ERROR ---")

        rpcResp.success = false;
        rpcResp.error = {
          message: e instanceof Error? e.message: String(e),
          code: (e as any).code || null, // optional: e.g., 'ECONNREFUSED'
        };
      }

      // reply with handler results if requested
      request.replyTo?.forEach((replyQName: string) => {
        console.info("replying to:", replyQName, msg.properties.messageId)
        const response = JSON.stringify(rpcResp);
        channel.publish(
          this.exchangeName,
          replyQName, 
          Buffer.from(response), 
          { correlationId: msg.properties.correlationId }
        );
      }); 
    } catch (err) {
      console.error("Error handling message:", err);
    } finally {
      channel.ack(msg);
    }
  }
}