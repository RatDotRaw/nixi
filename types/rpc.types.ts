import type z from "zod";
import type { RpcRequestSchema } from "./domain.schemas";


export type RpcRequest = z.infer<typeof RpcRequestSchema>;
// single source of truth: method -> params in, result out
export type Method = RpcRequest["method"]
export type MethodMap<M extends Method> = Extract<RpcRequest, { method: M }>["params"]
// export type ResultOf<M extends Method> = MethodMap[M]["result"];

type RpcId = string | number;

export interface RpcError {
    code: number;
    message: string;
    data?: unknown;
}

export type RpcResponse =
    | { id: RpcId; result: unknown }
    | { id: RpcId | null; error: RpcError };
