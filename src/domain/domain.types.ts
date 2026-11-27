// -- DOMAIN = pure data shapes -----------------------------------------------
// They describe **what** data flows through the system.
// No methods, no logic, no imports, only fields.
// Think of them like blueprints for envelopes moving between parts of the app.
//
// Domain types live here because they're independent of any transport:
// a RPCRequest looks the same whether it came from RabbitMQ or stdin.
// ----------------------------------------------------------------------------

import type z from "zod";
import type { RpcRequestBaseSchema } from "./domain.schemas";

export type Priority = "critical" | "high" | "medium" | "low" | "lowest";
type RpcId = string | number;

export type RpcRequest = z.infer<typeof RpcRequestBaseSchema>;

export type RpcResponse =
  | {
    id: RpcId;
    result: unknown;
  }
  | {
    id: RpcId;
    error: {
      code: number;
      message: string;
      data?: unknown;
    };
  };

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}
