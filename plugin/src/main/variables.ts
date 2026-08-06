/**
 * Figma Variables write handlers (collections, modes, variables, bindings, import).
 * Prefers async Plugin APIs where available (getLocalVariableCollectionsAsync, etc.).
 */

import {
  coerceVariableValue,
  planVariableImport,
  resolveModeId,
  type CoercedVariableValue,
  type ExistingCollection,
  type ImportCollectionSpec,
  type VariableResolvedType,
  type VariableValueInput,
} from "./variable-utils";

export type VariableRequestType =
  | "upsert_variable_collection"
  | "delete_variable_collection"
  | "add_variable_mode"
  | "rename_variable_mode"
  | "remove_variable_mode"
  | "upsert_variable"
  | "set_variable_values"
  | "delete_variable"
  | "bind_variable"
  | "unbind_variable"
  | "import_variables";

const NODE_BINDABLE_FIELDS = new Set([
  "height",
  "width",
  "characters",
  "itemSpacing",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "paddingBottom",
  "visible",
  "cornerRadius",
  "topLeftRadius",
  "topRightRadius",
  "bottomLeftRadius",
  "bottomRightRadius",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "counterAxisSpacing",
  "strokeWeight",
  "strokeTopWeight",
  "strokeRightWeight",
  "strokeBottomWeight",
  "strokeLeftWeight",
  "opacity",
  "gridRowGap",
  "gridColumnGap",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paragraphSpacing",
  "paragraphIndent",
]);

const PAINT_BINDABLE_FIELDS = new Set(["fills", "strokes"]);

type Params = Record<string, unknown>;

const serializeVariableValue = (value: VariableValue): unknown => {
  if (typeof value === "object" && value !== null) {
    if ("type" in value && value.type === "VARIABLE_ALIAS") {
      return { type: "VARIABLE_ALIAS", id: value.id };
    }
    if ("r" in value && "g" in value && "b" in value) {
      const color = value as RGBA;
      return {
        type: "COLOR",
        r: color.r,
        g: color.g,
        b: color.b,
        a: "a" in color ? color.a : 1,
      };
    }
  }
  return value;
};

const summarizeVariable = (variable: Variable) => ({
  id: variable.id,
  name: variable.name,
  resolvedType: variable.resolvedType,
  variableCollectionId: variable.variableCollectionId,
  description: variable.description,
  hiddenFromPublishing: variable.hiddenFromPublishing,
  scopes: variable.scopes,
  codeSyntax: variable.codeSyntax,
  valuesByMode: Object.fromEntries(
    Object.entries(variable.valuesByMode).map(([modeId, value]) => [
      modeId,
      serializeVariableValue(value),
    ])
  ),
});

const summarizeCollection = (collection: VariableCollection) => ({
  id: collection.id,
  name: collection.name,
  hiddenFromPublishing: collection.hiddenFromPublishing,
  defaultModeId: collection.defaultModeId,
  modes: collection.modes.map((m) => ({
    modeId: m.modeId,
    name: m.name,
  })),
  variableIds: [...collection.variableIds],
});

const getCollectionById = async (
  collectionId: string
): Promise<VariableCollection> => {
  const collection =
    await figma.variables.getVariableCollectionByIdAsync(collectionId);
  if (!collection) {
    throw new Error(`Variable collection not found: ${collectionId}`);
  }
  if (collection.remote) {
    throw new Error(
      `Cannot modify remote variable collection: ${collectionId}`
    );
  }
  return collection;
};

const getVariableById = async (variableId: string): Promise<Variable> => {
  const variable = await figma.variables.getVariableByIdAsync(variableId);
  if (!variable) {
    throw new Error(`Variable not found: ${variableId}`);
  }
  if (variable.remote) {
    throw new Error(`Cannot modify remote variable: ${variableId}`);
  }
  return variable;
};

const findLocalCollectionByName = async (
  name: string
): Promise<VariableCollection | null> => {
  const collections =
    await figma.variables.getLocalVariableCollectionsAsync();
  return collections.find((c) => c.name === name) ?? null;
};

const toFigmaValue = (
  resolvedType: VariableResolvedType,
  input: VariableValueInput
): VariableValue => {
  const coerced = coerceVariableValue(resolvedType, input);
  return coerced as VariableValue;
};

