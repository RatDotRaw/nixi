import type { TurnEvent } from "dialogic";
import type z from "zod";

export type OperationEvent = { type: "error"; error: any } | TurnEvent;

export interface EventSink {
  emit(event: string, data: unknown): void;
  emitError(code: number, message: string): void;
}

export type Operation<S extends z.ZodType = z.ZodType> = {
  params: S;
  handle(arg: z.infer<S>, sink: EventSink): Promise<void>;
};

export type Operations<S extends z.ZodType = any> = Record<
  string,
  Operation<S>
>;
