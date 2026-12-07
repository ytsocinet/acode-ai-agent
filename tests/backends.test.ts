import { expect, test } from "vitest";
import {
  BACKEND_IDS,
  BACKENDS,
  backendForProvider,
  hpEndpoint,
  HP_OLLAMA_MODELS,
  localEndpoint,
  localEngineEndpointDraft,
} from "../src/providers/backends.ts";
import { finalizeCustomEndpoint } from "../src/providers/customEndpoints.ts";
import { LOCAL_ENGINE_BASE_URL } from "../src/localEngine/constants.ts";

const hp = finalizeCustomEndpoint(
  { name: "HP Ollama", baseUrl: "http://100.71.192.20:11434/v1", models: "llama3.2:3b" },
  [],
);
const local = finalizeCustomEndpoint(
  { name: "Local GGUF", baseUrl: "http://127.0.0.1:8080/v1", models: "llama-3.2-3b" },
  [],
);
const lan = finalizeCustomEndpoint(
  { name: "Ollama", baseUrl: "http://192.168.1.10:11434/v1", models: "x" },
  [],
);

test("backend ids cover local, hp, and cloud", () => {
  expect([...BACKEND_IDS]).toEqual(["local", "hp", "cloud"]);
  expect(BACKENDS.map((item) => item.id)).toEqual(["local", "hp", "cloud"]);
  expect(BACKENDS.map((item) => item.label)).toEqual(["Local", "HP", "Cloud"]);
});

test("backendForProvider classifies loopback, HP, and built-ins", () => {
  expect(backendForProvider("hp-ollama", [hp])).toBe("hp");
  expect(backendForProvider("local-gguf", [local])).toBe("local");
  expect(backendForProvider("openrouter", [hp, local])).toBe("cloud");
  expect(backendForProvider("google", [])).toBe("cloud");
});

test("backendForProvider leaves unknown custom endpoints unclassified", () => {
  expect(backendForProvider("ollama", [lan])).toBeUndefined();
});

test("endpoint finders locate the HP and local endpoints", () => {
  expect(hpEndpoint([hp, local])?.id).toBe("hp-ollama");
  expect(localEndpoint([hp, local])?.id).toBe("local-gguf");
  expect(hpEndpoint([local])).toBeUndefined();
  expect(localEndpoint([hp])).toBeUndefined();
});

test("HP pre-filled models are the confirmed HP pulls", () => {
  expect(HP_OLLAMA_MODELS).toContain("llama3.2:3b");
  expect(HP_OLLAMA_MODELS).toContain("qwen2.5-coder:3b");
});

test("local engine endpoint draft is loopback, keyless, localCompat", () => {
  const draft = localEngineEndpointDraft("llama-3.2-3b-instruct-q4_k_m");
  expect(draft.baseUrl).toBe(LOCAL_ENGINE_BASE_URL);
  expect(draft.baseUrl).toBe("http://127.0.0.1:8080/v1");
  expect(draft.models).toEqual(["llama-3.2-3b-instruct-q4_k_m"]);
  expect(draft.localCompat).toBe(true);
  expect(draft.fetchModels).toBe(true);
  // Finalizing it allocates the stable local-engine id and classifies as local.
  const endpoint = finalizeCustomEndpoint(draft, []);
  expect(endpoint.id).toBe("local-engine");
  expect(backendForProvider(endpoint.id, [endpoint])).toBe("local");
  expect(localEndpoint([endpoint])?.id).toBe("local-engine");
});