const applyVariableMetadata = (
  variable: Variable,
  params: {
    description?: unknown;
    scopes?: unknown;
    hiddenFromPublishing?: unknown;
    codeSyntax?: unknown;
  }
): void => {
  if (typeof params.description === "string") {
    variable.description = params.description;
  }
  if (Array.isArray(params.scopes)) {
    variable.scopes = params.scopes as VariableScope[];
  }
  if (typeof params.hiddenFromPublishing === "boolean") {
    variable.hiddenFromPublishing = params.hiddenFromPublishing;
  }
  if (params.codeSyntax && typeof params.codeSyntax === "object") {
    const syntax = params.codeSyntax as Record<string, unknown>;
    for (const platform of ["WEB", "ANDROID", "iOS"] as const) {
      const value = syntax[platform];
      if (typeof value === "string") {
        variable.setVariableCodeSyntax(platform, value);
      }
    }
  }
};

const setValuesByModeMap = (
  variable: Variable,
  collection: VariableCollection,
  valuesByMode: Record<string, unknown>
): void => {
  for (const [key, raw] of Object.entries(valuesByMode)) {
    // Keys may be modeId or modeName.
    let modeId = key;
    if (!collection.modes.some((m) => m.modeId === key)) {
      const byName = collection.modes.find((m) => m.name === key);
      if (!byName) {
        throw new Error(
          `Mode "${key}" not found on collection "${collection.name}"`
        );
      }
      modeId = byName.modeId;
    }
    const value = toFigmaValue(
      variable.resolvedType as VariableResolvedType,
      raw as VariableValueInput
    );
    variable.setValueForMode(modeId, value);
  }
};

const snapshotCollections = async (): Promise<ExistingCollection[]> => {
  const collections =
    await figma.variables.getLocalVariableCollectionsAsync();
  return Promise.all(
    collections.map(async (collection) => {
      const variables = await Promise.all(
        collection.variableIds.map((id) =>
          figma.variables.getVariableByIdAsync(id)
        )
      );
      return {
        id: collection.id,
        name: collection.name,
        modes: collection.modes.map((m) => ({
          modeId: m.modeId,
          name: m.name,
        })),
        variables: variables
          .filter((v): v is Variable => v !== null)
          .map((v) => ({
            id: v.id,
            name: v.name,
            resolvedType: v.resolvedType as VariableResolvedType,
          })),
      };
    })
  );
};

const isSceneNode = (node: BaseNode | null): node is SceneNode =>
  node !== null && node.type !== "DOCUMENT" && node.type !== "PAGE";

const getSceneNodeById = async (nodeId: string): Promise<SceneNode> => {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!isSceneNode(node)) {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return node;
};

const bindPaintField = (
  node: SceneNode,
  field: "fills" | "strokes",
  variable: Variable | null,
  paintIndex: number
): { paintIndex: number; bound: boolean } => {
  if (field === "fills") {
    if (!("fills" in node)) {
      throw new Error(`Node does not support fills: ${node.id}`);
    }
    const fills = [
      ...((node as GeometryMixin).fills as ReadonlyArray<Paint>),
    ];
    if (paintIndex < 0 || paintIndex >= fills.length) {
      throw new Error(
        `fills paintIndex ${paintIndex} out of range (length ${fills.length})`
      );
    }
    const paint = fills[paintIndex];
    if (paint.type !== "SOLID") {
      throw new Error(
        `fills[${paintIndex}] is ${paint.type}; only SOLID paints can bind color variables`
      );
    }
    fills[paintIndex] = figma.variables.setBoundVariableForPaint(
      paint,
      "color",
      variable
    );
    (node as GeometryMixin & { fills: Paint[] }).fills = fills;
    return { paintIndex, bound: variable !== null };
  }

  if (!("strokes" in node)) {
    throw new Error(`Node does not support strokes: ${node.id}`);
  }
  const strokes = [
    ...((node as GeometryMixin).strokes as ReadonlyArray<Paint>),
  ];
  if (paintIndex < 0 || paintIndex >= strokes.length) {
    throw new Error(
      `strokes paintIndex ${paintIndex} out of range (length ${strokes.length})`
    );
  }
  const paint = strokes[paintIndex];
  if (paint.type !== "SOLID") {
    throw new Error(
      `strokes[${paintIndex}] is ${paint.type}; only SOLID paints can bind color variables`
    );
  }
  strokes[paintIndex] = figma.variables.setBoundVariableForPaint(
    paint,
    "color",
    variable
  );
  (node as GeometryMixin & { strokes: Paint[] }).strokes = strokes;
  return { paintIndex, bound: variable !== null };
};

