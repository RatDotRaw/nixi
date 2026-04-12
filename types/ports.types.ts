// contracts (interfaces WITH methods, what your app needs)

import { RPCResponse } from "./domain.types.ts";

export interface IMessageConsumer {
  connect(): Promise<void>;
  disconnect(): Promise<void>
  onMessage(message: undefined): void;
}

export interface IMessageProducer {
  send(target: string, payload: RPCResponse): Promise<void>
}