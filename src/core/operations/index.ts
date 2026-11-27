import type { ToolRegistry } from "dialogic";
import type { SessionManager } from "../SessionManager";
import type { SessionRunner } from "../SessionRunner";
import type { Operations } from "./types";
import { createChatOperations } from "./chat";

export const mergeOperations = (...groups: Operations[]): Operations => {
    const merged: Operations = {};
    for (const group of groups) {
        for (const [name, op] of Object.entries(group)) {
            if (name in merged) throw new Error(`Duplicate operation: ${name}`);
            merged[name] = op;
        }
    }
    return merged;
};