/**
 * Dispatch a variable write request. Returns response data (not the envelope).
 */
export async function handleVariableRequest(
  type: VariableRequestType,
  params: Params = {}
): Promise<unknown> {
  switch (type) {
    case "upsert_variable_collection":
      return upsertVariableCollection(params);
    case "delete_variable_collection":
      return deleteVariableCollection(params);
    case "add_variable_mode":
      return addVariableMode(params);
    case "rename_variable_mode":
      return renameVariableMode(params);
    case "remove_variable_mode":
      return removeVariableMode(params);
    case "upsert_variable":
      return upsertVariable(params);
    case "set_variable_values":
      return setVariableValues(params);
    case "delete_variable":
      return deleteVariable(params);
    case "bind_variable":
      return bindVariable(params);
    case "unbind_variable":
      return unbindVariable(params);
    case "import_variables":
      return importVariables(params);
    default: {
      const _exhaustive: never = type;
      throw new Error(`Unknown variable request: ${_exhaustive}`);
    }
  }
}

async function upsertVariableCollection(params: Params) {
  const name = typeof params.name === "string" ? params.name : undefined;
  const collectionId =
    typeof params.collectionId === "string" ? params.collectionId : undefined;
  const renameTo =
    typeof params.renameTo === "string" ? params.renameTo : undefined;

  let collection: VariableCollection | null = null;
  let created = false;

  if (collectionId) {
    collection = await getCollectionById(collectionId);
  } else if (name) {
    collection = await findLocalCollectionByName(name);
  } else {
    throw new Error("name or collectionId is required");
  }

  if (!collection) {
    if (!name) {
      throw new Error("name is required when creating a collection");
    }
    collection = figma.variables.createVariableCollection(name);
    created = true;
  }

  if (renameTo) {
    collection.name = renameTo;
  } else if (name && collection.name !== name && collectionId) {
    // When targeting by id, optional name renames the collection.
    collection.name = name;
  }

  if (typeof params.hiddenFromPublishing === "boolean") {
    collection.hiddenFromPublishing = params.hiddenFromPublishing;
  }

  const ensuredModes: Array<{ modeId: string; name: string; created: boolean }> =
    [];

  if (Array.isArray(params.modes)) {
    const modeNames = params.modes.filter(
      (m): m is string => typeof m === "string" && m.length > 0
    );
    for (let i = 0; i < modeNames.length; i++) {
      const modeName = modeNames[i];
      const existing = collection.modes.find((m) => m.name === modeName);
      if (existing) {
        ensuredModes.push({
          modeId: existing.modeId,
          name: existing.name,
          created: false,
        });
        continue;
      }
      if (created && i === 0) {
        // New collections start with one default mode — rename it.
        const defaultMode = collection.modes[0];
        collection.renameMode(defaultMode.modeId, modeName);
        ensuredModes.push({
          modeId: defaultMode.modeId,
          name: modeName,
          created: false,
        });
      } else {
        const modeId = collection.addMode(modeName);
        ensuredModes.push({ modeId, name: modeName, created: true });
      }
    }
  }

  return {
    created,
    collection: summarizeCollection(collection),
    ensuredModes,
  };
}

async function deleteVariableCollection(params: Params) {
  if (params.confirm !== true) {
    throw new Error("delete_variable_collection requires confirm: true");
  }
  const collectionId = params.collectionId;
  if (typeof collectionId !== "string") {
    throw new Error("collectionId is required");
  }
  const collection = await getCollectionById(collectionId);
  const summary = summarizeCollection(collection);
  collection.remove();
  return { deleted: true, collection: summary };
}

