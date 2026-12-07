// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore } from "../src/core/settings.ts";
import { HP_OLLAMA_BASE_URL } from "../src/providers/customEndpoints.ts";

const STORAGE_KEY = "akode.agent-swarm.settings.v1";

afterEach(() => {
  localStorage.clear();
});

function storeWithStoredSettings(record: Record<string, unknown>): SettingsStore {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  return new SettingsStore();
}

test("fresh install seeds the HP Ollama endpoint", () => {
  const store = new SettingsStore();
  expect(store.value.customEndpoints).toHaveLength(1);
  const [endpoint] = store.value.customEndpoints;
  expect(endpoint.id).toBe("hp-ollama");
  expect(endpoint.name).toBe("HP Ollama");
  expect(endpoint.baseUrl).toBe(HP_OLLAMA_BASE_URL);
  expect(endpoint.localCompat).toBe(true);
  expect(endpoint.models).toEqual(["llama3.2:3b", "qwen2.5-coder:3b"]);
  expect(store.value.customEndpoints).toEqual(DEFAULT_SETTINGS.customEndpoints);
});

test("stored settings without an endpoints key get the HP seed (pre-endpoint upgrade)", () => {
  const store = storeWithStoredSettings({ providerId: "openrouter", modelId: "x" });
  expect(store.value.providerId).toBe("openrouter");
  expect(store.value.customEndpoints).toHaveLength(1);
  expect(store.value.customEndpoints[0].id).toBe("hp-ollama");
});

test("a stored empty endpoint list is never re-seeded (user cleared them)", () => {
  const store = storeWithStoredSettings({ customEndpoints: [] });
  expect(store.value.customEndpoints).toEqual([]);
});

test("a stored list of other endpoints is never injected into", () => {
  const store = storeWithStoredSettings({
    customEndpoints: [
      {
        id: "my-server",
        name: "My Server",
        baseUrl: "http://192.168.1.10:8080/v1",
        models: ["local-model"],
      },
    ],
  });
  expect(store.value.customEndpoints).toHaveLength(1);
  expect(store.value.customEndpoints[0].id).toBe("my-server");
});

test("a stored HP endpoint is not duplicated by the seed", () => {
  const store = storeWithStoredSettings({
    customEndpoints: [
      {
        id: "hp-ollama",
        name: "HP Ollama",
        baseUrl: HP_OLLAMA_BASE_URL,
        models: ["llama3.2:3b"],
      },
    ],
  });
  expect(store.value.customEndpoints).toHaveLength(1);
  expect(store.value.customEndpoints[0].id).toBe("hp-ollama");
});

test("updating other settings keeps the seeded HP endpoint", () => {
  const store = new SettingsStore();
  const next = store.update({ permissionMode: "allow-edits" });
  expect(next.customEndpoints).toHaveLength(1);
  expect(next.customEndpoints[0].id).toBe("hp-ollama");
  expect(next.permissionMode).toBe("allow-edits");
});
