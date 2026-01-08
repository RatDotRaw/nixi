import { BaseAgent, MessageJSONOptions } from "../deps/dialogic/mod.ts";
import * as amqplib from "amqplib"
import { RPCRequest, RPCResponse } from "../rabbitmq/types.ts";
import { ChatRegistry, Message } from "../deps/dialogic/memory/mod.ts";
import { Buffer } from "node:buffer";
import { privateEncrypt } from "node:crypto";
 
export class AgentTaskConsumer {
    channel: amqplib.Channel | null = null
    queueName: string = ""
    // is_agent_bussy: boolean = false
    chatRegistry: ChatRegistry
    
    constructor( 
        protected agent: BaseAgent,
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
        
        console.log("message received:", msg.fields.routingKey)
        
        try {
            
            // decode the body
            const request: RPCRequest = JSON.parse(msg.content.toString());
            const method = request.method
            const params: unknown = request.params
            
            // route to correct handlers
            if (method == "chatcompletion") {
                await this.chatCompletion(msg, params)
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

    async chatCompletion(msg: amqplib.ConsumeMessage, params: unknown) {
        if (typeof params != "object" || params === null) 
            throw Error("Missing parameters: "+ params)

        // if (this.is_agent_bussy) {
        //     return
        // }
        
        const queryMsg = this.chatRegistry.deserializeMessage(params as MessageJSONOptions)
        const respMsg: Message = await this.agent.process(queryMsg)

        const rpcResponse: RPCResponse = {
            success: true,
            done: true,
            result: respMsg.toJSON()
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
            this.sendResponseToReplyQueue(msg, rpcResponse);
        }
    }

    private sendRPCResponse(originalMsg: amqplib.ConsumeMessage, routingKey: string, msg: RPCResponse, done: boolean, options: amqplib.Options.Publish = {}) {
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

    private sendResponseToReplyQueue(originalMsg: amqplib.ConsumeMessage, msg: RPCResponse, options: amqplib.Options.Publish = {}) {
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
}