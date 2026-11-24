// -- DOMAIN = pure data shapes -----------------------------------------------
// They describe **what** data flows through the system. 
// No methods, no logic, no imports, only fields.
// Think of them like blueprints for envelopes moving between parts of the app.
//
// Domain types live here because they're independent of any transport:
// a RPCRequest looks the same whether it came from RabbitMQ or stdin.
// ----------------------------------------------------------------------------

import type { Method, MethodMap, RpcResponse } from "./rpc.types";

export type Priority = "critical" | "high" | "medium" | "low" | "lowest";


// A request bundled with its reply callback.
// Used internally by PriorityConsumer to know *where* to send the response.
export interface Task {
  message: MethodMap<Method>,
  replyTo: (response: RpcResponse) => Promise<void>;
}

export type 