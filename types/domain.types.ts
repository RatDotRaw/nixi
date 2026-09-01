// -- DOMAIN = pure data shapes -----------------------------------------------
// They describe **what** data flows through the system. 
// No methods, no logic, no imports, only fields.
// Think of them like blueprints for envelopes moving between parts of the app.
//
// Domain types live here because they're independent of any transport:
// a RPCRequest looks the same whether it came from RabbitMQ or stdin.
// ----------------------------------------------------------------------------

export type Priority = "critical" | "high" | "medium" | "low" | "lowest";

// An incoming command. describes *what* arrived.
export interface RPCRequest {
  id: string;
  type: string;             // e.g. "chat", "tool_call"
  priority: Priority;
  ephemeral: boolean;       // if true, don't store in history, DOES NOTHING? NOT SURE WHY I ADDED THIS
  payload: unknown;         // the actual content (varies by type)
  replyTo?: string;         // routing key for the response (set by transport)
  correlationId?: string;   // ties request <-> response
}

// A reply. describes *what* to send back.
export interface RPCResponse {
  success: boolean,
  done?: boolean       // false = more chunks coming (streaming)
  result?: any,        // only present if success: true
  error?: {
    message: string,   // required
    code?: string,     // optional error category
    stack?: string     // only in development!
  }
  correlationId?: string
}

// A request bundled with its reply callback.
// Used internally by PriorityConsumer to know *where* to send the response.
export interface Task {
  message: RPCRequest,
  replyTo: (response: RPCResponse) => Promise<void>;
}