async function addVariableMode(params: Params) {
  const collectionId = params.collectionId;
  const name = params.name;
  if (typeof collectionId !== "string") {
    throw new Error("collectionId is required");
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  const collection = await getCollectionById(collectionId);
  if (collection.modes.some((m) => m.name === name)) {
    const existing = collection.modes.find((m) => m.name === name)!;
    return {
      created: false,
      modeId: existing.modeId,
      name: existing.name,
      collection: summarizeCollection(collection),
    };
  }
  const modeId = collection.addMode(name);
  return {
    created: true,
    modeId,
    name,
    collection: summarizeCollection(collection),
  };
}

async function renameVariableMode(params: Params) {
  const collectionId = params.collectionId;
  const modeId = params.modeId;
  const name = params.name;
  if (typeof collectionId !== "string") {
    throw new Error("collectionId is required");
  }
  if (typeof modeId !== "string") {
    throw new Error("modeId is required");
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  const collection = await getCollectionById(collectionId);
  if (!collection.modes.some((m) => m.modeId === modeId)) {
    throw new Error(`Mode not found: ${modeId}`);
  }
  collection.renameMode(modeId, name);
  return {
    modeId,
    name,
    collection: summarizeCollection(collection),
  };
}

async function removeVariableMode(params: Params) {
  if (params.confirm !== true) {
    throw new Error("remove_variable_mode requires confirm: true");
  }
  const collectionId = params.collectionId;
  const modeId = params.modeId;
  if (typeof collectionId !== "string") {
    throw new Error("collectionId is required");
  }
  if (typeof modeId !== "string") {
    throw new Error("modeId is required");
  }
  const collection = await getCollectionById(collectionId);
  if (!collection.modes.some((m) => m.modeId === modeId)) {
    throw new Error(`Mode not found: ${modeId}`);
  }
  if (collection.modes.length <= 1) {
    throw new Error("Cannot remove the last mode of a collection");
  }
  const removed = collection.modes.find((m) => m.modeId === modeId)!;
  collection.removeMode(modeId);
  return {
    removed: { modeId: removed.modeId, name: removed.name },
    collection: summarizeCollection(collection),
  };
}

async function upsertVariable(params: Params) {
  const variableId =
    typeof params.variableId === "string" ? params.variableId : undefined;
  const name = typeof params.name === "string" ? params.name : undefined;
  const collectionId =
    typeof params.collectionId === "string" ? params.collectionId : undefined;
  const resolvedType = params.resolvedType as VariableResolvedType | undefined;

  let variable: Variable;
  let collection: VariableCollection;
  let created = false;

  if (variableId) {
    variable = await getVariableById(variableId);
    collection = await getCollectionById(variable.variableCollectionId);
    if (name) {
      variable.name = name;
    }
  } else {
    if (!name) {
      throw new Error("name is required when creating a variable");
    }
    if (!collectionId) {
      throw new Error("collectionId is required when creating a variable");
    }
    if (
      resolvedType !== "COLOR" &&
      resolvedType !== "FLOAT" &&
      resolvedType !== "STRING" &&
      resolvedType !== "BOOLEAN"
    ) {
      throw new Error(
        "resolvedType must be COLOR, FLOAT, STRING, or BOOLEAN when creating a variable"
      );
    }
    collection = await getCollectionById(collectionId);

    // Upsert by name within collection when variableId not provided.
    const existingVars = await Promise.all(
      collection.variableIds.map((id) =>
        figma.variables.getVariableByIdAsync(id)
      )
    );
    const match = existingVars.find((v) => v && v.name === name);
    if (match) {
      if (match.resolvedType !== resolvedType) {
        throw new Error(
          `Variable "${name}" already exists as ${match.resolvedType}; cannot change type to ${resolvedType}`
        );
      }
      variable = match;
    } else {
      variable = figma.variables.createVariable(name, collection, resolvedType);
      created = true;
    }
  }

  applyVariableMetadata(variable, params);

  if (
    params.valuesByMode &&
    typeof params.valuesByMode === "object" &&
    !Array.isArray(params.valuesByMode)
  ) {
    setValuesByModeMap(
      variable,
      collection,
      params.valuesByMode as Record<string, unknown>
    );
  }

  return {
    created,
    variable: summarizeVariable(variable),
    collection: {
      id: collection.id,
      name: collection.name,
      modes: collection.modes.map((m) => ({
        modeId: m.modeId,
        name: m.name,
      })),
    },
  };
}

async function setVariableValues(params: Params) {
  const variableId = params.variableId;
  if (typeof variableId !== "string") {
    throw new Error("variableId is required");
  }
  const values = params.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error("values must be a non-empty array");
  }

  const variable = await getVariableById(variableId);
  const collection = await getCollectionById(variable.variableCollectionId);
  const updated: Array<{ modeId: string; modeName: string; value: unknown }> =
    [];

  for (const entry of values) {
    if (!entry || typeof entry !== "object") {
      throw new Error("Each values entry must be an object");
    }
    const row = entry as Record<string, unknown>;
    const modeId = resolveModeId(
      collection.modes,
      typeof row.modeId === "string" ? row.modeId : undefined,
      typeof row.modeName === "string" ? row.modeName : undefined
    );
    const mode = collection.modes.find((m) => m.modeId === modeId)!;
    if (!("value" in row)) {
      throw new Error(`value is required for mode ${mode.name}`);
    }
    const value = toFigmaValue(
      variable.resolvedType as VariableResolvedType,
      row.value as VariableValueInput
    );
    variable.setValueForMode(modeId, value);
    updated.push({
      modeId,
      modeName: mode.name,
      value: serializeVariableValue(value),
    });
  }

  return {
    variable: summarizeVariable(variable),
    updated,
  };
}

async function deleteVariable(params: Params) {
  if (params.confirm !== true) {
    throw new Error("delete_variable requires confirm: true");
  }
  const variableId = params.variableId;
  if (typeof variableId !== "string") {
    throw new Error("variableId is required");
  }
  const variable = await getVariableById(variableId);
  const summary = summarizeVariable(variable);
  variable.remove();
  return { deleted: true, variable: summary };
}

async function bindVariable(params: Params) {
  const nodeId = params.nodeId;
  const field = params.field;
  const variableId = params.variableId;
  const paintIndex =
    typeof params.paintIndex === "number" ? params.paintIndex : 0;

  if (typeof nodeId !== "string") {
    throw new Error("nodeId is required");
  }
  if (typeof field !== "string") {
    throw new Error("field is required");
  }
  if (typeof variableId !== "string") {
    throw new Error("variableId is required");
  }

  const node = await getSceneNodeById(nodeId);
  const variable = await getVariableById(variableId);

  if (PAINT_BINDABLE_FIELDS.has(field)) {
    if (variable.resolvedType !== "COLOR") {
      throw new Error(
        `Binding to ${field} requires a COLOR variable (got ${variable.resolvedType})`
      );
    }
    const result = bindPaintField(
      node,
      field as "fills" | "strokes",
      variable,
      paintIndex
    );
    return {
      nodeId: node.id,
      field,
      variableId: variable.id,
      ...result,
    };
  }

  if (!NODE_BINDABLE_FIELDS.has(field)) {
    throw new Error(
      `Unsupported bind field "${field}". Use a VariableBindableNodeField / text field, or fills/strokes.`
    );
  }

  if (typeof (node as SceneNode).setBoundVariable !== "function") {
    throw new Error(`Node does not support setBoundVariable: ${node.id}`);
  }

  (
    node as SceneNode & {
      setBoundVariable: (
        f: VariableBindableNodeField | VariableBindableTextField,
        v: Variable | null
      ) => void;
    }
  ).setBoundVariable(
    field as VariableBindableNodeField | VariableBindableTextField,
    variable
  );

  return {
    nodeId: node.id,
    field,
    variableId: variable.id,
    bound: true,
  };
}

async function unbindVariable(params: Params) {
  const nodeId = params.nodeId;
  const field = params.field;
  const paintIndex =
    typeof params.paintIndex === "number" ? params.paintIndex : 0;

  if (typeof nodeId !== "string") {
    throw new Error("nodeId is required");
  }
  if (typeof field !== "string") {
    throw new Error("field is required");
  }

  const node = await getSceneNodeById(nodeId);

  if (PAINT_BINDABLE_FIELDS.has(field)) {
    const result = bindPaintField(
      node,
      field as "fills" | "strokes",
      null,
      paintIndex
    );
    return {
      nodeId: node.id,
      field,
      ...result,
      bound: false,
    };
  }

  if (!NODE_BINDABLE_FIELDS.has(field)) {
    throw new Error(
      `Unsupported unbind field "${field}". Use a VariableBindableNodeField / text field, or fills/strokes.`
    );
  }

  (
    node as SceneNode & {
      setBoundVariable: (
        f: VariableBindableNodeField | VariableBindableTextField,
        v: Variable | null
      ) => void;
    }
  ).setBoundVariable(
    field as VariableBindableNodeField | VariableBindableTextField,
    null
  );

  return {
    nodeId: node.id,
    field,
    bound: false,
  };
}

async function importVariables(params: Params) {
  const collections = params.collections;
  if (!Array.isArray(collections) || collections.length === 0) {
    throw new Error("collections must be a non-empty array");
  }
  const dryRun = params.dryRun === true;
  const specs = collections as ImportCollectionSpec[];

  const existing = await snapshotCollections();
  const plan = planVariableImport(existing, specs);

  if (plan.errors.length > 0) {
    throw new Error(
      `import_variables validation failed:\n- ${plan.errors.join("\n- ")}`
    );
  }

  if (dryRun) {
    return {
      dryRun: true,
      plan: plan.actions,
      collections: existing,
    };
  }

  // Execute import by walking specs (idempotent against live state).
  const resultCollections: unknown[] = [];
  const createdVariables: string[] = [];
  const updatedVariables: string[] = [];
  const createdCollections: string[] = [];

  for (const spec of specs) {
    let collection = await findLocalCollectionByName(spec.name);
    if (!collection) {
      collection = figma.variables.createVariableCollection(spec.name);
      createdCollections.push(collection.id);
      const modeNames =
        spec.modes && spec.modes.length > 0 ? spec.modes : ["Mode 1"];
      // Rename default mode to first requested name.
      collection.renameMode(collection.modes[0].modeId, modeNames[0]);
      for (let i = 1; i < modeNames.length; i++) {
        collection.addMode(modeNames[i]);
      }
    } else {
      const modeNames = spec.modes ?? [];
      for (const modeName of modeNames) {
        if (!collection.modes.some((m) => m.name === modeName)) {
          collection.addMode(modeName);
        }
      }
    }

    if (typeof spec.hiddenFromPublishing === "boolean") {
      collection.hiddenFromPublishing = spec.hiddenFromPublishing;
    }

    // Refresh collection after mode changes.
    collection = await getCollectionById(collection.id);

    const existingVars = await Promise.all(
      collection.variableIds.map((id) =>
        figma.variables.getVariableByIdAsync(id)
      )
    );
    const byName = new Map(
      existingVars
        .filter((v): v is Variable => v !== null)
        .map((v) => [v.name, v])
    );

    const importedVars: unknown[] = [];

    for (const vSpec of spec.variables) {
      let variable = byName.get(vSpec.name);
      let created = false;
      if (!variable) {
        variable = figma.variables.createVariable(
          vSpec.name,
          collection,
          vSpec.resolvedType
        );
        created = true;
        createdVariables.push(variable.id);
        byName.set(vSpec.name, variable);
      } else {
        if (variable.resolvedType !== vSpec.resolvedType) {
          throw new Error(
            `Variable "${spec.name}/${vSpec.name}" exists as ${variable.resolvedType}; cannot change to ${vSpec.resolvedType}`
          );
        }
        updatedVariables.push(variable.id);
      }

      applyVariableMetadata(variable, vSpec);

      if (vSpec.valuesByMode) {
        // values keyed by mode name for portability
        const asMap: Record<string, unknown> = {};
        for (const [modeName, value] of Object.entries(vSpec.valuesByMode)) {
          asMap[modeName] = value;
        }
        setValuesByModeMap(variable, collection, asMap);
      }

      importedVars.push({
        created,
        ...summarizeVariable(variable),
      });
    }

    resultCollections.push({
      ...summarizeCollection(collection),
      variables: importedVars,
    });
  }

  return {
    dryRun: false,
    createdCollections,
    createdVariables,
    updatedVariables,
    collections: resultCollections,
  };
}

/** Exported for unit tests that mock Figma side-effects via pure plan/coerce. */
export const __test__ = {
  toFigmaValue,
  serializeVariableValue,
  coerceVariableValue,
  planVariableImport,
  resolveModeId,
  NODE_BINDABLE_FIELDS,
  PAINT_BINDABLE_FIELDS,
};

// Silence unused type import when only used in casts under some TS configs
export type { CoercedVariableValue };
