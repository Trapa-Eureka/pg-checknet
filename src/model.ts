import { readFileSync } from "node:fs";

export type Feature =
  | { type: "word"; value: string }
  | { type: "regex"; name: string; pattern: string };

export interface Layer {
  activation: "relu" | "linear";
  /** One row per neuron, one weight per input. */
  weights: number[][];
  bias: number[];
}

export interface Model {
  format: 1;
  name: string;
  features: Feature[];
  layers: Layer[];
  threshold: number;
}

const EDGE = "[^A-Za-z0-9_]";

/** ASCII-only word edges, so the result does not depend on the database locale. */
export function featurePattern(f: Feature): { pattern: string; ignoreCase: boolean } {
  return f.type === "word"
    ? { pattern: `(^|${EDGE})${f.value}($|${EDGE})`, ignoreCase: true }
    : { pattern: f.pattern, ignoreCase: false };
}

export function parseModel(input: unknown): Model {
  const fail = (why: string): never => {
    throw new Error(`Invalid model: ${why}`);
  };
  const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const m = input as Model;
  if (typeof m !== "object" || m === null) fail("not an object");
  if (m.format !== 1) fail("format must be 1");
  if (typeof m.name !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(m.name)) {
    fail("name may only use letters, digits, dot, dash and underscore");
  }
  if (!isNumber(m.threshold)) fail("threshold must be a number");
  if (!Array.isArray(m.features) || m.features.length === 0) fail("features is empty");
  for (const f of m.features) {
    if (f?.type === "word") {
      if (typeof f.value !== "string" || !/^[a-z0-9_]+$/.test(f.value)) {
        fail(`word ${JSON.stringify(f.value)} must be lowercase ASCII`);
      }
    } else if (f?.type === "regex") {
      if (typeof f.pattern !== "string" || f.pattern === "" || f.pattern.includes("\0")) {
        fail("regex pattern is empty or invalid");
      }
      new RegExp(f.pattern);
    } else {
      fail("unknown feature type");
    }
  }
  if (!Array.isArray(m.layers) || m.layers.length < 1 || m.layers.length > 2) {
    fail("only one output layer and at most one hidden layer are supported");
  }
  let inputs = m.features.length;
  m.layers.forEach((layer, i) => {
    const last = i === m.layers.length - 1;
    if (layer.activation !== (last ? "linear" : "relu")) {
      fail(`layer ${i} must use ${last ? "linear" : "relu"}`);
    }
    if (!Array.isArray(layer.weights) || !Array.isArray(layer.bias)) fail(`layer ${i} is incomplete`);
    if (layer.weights.length !== layer.bias.length || layer.weights.length === 0) {
      fail(`layer ${i} has mismatched weights and bias`);
    }
    for (const row of layer.weights) {
      if (!Array.isArray(row) || row.length !== inputs || !row.every(isNumber)) {
        fail(`layer ${i} needs ${inputs} finite weights per neuron`);
      }
    }
    if (!layer.bias.every(isNumber)) fail(`layer ${i} has a non-numeric bias`);
    inputs = layer.weights.length;
  });
  if (inputs !== 1) fail("the last layer must have exactly one output");
  return m;
}

/** Load a bundled model by name, or any model by file path. */
export function loadModel(nameOrPath: string): Model {
  const bundled = /^[a-z0-9-]+$/.test(nameOrPath);
  const source = bundled ? new URL(`../models/${nameOrPath}.json`, import.meta.url) : nameOrPath;
  let raw: string;
  try {
    raw = readFileSync(source, "utf8");
  } catch {
    throw new Error(`Cannot read model ${JSON.stringify(nameOrPath)}`);
  }
  return parseModel(JSON.parse(raw));
}

/** Score a text in JavaScript. At or above model.threshold means spam. */
export function score(model: Model, text: string, maxChars?: number): number {
  const input = maxChars === undefined ? text : Array.from(text).slice(0, maxChars).join("");
  let x = model.features.map((f): number => {
    const { pattern, ignoreCase } = featurePattern(f);
    return new RegExp(pattern, ignoreCase ? "i" : "").test(input) ? 1 : 0;
  });
  for (const layer of model.layers) {
    x = layer.weights.map((row, j) => {
      const z = row.reduce((sum, w, i) => sum + w * x[i]!, layer.bias[j]!);
      return layer.activation === "relu" ? Math.max(0, z) : z;
    });
  }
  return x[0]!;
}
