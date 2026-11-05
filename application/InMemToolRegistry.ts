import fs from 'node:fs';
import type { Tool, ToolRegistry, ToolResult } from "dialogic";

/** Entry in a tool manifest linking a tool name to its module path. */
interface ManifestEntry {
  toolName: string;
  module: string;
}

/** Manifest file describing available tools and their module locations. */
interface Manifest {
  tools: ManifestEntry[];
}

/** In-memory tool registry that loads tool definitions from a manifest file. */
export class InMemToolRegistry implements ToolRegistry {
  /** Map of tool name to Tool instance. */
  private tools: Map<string, Tool> = new Map();

  /** @param manifestPath - Path to the JSON manifest file listing available tools. */
  constructor(private manifestPath: string) {}

  /** Look up a tool by name. Returns undefined if not found. */
  getTool(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  /** Return all registered tools. */
  listTools(): Tool[] {
    return Array.from(this.tools.values());
  }

  /** Register a tool by name. */
  registerTool(tool: Tool): void {
    console.info(`[InMemToolRegistry] registering tool '${tool.name}'`)
    this.tools.set(tool.name, tool);
  }

  /** Remove a tool from the registry by name. */
  unregisterTool(name: string): void {
    console.info(`[InMemToolRegistry] Unregistering tool '${name}'`)
    this.tools.delete(name);
  }

  /** Execute a tool by name with the given parameters and call ID. */
  async executeTool(callId: string, name: string, parameters: Record<string, unknown>): Promise<ToolResult> {
    if (typeof callId !== 'string') throw new Error("callId was not set. Find out why and fix it.");
    const tool = this.tools.get(name);
    if (!tool) return { callId, result: "", error: `Tool '${name}' not found` }

    try {
      console.info(`[InMemToolRegistry] Calling '${tool.name}' with id '${callId}'`)
      const response = await tool.handler(callId, parameters)
      const result = typeof response === "string" ? response : response.result;
      const error = typeof response === "string" ? undefined : response.error;
      const newTurn = typeof response !== "string" ? response.newTurn : undefined;

      const toolResult: ToolResult = {
        callId, 
        result, 
        error,
        newTurn
      }
      console.info(`[InMemToolRegistry] Tool Result for '${tool.name}': ${JSON.stringify(toolResult)}`)
      return toolResult;
    } catch (e) {
      console.error(`[InMemToolRegistry] Tool ${name} error:`, (e as Error).message);
      return { callId, result: "", error: (e as Error).message };
    }
  }
  
  /** Reload all tools from the manifest file, clearing previously registered tools. */
  async reload(): Promise<void> {
    this.tools.clear();

    try {
      const manifestContent: string = fs.readFileSync(this.manifestPath, "utf8");
      const manifest: Manifest = JSON.parse(manifestContent);
      const baseDir = this.manifestPath.replace(/[^/]*$/, "");

      for (const entry of manifest.tools) {
        const modulePath = baseDir + entry.module;
        const absolutePath = `file://${process.cwd()}/${modulePath.replace(/^\.\//, "")}`;
        const loaded = await import(absolutePath);
        const tool = loaded[entry.toolName] as Tool | undefined;
        if (tool) {
          this.tools.set(tool.name, tool);
        }
      }
    } catch (e) {
      console.error(`Failed to load tools: ${(e as Error).message}`);
    }

    console.log(`[InMemToolRegistry]: loaded ${this.tools.size} tools`);
  }
}
