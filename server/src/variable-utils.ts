/**
 * Pure helpers for Figma Variables value coercion, validation, and import planning.
 * Shared between schema validation tests and documented wire formats. The plugin
 * mirrors the same rules in `plugin/src/main/variable-utils.ts`.
 */

export type VariableResolvedType = "COLOR" | "FLOAT" | "STRING" | "BOOLEAN";

export type RgbaColor = { r: number; g: number; b: number; a: number };

export type VariableAliasValue = { type: "VARIABLE_ALIAS"; id: string };

/** Wire value accepted by write tools before coercion to Figma VariableValue. */
export type VariableValueInput =
  | string
  | number
  | boolean
  | RgbaColor
  | { type: "COLOR"; r: number; g: number; b: number; a?: number }
  | { type: "COLOR"; hex: string; a?: number }
  | VariableAliasValue;

export type CoercedVariableValue =
  | boolean
  | string
  | number
  | RgbaColor
  | VariableAliasValue;

export interface ExistingMode {
  modeId: string;
  name: string;
}

export interface ExistingVariable {
  id: string;
  name: string;
  resolvedType: VariableResolvedType;
}

export interface ExistingCollection {
  id: string;
  name: string;
  modes: ExistingMode[];
  variables: ExistingVariable[];
}

export interface ImportVariableSpec {
  name: string;
  resolvedType: VariableResolvedType;
  description?: string;
  scopes?: string[];
  valuesByMode: Record<string, VariableValueInput>;
  codeSyntax?: Partial<Record<"WEB" | "ANDROID" | "iOS", string>>;
  hiddenFromPublishing?: boolean;
}

export interface ImportCollectionSpec {
  name: string;
  /** Mode names to ensure exist. First name renames the default mode when creating. */
  modes?: string[];
  variables: ImportVariableSpec[];
  hiddenFromPublishing?: boolean;
}

export type ImportAction =
  | {
      kind: "create_collection";
      collectionName: string;
      modes: string[];
      hiddenFromPublishing?: boolean;
    }
  | {
      kind: "reuse_collection";
      collectionId: string;
      collectionName: string;
    }
  | {
      kind: "add_mode";
      collectionName: string;
      modeName: string;
    }
  | {
      kind: "create_variable";
      collectionName: string;
      variableName: string;
      resolvedType: VariableResolvedType;
    }
  | {
      kind: "update_variable";
      collectionName: string;
      variableId: string;
      variableName: string;
      resolvedType: VariableResolvedType;
    }
  | {
      kind: "set_value";
      collectionName: string;
      variableName: string;
      modeName: string;
      value: CoercedVariableValue;
    };

export interface ImportPlan {
  actions: ImportAction[];
  errors: string[];
}

/**
 * Parse a CSS hex color into Figma-style RGBA (channels 0–1).
 * Accepts #RGB, #RRGGBB, #RRGGBBAA (with or without leading #).
 */
