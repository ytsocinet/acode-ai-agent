/**
 * Thin typed wrapper over Acode's global Executor — the same bridge the
 * agent's `bash` tool uses (see src/tools/terminalShell.ts) and the same
 * pattern the OpenCode plugin uses to run `opencode serve`.
 *
 * Two modes: alpine=true runs inside Acode's Alpine Linux shell (musl
 * binaries); alpine=false runs in the native Android shell (Bionic
 * binaries, e.g. an NDK-built llama-server). Long-lived servers are
 * started once and kept by id; one-shot commands use runExecutorCommand.
 */

export type ExecutorDataCallback = (type: string, data: string) => void;

export type PluginExecutor = {
  start(command: string, onData: ExecutorDataCallback, alpine?: boolean): Promise<string>;
  stop(uuid: string): Promise<unknown>;
  listProcesses?(): Promise<Array<{ id?: string }>>;
  stopService?(): Promise<unknown>;
};

/** The global Executor, if the plugin is running inside Acode. Undefined on desktop/web. */
export function getPluginExecutor(): PluginExecutor | undefined {
  const value = (globalThis as typeof globalThis & { Executor?: PluginExecutor }).Executor;
  return value && typeof value.start === "function" && typeof value.stop === "function"
    ? value
    : undefined;
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export type ExecutorCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

/**
 * Run one command to completion and collect its output. The Executor
 * delivers one line per callback (without its newline) and an "exit"
 * callback with the exit code. Rejects on spawn failure or timeout.
 */
export async function runExecutorCommand(
  executor: PluginExecutor,
  command: string,
  options?: { alpine?: boolean; timeoutMs?: number },
): Promise<ExecutorCommandResult> {
  const timeoutMs = options?.timeoutMs ?? 120_000;
  return new Promise<ExecutorCommandResult>((resolve, reject) => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let settled = false;
    let uuid: string | undefined;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (uuid) void executor.stop(uuid).catch(() => undefined);
      reject(new Error(`Command timed out after ${timeoutMs / 1000}s: ${command.slice(0, 120)}`));
    }, timeoutMs);
    const finish = (exitCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stdout: stdout.join("\n"), stderr: stderr.join("\n") });
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    void executor
      .start(
        command,
        (type, data) => {
          if (settled) return;
          if (type === "exit") finish(Number.parseInt(String(data), 10) || 0);
          else if (type === "stdout" || type === "unknown") stdout.push(String(data));
          else if (type === "stderr") stderr.push(String(data));
        },
        options?.alpine ?? true,
      )
      .then(
        (id) => {
          uuid = id;
        },
        (error) => fail(error),
      );
  });
}
