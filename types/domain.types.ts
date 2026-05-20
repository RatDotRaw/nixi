// plain data shapes (interfaces with no methods, just fields)

export type Priority = "critical" | "high" | "medium" | "low" | "lowest";

export interface RPCRequest {
  id: string;
  type: string;
  priority: Priority;
  ephemeral: boolean;
  payload: unknown;
  replyTo?: string;
  correlationId?: string;
}

export interface RPCResponse {
  success: boolean,
  done?: boolean       // if client should expect more messages
  result?: any,        // only present if success: true
  error?: {
    message: string,   // required
    code?: string,     // optional error category
    stack?: string     // only in development!
  }
  correlationId?: string
}

export interface Task {
  message: RPCRequest,
  replyTo: (response: RPCResponse) => Promise<void>;
}