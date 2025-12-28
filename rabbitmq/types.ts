export interface RPCRequest {
  method: string;
  params: unknown;
  replyTo?: string[]
}

export interface RPCResponse {
  success: boolean,
  result?: any,        // only present if success: true
  error?: {
    message: string,   // required
    code?: string,     // optional error category
    stack?: string     // only in development!
  }
}