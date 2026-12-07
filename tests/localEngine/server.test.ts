import { expect, test } from "vitest";
import { buildServerCommand, LocalEngineServer } from "../../src/localEngine/server";
import type { LocalEngineConfig } from "../../src/localEngine/server";
import type { PluginExecutor } from "../../src/localEngine/executor";

const config: LocalEngineConfig = {
  binaryPath: "/storage/emulated/0/Download/ACODE/bin/llama-server",
  modelPath: "/storage/emulated/0/Download/ACODE/models/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
  modelId: "llama-3.2-3b-instruct-q4_k_m",
  runtime: "android",
  contextTokens: 4096,
  threads: 4,
};

/** Fake Executor: records start commands, answers stop, never runs anything real. */
function fakeExecutor(hooks?: {
  onStart?: (command: string, alpine?: boolean) => void;
  exitAfterMs?: number;
}): { executor: PluginExecutor; started: Array<{ command: string; alpine?: boolean }> } {
  const started: Array<{ command: string; alpine?: boolean }> = [];
  const executor: PluginExecutor = {
    async start(command, onData, alpine) {
      started.push({ command, alpine });
      hooks?.onStart?.(command, alpine);
      if (hooks?.exitAfterMs !== undefined)
        setTimeout(() => onData("exit", "1"), hooks.exitAfterMs);
      return "proc-1";
    },
    async stop() {
      return undefined;
    },
    async listProcesses() {
      return [];
    },
  };
  return { executor, started };
}

test("buildServerCommand uses only long-standing llama-server flags", () => {
  expect(buildServerCommand(config)).toBe(
    "LD_LIBRARY_PATH='/storage/emulated/0/Download/ACODE/bin' '/storage/emulated/0/Download/ACODE/bin/llama-server' -m '/storage/emulated/0/Download/ACODE/models/Llama-3.2-3B-Instruct-Q4_K_M.gguf' -c 4096 --host 127.0.0.1 --port 8080 -t 4",
  );
});

test("buildServerCommand quotes paths with spaces and single quotes", () => {
  const command = buildServerCommand({
    ...config,
    binaryPath: "/x/llama's server",
    modelPath: "/x/my model.gguf",
  });
  expect(command).toContain(`'/x/llama'"'"'s server'`);
  expect(command).toContain("'/x/my model.gguf'");
});

test("start waits for /health, then reports running", async () => {
  const { executor, started } = fakeExecutor();
  let polls = 0;
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => {
      polls += 1;
      // 503 while loading, 200 when ready — like the real server.
      return { ok: polls >= 3 };
    },
    sleep: async () => undefined,
  });
  const snapshot = await server.start(config);
  expect(snapshot.status).toBe("running");
  expect(snapshot.configured).toBe(true);
  expect(snapshot.processId).toBe("proc-1");
  expect(started).toHaveLength(1);
  expect(started[0].alpine).toBe(false); // Bionic binary runs in the native shell
  expect(polls).toBe(3);
});

test("start is a no-op when the engine is already running (one engine, shared)", async () => {
  const { executor, started } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await server.start(config);
  const again = await server.start(config);
  expect(again.status).toBe("running");
  expect(started).toHaveLength(1);
});

test("start throws a plain error when no binary is configured", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await expect(server.start({ ...config, binaryPath: "" })).rejects.toThrow(
    /binary isn't installed/,
  );
});

test("start throws a plain error when the Alpine runtime is requested", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await expect(server.start({ ...config, runtime: "alpine" })).rejects.toThrow(
    /musl-static.*isn't built yet/,
  );
});

test("start throws a plain error when the model is not a .gguf", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await expect(server.start({ ...config, modelPath: "/x/model.bin" })).rejects.toThrow(/\.gguf/);
});

test("start fails cleanly when /health never answers", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: false }),
    sleep: async () => undefined,
    now: (() => {
      let t = 0;
      return () => (t += 30_000);
    })(),
  });
  await expect(server.start(config)).rejects.toThrow(/did not become ready/);
  expect(server.snapshot(config).status).toBe("failed");
});

test("an exit callback marks the server failed (never silently falls back)", async () => {
  const { executor } = fakeExecutor({ exitAfterMs: 0 });
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await server.start(config);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const snapshot = server.snapshot(config);
  expect(snapshot.status).toBe("failed");
  expect(snapshot.lastError).toMatch(/never falls back to cloud/);
});

test("stop ends the process and reports stopped", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => ({ ok: true }),
    sleep: async () => undefined,
  });
  await server.start(config);
  const stopped = await server.stop();
  expect(stopped.status).toBe("stopped");
  expect(stopped.processId).toBeUndefined();
});

test("healthCheck returns false when fetch throws", async () => {
  const { executor } = fakeExecutor();
  const server = new LocalEngineServer({
    executor,
    fetchImpl: async () => {
      throw new Error("network down");
    },
    sleep: async () => undefined,
  });
  expect(await server.healthCheck()).toBe(false);
});
