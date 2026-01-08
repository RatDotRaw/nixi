import * as amqplib from "amqplib"

export class RabbitMQConn {
  public conn: amqplib.ChannelModel | null = null;
  // protected channel: amqplib.Channel | null = null;
  queueName: string | undefined;

  public constructor(
    protected url: string = "amqp://localhost",
    // protected exchangeName: string,
    // protected exchangeType: string = "direct"
  ) {}

  /**
   * Establish a connection to RabbitMQ and prepares the worker for use
   */ 
  public async connect() {
    if (this.conn) return
    try {

      this.conn = await amqplib.connect(this.url);
      console.log("Connected to RabbitMQ")
      
      // this.channel = await this.conn.createChannel();
      // this.channel.on("return", msg => {
      //   console.error("Message returned:", msg.content.toString());
      //   console.error("Routing key:", msg.fields.routingKey);
      // });

      // // declare exchange to make sure it exists
      // await this.channel.assertExchange(this.exchangeName, this.exchangeType, { durable: false })

      // // declare for inheriting classes to use.
      // const q = await this.channel.assertQueue("", { exclusive: true });
      // this.queueName = q.queue
    } catch (error) {
      throw new Error(`Failed to connect to RabbitMQ: ${error}`)
    }
  }

  /**
   * Gracefully closes the channel and connection
   */
  async close() {
    // await this.channel?.close();
    await this.conn?.close();
  }
}