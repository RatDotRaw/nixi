import { RabbitMQBase } from "./RabbitMQBase.ts";
import { Buffer } from 'node:buffer';

export class RabbitMQPublisher extends RabbitMQBase {
    async publish(routingKey: string, message: string) {
        if (!this.channel) throw new Error("Channel not ready")
        
        await this.channel.checkExchange(this.exchangeName);

        const msgBuf = Buffer.from(message)
        this.channel.publish(
            this.exchangeName, 
            routingKey, 
            msgBuf,
            { mandatory: true }
        )
    }

}