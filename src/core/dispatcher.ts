import type { RpcRequest } from "../domain/domain.types";
import type { EventSink, Operations } from "./operations/types";

export type Dispatcher = (req: RpcRequest, eventSink: EventSink) => Promise<void>;

export const createDispatcher = (operations: Operations): Dispatcher =>
  async (req, sink) => {
    try {
      const op = operations[req.method];
      if (!op) throw new Error(`Unknown method: ${req.method}`);
      const params = op.params.parse(req.params);
      await op.handle(params, sink);
    } catch (err) {
      sink.emitError(-32601, `${err}`);
    }
  };