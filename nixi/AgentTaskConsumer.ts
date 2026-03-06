import { BaseAgent, Message, MessageContext, MessageJSONOptions, MiddlewareAgent, Role } from "../deps/dialogic/mod.ts";
import * as amqplib from "amqplib"
import { RPCRequest, RPCResponse } from "../rabbitmq/types.ts";
import { ChatRegistry } from "../deps/dialogic/memory/mod.ts";
import { Buffer } from "node:buffer";
import { Nixi } from "./nixi_agent.ts";
 
export class AgentTaskConsumer {
    channel: amqplib.Channel | null = null
    queueName: string = ""
    // is_agent_bussy: boolean = false
    chatRegistry: ChatRegistry
    
    constructor( 
        protected agent: BaseAgent|MiddlewareAgent,
        protected rabbitMQConnection: amqplib.ChannelModel,
        protected exchangeName: string = "nixi_topic"
    ) { 
        this.chatRegistry = agent.chatRegistry
    }
    
    async connect(topics: string[]) {
        // create channel
        const channel = await this.rabbitMQConnection.createChannel()
        this.channel = channel
        
        await channel.prefetch(1) // limit amount of jobs at a time on this channel
        
        // create exhange
        await channel.assertExchange( this.exchangeName, 'topic', { durable: false } )

        // create queue
        const assertQueue = await channel.assertQueue('', { exclusive: true });
        this.queueName = assertQueue.queue;

        // bind queue to exchange
        for (const topic of topics) {
            await channel.bindQueue(this.queueName, this.exchangeName, topic);
        }

        // consume, yummie
        channel.consume(
            this.queueName, 
            async (msg) => {
                if (!msg) return;
                try {
                    await this.consumeMessage(msg);
                } finally {
                    // Acknowledge so the next message can be sent to this agent
                    channel.ack(msg);
                }
            }, 
            { noAck: false } // disable auto acknowledge
        )
    }

    private async consumeMessage(msg: amqplib.ConsumeMessage) {
        if (this.channel === null) 
            throw new Error("Channel is null, run connect() first");
        
        try {
            // decode the body
            const request: RPCRequest = JSON.parse(msg.content.toString());
            const method = request.method
            const params: unknown = request.params
            console.log(`message received: ${msg.fields.routingKey}:${method}`)
            
            // route to correct handlers
            if (method == "chatCompletion") {
                await this.chatCompletion(msg, params)
            } else if (method == "chatStreamCompletion") {
                await this.chatStreamCompletion(msg, params)
            }
        } catch (error) {
            console.error("Task failed:", error)

            const rpcError = { 
                success: false, 
                error: { message: error instanceof Error ? error.message : String(error) } 
            };
            this.sendResponseToReplyQueue(msg, rpcError);
        }
    }

    //#region helpers??
    private sendRPCResponse(originalMsg: amqplib.ConsumeMessage, routingKey: string, msg: RPCResponse, done: boolean = true, options: amqplib.Options.Publish = {}) {
        const { correlationId } = originalMsg.properties;
        const json = JSON.stringify(msg)

        // publish onto the topic exchange with routing key
        this.channel!.publish(
            this.exchangeName,
            routingKey, 
            Buffer.from(json), 
            {
                correlationId,
                ...options
            }
        )
    }

    private sendResponseToReplyQueue(originalMsg: amqplib.ConsumeMessage, msg: RPCResponse, done: boolean = true, options: amqplib.Options.Publish = {}) {
        const { replyTo, correlationId } = originalMsg.properties;

        if (!replyTo) {
            console.warn("Received RPC request without replyTo header. Nowhere to send response.");
            return;
        }

        // publish on default exchange to id.
        this.channel?.publish(
            "",
            replyTo, 
            Buffer.from(JSON.stringify(msg)), 
            { 
                correlationId,
                ...options
            } // Include the ID so the sender knows which request this is
        );
    }
    //#endregion

    async chatCompletion(msg: amqplib.ConsumeMessage, params: object) {
        // Basic guard: must be a non-null object
        if (typeof params !== "object" || params === null) {
          throw new Error("Missing or invalid parameters: " + String(params));
        }
      
        const paramObj = params as Record<string, unknown>; // Safe cast for quick access
      
        const content = typeof paramObj.content === 'string' ? paramObj.content : '';
        const role = typeof paramObj.role === 'string' ? paramObj.role as Role : undefined;
      
        const queryMsg: Message = { content, roleOverride: role };
        const respMsg: Message = await this.agent.act(queryMsg)

        const rpcResponse: RPCResponse = {
            success: true,
            done: true,
            result: respMsg
        }

        // send to default channel
        this.sendRPCResponse(
            msg,
            "testchannel", 
            rpcResponse,
            true
        )

        // send replyto back to requested queue
        if (msg.properties.replyTo) {
            this.sendResponseToReplyQueue(msg, rpcResponse, true);
        }
    }

    async chatStreamCompletion(msg: amqplib.ConsumeMessage, params: object) {
        if (typeof params !== "object" || params === null) {
          // Basic guard: must be a non-null object
          throw new Error("Missing or invalid parameters: " + String(params));
        }

        const paramObj = params as Record<string, unknown>; // Safe cast for quick access
        
        const content = typeof paramObj.content === 'string' ? paramObj.content : '';
        const role = typeof paramObj.role === 'string' ? paramObj.role as Role : undefined;
      
        const queryMsg: Message = { content, roleOverride: role };
        if (this.agent instanceof Nixi) {
            let lastResponse: Message | MessageContext | undefined 
            for await (const respMsg of this.agent.actStream(queryMsg)) {
                console.log(respMsg)
                if (lastResponse !== undefined) {
                    const rpcResponse: RPCResponse = {
                        success: true,
                        done: false,
                        result: lastResponse
                    }
                    this.sendRPCResponse(msg, "testchannel", rpcResponse);
                }
                lastResponse = respMsg
            }
            // send final response with done: true
            console.log({
                    success: true,
                    done: true,
                    result: lastResponse
                })
            if (lastResponse !== undefined) {
                this.sendRPCResponse(msg, "testchannel", {
                    success: true,
                    done: true,
                    result: lastResponse
                })
            }
        }
    }
}