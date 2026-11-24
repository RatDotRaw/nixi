import type { SessionRunner } from "../nixi/SessionRunner";
import type { Method, MethodMap, RpcRequest } from "../types/rpc.types";

export class TaskRouter {
    constructor(private sessionRunner: SessionRunner) {}

    route(task: RpcRequest) {
        switch (task.method) {
            case "chat.send":
                // TODO: find the correct participant
                this.sessionRunner.runAct(task.params.sessionId)
                break;
        }
    }
}