export function hexToRgba(hex: string, alphaOverride?: number): RgbaColor {
  const normalized = hex.trim().replace(/^#/, "");
  if (![3, 6, 8].includes(normalized.length)) {
    throw new Error(
      `Invalid hex color: ${hex} (expected #RGB, #RRGGBB, or #RRGGBBAA)`
    );
  }

  let body = normalized;
  if (normalized.length === 3) {
    body = normalized
      .split("")
      .map((c) => `${c}${c}`)
      .join("");
  }

  if (body.length === 6) {
    if (!/^[0-9a-fA-F]{6}$/.test(body)) {
      throw new Error(`Invalid hex color: ${hex}`);
    }
    const a =
      alphaOverride !== undefined ? clamp01(alphaOverride) : 1;
    return {
      r: parseInt(body.slice(0, 2), 16) / 255,
      g: parseInt(body.slice(2, 4), 16) / 255,
      b: parseInt(body.slice(4, 6), 16) / 255,
      a,
    };
  }

  // 8-char RRGGBBAA
  if (!/^[0-9a-fA-F]{8}$/.test(body)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const aFromHex = parseInt(body.slice(6, 8), 16) / 255;
  return {
    r: parseInt(body.slice(0, 2), 16) / 255,
    g: parseInt(body.slice(2, 4), 16) / 255,
    b: parseInt(body.slice(4, 6), 16) / 255,
    a: alphaOverride !== undefined ? clamp01(alphaOverride) : aFromHex,
  };
}

/**
 * Coerce a wire value into a Figma-ready VariableValue for the given type.
 * Throws with a clear message on type mismatch.
 */
export function coerceVariableValue(
  resolvedType: VariableResolvedType,
  input: VariableValueInput
): CoercedVariableValue {
  if (isAlias(input)) {
    if (typeof input.id !== "string" || input.id.length === 0) {
      throw new Error("VARIABLE_ALIAS requires a non-empty id");
    }
    return { type: "VARIABLE_ALIAS", id: input.id };
  }

  switch (resolvedType) {
    case "COLOR":
      return coerceColor(input);
    case "FLOAT":
      if (typeof input !== "number" || Number.isNaN(input)) {
        throw new Error(
          `FLOAT variable value must be a number (got ${describe(input)})`
        );
      }
      return input;
    case "STRING":
      if (typeof input !== "string") {
        throw new Error(
          `STRING variable value must be a string (got ${describe(input)})`
        );
      }
      return input;
    case "BOOLEAN":
      if (typeof input !== "boolean") {
        throw new Error(
          `BOOLEAN variable value must be a boolean (got ${describe(input)})`
        );
      }
      return input;
    default: {
      const _exhaustive: never = resolvedType;
      throw new Error(`Unsupported resolvedType: ${_exhaustive}`);
    }
  }
}

/**
 * Validate that a value is acceptable for resolvedType without coercing colors
 * that are already RGB objects (used by schema pre-checks).
 */
export function validateValueForType(
  resolvedType: VariableResolvedType,
  input: unknown
): string | null {
  try {
    coerceVariableValue(
      resolvedType,
      input as VariableValueInput
    );
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Build an idempotent import plan: match collections/variables by name, ensure
 * modes exist, and queue creates/updates without deleting existing extras.
 */
export function planVariableImport(
  existing: ExistingCollection[],
  specs: ImportCollectionSpec[]
): ImportPlan {
  const actions: ImportAction[] = [];
  const errors: string[] = [];
  const byName = new Map(existing.map((c) => [c.name, c]));

  for (const spec of specs) {
    if (!spec.name || !spec.name.trim()) {
      errors.push("Collection name is required");
      continue;
    }

    const modeNames =
      spec.modes && spec.modes.length > 0 ? [...spec.modes] : ["Mode 1"];
    const seenModes = new Set<string>();
    for (const m of modeNames) {
      if (seenModes.has(m)) {
        errors.push(
          `Collection "${spec.name}" has duplicate mode name "${m}"`
        );
      }
      seenModes.add(m);
    }

    let collection = byName.get(spec.name);
    if (!collection) {
      actions.push({
        kind: "create_collection",
        collectionName: spec.name,
        modes: modeNames,
        hiddenFromPublishing: spec.hiddenFromPublishing,
      });
      // Synthetic entry so subsequent variable actions can reference it.
      collection = {
        id: `pending:${spec.name}`,
        name: spec.name,
        modes: modeNames.map((name, i) => ({
          modeId: `pending-mode:${spec.name}:${i}`,
          name,
        })),
        variables: [],
      };
      byName.set(spec.name, collection);
    } else {
      actions.push({
        kind: "reuse_collection",
        collectionId: collection.id,
        collectionName: collection.name,
      });

      for (const modeName of modeNames) {
        if (!collection.modes.some((m) => m.name === modeName)) {
          actions.push({
            kind: "add_mode",
            collectionName: collection.name,
            modeName,
          });
          collection.modes.push({
            modeId: `pending-mode:${collection.name}:${modeName}`,
            name: modeName,
          });
        }
      }
    }

    const varsByName = new Map(collection.variables.map((v) => [v.name, v]));

    for (const variable of spec.variables) {
      if (!variable.name || !variable.name.trim()) {
        errors.push(
          `Collection "${spec.name}" has a variable with an empty name`
        );
        continue;
      }

      const existingVar = varsByName.get(variable.name);
      if (existingVar) {
        if (existingVar.resolvedType !== variable.resolvedType) {
          errors.push(
            `Variable "${spec.name}/${variable.name}" exists as ${existingVar.resolvedType} but import specifies ${variable.resolvedType}`
          );
          continue;
        }
        actions.push({
          kind: "update_variable",
          collectionName: spec.name,
          variableId: existingVar.id,
          variableName: variable.name,
          resolvedType: variable.resolvedType,
        });
      } else {
        actions.push({
          kind: "create_variable",
          collectionName: spec.name,
          variableName: variable.name,
          resolvedType: variable.resolvedType,
        });
        varsByName.set(variable.name, {
          id: `pending-var:${spec.name}:${variable.name}`,
          name: variable.name,
          resolvedType: variable.resolvedType,
        });
      }

      for (const [modeName, rawValue] of Object.entries(
        variable.valuesByMode ?? {}
      )) {
        if (!modeNames.includes(modeName) && !collection.modes.some((m) => m.name === modeName)) {
          // Mode not listed on collection — still try if collection already has it,
          // otherwise error (import should declare modes).
          errors.push(
            `Variable "${spec.name}/${variable.name}" references unknown mode "${modeName}"`
          );
          continue;
        }
        try {
          const value = coerceVariableValue(variable.resolvedType, rawValue);
          actions.push({
            kind: "set_value",
            collectionName: spec.name,
            variableName: variable.name,
            modeName,
            value,
          });
        } catch (err) {
          errors.push(
            `Variable "${spec.name}/${variable.name}" mode "${modeName}": ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }
    }
  }

  return { actions, errors };
}

/**
 * Resolve a mode id from either modeId or modeName within a collection's modes.
 */
export function resolveModeId(
  modes: ExistingMode[],
  modeId?: string,
  modeName?: string
): string {
  if (modeId) {
    const byId = modes.find((m) => m.modeId === modeId);
    if (!byId) {
      throw new Error(`Mode not found: ${modeId}`);
    }
    return byId.modeId;
  }
  if (modeName) {
    const byName = modes.find((m) => m.name === modeName);
    if (!byName) {
      throw new Error(`Mode not found by name: ${modeName}`);
    }
    return byName.modeId;
  }
  throw new Error("modeId or modeName is required");
}

// --- internals ---

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function isAlias(input: unknown): input is VariableAliasValue {
  return (
    typeof input === "object" &&
    input !== null &&
    (input as VariableAliasValue).type === "VARIABLE_ALIAS"
  );
}

function coerceColor(input: VariableValueInput): RgbaColor {
  if (typeof input === "string") {
    return hexToRgba(input);
  }
  if (typeof input !== "object" || input === null) {
    throw new Error(
      `COLOR variable value must be a hex string or {r,g,b,a?} object (got ${describe(input)})`
    );
  }
  if ("hex" in input && typeof (input as { hex: unknown }).hex === "string") {
    const alpha =
      "a" in input && typeof (input as { a: unknown }).a === "number"
        ? (input as { a: number }).a
        : undefined;
    return hexToRgba((input as { hex: string }).hex, alpha);
  }
  if (
    "r" in input &&
    "g" in input &&
    "b" in input &&
    typeof (input as RgbaColor).r === "number" &&
    typeof (input as RgbaColor).g === "number" &&
    typeof (input as RgbaColor).b === "number"
  ) {
    const a =
      "a" in input && typeof (input as { a: unknown }).a === "number"
        ? clamp01((input as { a: number }).a)
        : 1;
    return {
      r: clamp01((input as RgbaColor).r),
      g: clamp01((input as RgbaColor).g),
      b: clamp01((input as RgbaColor).b),
      a,
    };
  }
  throw new Error(
    `COLOR variable value must be hex or {r,g,b,a?} (got ${describe(input)})`
  );
}

function describe(input: unknown): string {
  if (input === null) return "null";
  if (Array.isArray(input)) return "array";
  return typeof input;
}
