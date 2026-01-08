export interface RPCRequest {
  method: string;
  params: unknown;
  replyTo?: string[]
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
}