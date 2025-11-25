export interface RpcRequest {
  id: string;
  method: string;
  params: unknown;
}

export interface RpcResponse {
  id: string;
  result?: unknown;
  error?: string;
}