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
  | "bind_variables"
  | "import_variables"
  | "export_variables"
  | "get_bound_variables"
  | "set_explicit_variable_mode"
  | "clear_explicit_variable_mode"
  | "find_variable_consumers";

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
const EFFECT_BINDABLE_FIELDS = new Set([
  "effect.color",
  "effect.radius",
  "effect.spread",
  "effect.offsetX",
  "effect.offsetY",
]);
const GRID_BINDABLE_FIELDS = new Set([
  "layoutGrid.sectionSize",
  "layoutGrid.count",
  "layoutGrid.offset",
  "layoutGrid.gutterSize",
]);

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

const getVariableById = async (
  variableId: string,
  opts?: { allowRemote?: boolean }
): Promise<Variable> => {
  const variable = await figma.variables.getVariableByIdAsync(variableId);
  if (!variable) {
    throw new Error(`Variable not found: ${variableId}`);
  }
  if (variable.remote && !opts?.allowRemote) {
    throw new Error(`Cannot modify remote variable: ${variableId}`);
  }
  return variable;
};

/** Resolve a local variable by id, or by name (optional collection name/id). */
const resolveVariableRef = async (ref: {
  variableId?: string;
  variableName?: string;
  collectionId?: string;
  collectionName?: string;
  allowRemote?: boolean;
}): Promise<Variable> => {
  if (ref.variableId) {
    return getVariableById(ref.variableId, { allowRemote: ref.allowRemote });
  }
  if (!ref.variableName) {
    throw new Error("variableId or variableName is required");
  }
  const locals = await figma.variables.getLocalVariablesAsync();
  let candidates = locals.filter((v) => v.name === ref.variableName);
  if (ref.collectionId) {
    candidates = candidates.filter(
      (v) => v.variableCollectionId === ref.collectionId
    );
  } else if (ref.collectionName) {
    const collections =
      await figma.variables.getLocalVariableCollectionsAsync();
    const col = collections.find((c) => c.name === ref.collectionName);
    if (!col) {
      throw new Error(`Collection not found by name: ${ref.collectionName}`);
    }
    candidates = candidates.filter(
      (v) => v.variableCollectionId === col.id
    );
  }
  if (candidates.length === 0) {
    throw new Error(`Variable not found by name: ${ref.variableName}`);
  }
  if (candidates.length > 1) {
    throw new Error(
      `Ambiguous variable name "${ref.variableName}" (${candidates.length} matches). Pass collectionId or collectionName.`
    );
  }
  return candidates[0];
};

/** Resolve VARIABLE_ALIAS by id or by {type,name,collectionName?}. */
const resolveAliasInput = async (
  input: unknown,
  nameIndex: Map<string, Variable>
): Promise<VariableValue> => {
  if (
    typeof input === "object" &&
    input !== null &&
    (input as { type?: string }).type === "VARIABLE_ALIAS"
  ) {
    const alias = input as {
      type: "VARIABLE_ALIAS";
      id?: string;
      name?: string;
      collectionName?: string;
    };
    if (typeof alias.id === "string" && alias.id) {
      return { type: "VARIABLE_ALIAS", id: alias.id };
    }
    if (typeof alias.name === "string" && alias.name) {
      let target = nameIndex.get(alias.name);
      if (!target && alias.collectionName) {
        const key = `${alias.collectionName}::${alias.name}`;
        target = nameIndex.get(key);
      }
      if (!target) {
        // Fall back to live lookup
        target = await resolveVariableRef({
          variableName: alias.name,
          collectionName: alias.collectionName,
          allowRemote: true,
        });
      }
      return figma.variables.createVariableAlias(target);
    }
    throw new Error(
      "VARIABLE_ALIAS requires id or name (optional collectionName)"
    );
  }
  return input as VariableValue;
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

const setValuesByModeMap = async (
  variable: Variable,
  collection: VariableCollection,
  valuesByMode: Record<string, unknown>,
  nameIndex?: Map<string, Variable>
): Promise<void> => {
  const index =
    nameIndex ??
    (await buildVariableNameIndex());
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
    // Resolve name-based aliases before type coercion for non-alias payloads
    let resolvedRaw = raw;
    if (
      typeof raw === "object" &&
      raw !== null &&
      (raw as { type?: string }).type === "VARIABLE_ALIAS"
    ) {
      resolvedRaw = await resolveAliasInput(raw, index);
    }
    const value = toFigmaValue(
      variable.resolvedType as VariableResolvedType,
      resolvedRaw as VariableValueInput
    );
    variable.setValueForMode(modeId, value);
  }
};

const buildVariableNameIndex = async (): Promise<Map<string, Variable>> => {
  const [locals, collections] = await Promise.all([
    figma.variables.getLocalVariablesAsync(),
    figma.variables.getLocalVariableCollectionsAsync(),
  ]);
  const colById = new Map(collections.map((c) => [c.id, c]));
  const index = new Map<string, Variable>();
  for (const v of locals) {
    index.set(v.name, v);
    const col = colById.get(v.variableCollectionId);
    if (col) {
      index.set(`${col.name}::${v.name}`, v);
    }
  }
  return index;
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

const effectFieldMap: Record<string, VariableBindableEffectField> = {
  "effect.color": "color",
  "effect.radius": "radius",
  "effect.spread": "spread",
  "effect.offsetX": "offsetX",
  "effect.offsetY": "offsetY",
};

const gridFieldMap: Record<string, VariableBindableLayoutGridField> = {
  "layoutGrid.sectionSize": "sectionSize",
  "layoutGrid.count": "count",
  "layoutGrid.offset": "offset",
  "layoutGrid.gutterSize": "gutterSize",
};

const bindEffectField = (
  node: SceneNode,
  field: string,
  variable: Variable | null,
  effectIndex: number
): { effectIndex: number; bound: boolean } => {
  if (!("effects" in node)) {
    throw new Error(`Node does not support effects: ${node.id}`);
  }
  const effects = [...((node as BlendMixin).effects as Effect[])];
  if (effectIndex < 0 || effectIndex >= effects.length) {
    throw new Error(
      `effectIndex ${effectIndex} out of range (length ${effects.length})`
    );
  }
  const effectField = effectFieldMap[field];
  if (!effectField) {
    throw new Error(`Unsupported effect field: ${field}`);
  }
  effects[effectIndex] = figma.variables.setBoundVariableForEffect(
    effects[effectIndex],
    effectField,
    variable
  );
  (node as BlendMixin).effects = effects;
  return { effectIndex, bound: variable !== null };
};

const bindLayoutGridField = (
  node: SceneNode,
  field: string,
  variable: Variable | null,
  gridIndex: number
): { gridIndex: number; bound: boolean } => {
  if (!("layoutGrids" in node)) {
    throw new Error(`Node does not support layoutGrids: ${node.id}`);
  }
  const grids = [...((node as BaseFrameMixin).layoutGrids as LayoutGrid[])];
  if (gridIndex < 0 || gridIndex >= grids.length) {
    throw new Error(
      `gridIndex ${gridIndex} out of range (length ${grids.length})`
    );
  }
  const gridField = gridFieldMap[field];
  if (!gridField) {
    throw new Error(`Unsupported layout grid field: ${field}`);
  }
  grids[gridIndex] = figma.variables.setBoundVariableForLayoutGrid(
    grids[gridIndex],
    gridField,
    variable
  );
  (node as BaseFrameMixin).layoutGrids = grids;
  return { gridIndex, bound: variable !== null };
};

const getCurrentBindingId = (
  node: SceneNode,
  field: string,
  paintIndex: number,
  effectIndex: number,
  gridIndex: number
): string | null => {
  const bv = (
    node as SceneNode & {
      boundVariables?: Record<string, unknown>;
    }
  ).boundVariables;
  if (!bv) return null;

  if (field === "fills" || field === "strokes") {
    const arr = bv[field];
    if (Array.isArray(arr) && arr[paintIndex]) {
      const alias = arr[paintIndex] as VariableAlias;
      return alias?.id ?? null;
    }
    return null;
  }
  if (field.startsWith("effect.")) {
    const arr = bv.effects;
    if (Array.isArray(arr) && arr[effectIndex]) {
      const entry = arr[effectIndex] as Record<string, VariableAlias>;
      const sub = effectFieldMap[field];
      return entry?.[sub]?.id ?? null;
    }
    return null;
  }
  if (field.startsWith("layoutGrid.")) {
    const arr = bv.layoutGrids;
    if (Array.isArray(arr) && arr[gridIndex]) {
      const entry = arr[gridIndex] as Record<string, VariableAlias>;
      const sub = gridFieldMap[field];
      return entry?.[sub]?.id ?? null;
    }
    return null;
  }
  const entry = bv[field];
  if (entry && typeof entry === "object" && "id" in entry) {
    return (entry as VariableAlias).id;
  }
  return null;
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
    case "bind_variables":
      return bindVariablesBulk(params);
    case "import_variables":
      return importVariables(params);
    case "export_variables":
      return exportVariables(params);
    case "get_bound_variables":
      return getBoundVariables(params);
    case "set_explicit_variable_mode":
      return setExplicitVariableMode(params);
    case "clear_explicit_variable_mode":
      return clearExplicitVariableMode(params);
    case "find_variable_consumers":
      return findVariableConsumers(params);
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
    await setValuesByModeMap(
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
  const paintIndex =
    typeof params.paintIndex === "number" ? params.paintIndex : 0;
  const effectIndex =
    typeof params.effectIndex === "number" ? params.effectIndex : 0;
  const gridIndex =
    typeof params.gridIndex === "number" ? params.gridIndex : 0;

  if (typeof nodeId !== "string") {
    throw new Error("nodeId is required");
  }
  if (typeof field !== "string") {
    throw new Error("field is required");
  }

  const node = await getSceneNodeById(nodeId);
  const variable = await resolveVariableRef({
    variableId:
      typeof params.variableId === "string" ? params.variableId : undefined,
    variableName:
      typeof params.variableName === "string" ? params.variableName : undefined,
    collectionId:
      typeof params.collectionId === "string" ? params.collectionId : undefined,
    collectionName:
      typeof params.collectionName === "string"
        ? params.collectionName
        : undefined,
  });

  // Idempotent: skip if already bound to the same variable
  const currentId = getCurrentBindingId(
    node,
    field,
    paintIndex,
    effectIndex,
    gridIndex
  );
  if (currentId === variable.id) {
    return {
      nodeId: node.id,
      field,
      variableId: variable.id,
      bound: true,
      alreadyBound: true,
    };
  }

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
      alreadyBound: false,
      ...result,
    };
  }

  if (EFFECT_BINDABLE_FIELDS.has(field)) {
    const result = bindEffectField(node, field, variable, effectIndex);
    return {
      nodeId: node.id,
      field,
      variableId: variable.id,
      alreadyBound: false,
      ...result,
    };
  }

  if (GRID_BINDABLE_FIELDS.has(field)) {
    const result = bindLayoutGridField(node, field, variable, gridIndex);
    return {
      nodeId: node.id,
      field,
      variableId: variable.id,
      alreadyBound: false,
      ...result,
    };
  }

  if (!NODE_BINDABLE_FIELDS.has(field)) {
    throw new Error(
      `Unsupported bind field "${field}". Use node/text fields, fills/strokes, effect.*, or layoutGrid.*.`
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
    alreadyBound: false,
  };
}

async function unbindVariable(params: Params) {
  const nodeId = params.nodeId;
  const field = params.field;
  const paintIndex =
    typeof params.paintIndex === "number" ? params.paintIndex : 0;
  const effectIndex =
    typeof params.effectIndex === "number" ? params.effectIndex : 0;
  const gridIndex =
    typeof params.gridIndex === "number" ? params.gridIndex : 0;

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

  if (EFFECT_BINDABLE_FIELDS.has(field)) {
    const result = bindEffectField(node, field, null, effectIndex);
    return { nodeId: node.id, field, ...result, bound: false };
  }

  if (GRID_BINDABLE_FIELDS.has(field)) {
    const result = bindLayoutGridField(node, field, null, gridIndex);
    return { nodeId: node.id, field, ...result, bound: false };
  }

  if (!NODE_BINDABLE_FIELDS.has(field)) {
    throw new Error(
      `Unsupported unbind field "${field}". Use node/text fields, fills/strokes, effect.*, or layoutGrid.*.`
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

async function bindVariablesBulk(params: Params) {
  const items = params.items;
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("items must be a non-empty array");
  }
  const results: unknown[] = [];
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  for (const [index, item] of items.entries()) {
    try {
      const result = (await bindVariable(
        (item ?? {}) as Params
      )) as Record<string, unknown>;
      if (result.alreadyBound === true) skipped += 1;
      else succeeded += 1;
      results.push({ index, success: true, ...result });
    } catch (err) {
      failed += 1;
      results.push({
        index,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return {
    total: items.length,
    succeeded,
    failed,
    skipped,
    results,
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

    // Pass 1: create/update variables + metadata (values after name index is full)
    const pendingValues: Array<{
      variable: Variable;
      collection: VariableCollection;
      valuesByMode: Record<string, unknown>;
      created: boolean;
    }> = [];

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
        pendingValues.push({
          variable,
          collection,
          valuesByMode: vSpec.valuesByMode as Record<string, unknown>,
          created,
        });
      } else {
        pendingValues.push({
          variable,
          collection,
          valuesByMode: {},
          created,
        });
      }
    }

    // Pass 2: set values with name-based alias resolution across whole file
    const nameIndex = await buildVariableNameIndex();
    const importedVars: unknown[] = [];
    for (const row of pendingValues) {
      if (Object.keys(row.valuesByMode).length > 0) {
        await setValuesByModeMap(
          row.variable,
          row.collection,
          row.valuesByMode,
          nameIndex
        );
      }
      importedVars.push({
        created: row.created,
        ...summarizeVariable(row.variable),
      });
    }

    resultCollections.push({
      ...summarizeCollection(collection),
      variables: importedVars,
    });
  }

  // Optional: apply explicit modes after import
  if (Array.isArray(params.applyModes)) {
    for (const entry of params.applyModes) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      await setExplicitVariableMode(row);
    }
  }

  return {
    dryRun: false,
    createdCollections,
    createdVariables,
    updatedVariables,
    collections: resultCollections,
  };
}

async function exportVariables(params: Params) {
  const collectionName =
    typeof params.collectionName === "string"
      ? params.collectionName
      : undefined;
  const collectionId =
    typeof params.collectionId === "string" ? params.collectionId : undefined;

  const snapshot = await snapshotCollections();
  let filtered = snapshot;
  if (collectionId) {
    filtered = filtered.filter((c) => c.id === collectionId);
  } else if (collectionName) {
    filtered = filtered.filter((c) => c.name === collectionName);
  }

  const collections = await Promise.all(
    filtered.map(async (c) => {
      const full = await getCollectionById(c.id);
      const variables = await Promise.all(
        full.variableIds.map(async (id) => {
          const v = await figma.variables.getVariableByIdAsync(id);
          if (!v) return null;
          // Export values keyed by mode *name* for re-import portability
          const valuesByModeName: Record<string, unknown> = {};
          for (const mode of full.modes) {
            const raw = v.valuesByMode[mode.modeId];
            if (raw !== undefined) {
              valuesByModeName[mode.name] = serializeVariableValue(raw);
            }
          }
          return {
            name: v.name,
            resolvedType: v.resolvedType,
            description: v.description,
            scopes: v.scopes,
            hiddenFromPublishing: v.hiddenFromPublishing,
            codeSyntax: v.codeSyntax,
            valuesByMode: valuesByModeName,
            id: v.id,
          };
        })
      );
      return {
        name: full.name,
        id: full.id,
        modes: full.modes.map((m) => m.name),
        modeDetails: full.modes,
        hiddenFromPublishing: full.hiddenFromPublishing,
        variables: variables.filter(Boolean),
      };
    })
  );

  return {
    // Shape compatible with import_variables (modes as names, valuesByMode by mode name)
    collections: collections.map((c) => ({
      name: c.name,
      modes: c.modes,
      hiddenFromPublishing: c.hiddenFromPublishing,
      variables: (c.variables as Array<Record<string, unknown>>).map((v) => ({
        name: v.name,
        resolvedType: v.resolvedType,
        description: v.description,
        scopes: v.scopes,
        hiddenFromPublishing: v.hiddenFromPublishing,
        codeSyntax: v.codeSyntax,
        valuesByMode: v.valuesByMode,
      })),
    })),
    meta: collections,
  };
}

async function getBoundVariables(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNodeById(nodeId);
  const boundVariables =
    (node as SceneNode & { boundVariables?: unknown }).boundVariables ?? null;
  const inferredVariables =
    (node as SceneNode & { inferredVariables?: unknown }).inferredVariables ??
    null;
  const resolvedVariableModes =
    (node as SceneNode & { resolvedVariableModes?: unknown })
      .resolvedVariableModes ?? null;
  const explicitVariableModes =
    (node as SceneNode & { explicitVariableModes?: unknown })
      .explicitVariableModes ?? null;

  // Enrich aliases with names where possible
  const enrich = async (value: unknown): Promise<unknown> => {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      return Promise.all(value.map((v) => enrich(v)));
    }
    const obj = value as Record<string, unknown>;
    if (obj.type === "VARIABLE_ALIAS" && typeof obj.id === "string") {
      const v = await figma.variables.getVariableByIdAsync(obj.id);
      return {
        type: "VARIABLE_ALIAS",
        id: obj.id,
        name: v?.name ?? null,
        resolvedType: v?.resolvedType ?? null,
      };
    }
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(obj)) {
      out[k] = await enrich(val);
    }
    return out;
  };

  return {
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
    boundVariables: await enrich(boundVariables),
    inferredVariables: params.includeInferred === true
      ? await enrich(inferredVariables)
      : undefined,
    resolvedVariableModes,
    explicitVariableModes,
  };
}

async function setExplicitVariableMode(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNodeById(nodeId);

  let collection: VariableCollection | null = null;
  if (typeof params.collectionId === "string") {
    collection = await getCollectionById(params.collectionId);
  } else if (typeof params.collectionName === "string") {
    collection = await findLocalCollectionByName(params.collectionName);
    if (!collection) {
      throw new Error(
        `Collection not found by name: ${params.collectionName}`
      );
    }
  } else {
    throw new Error("collectionId or collectionName is required");
  }

  const modeId = resolveModeId(
    collection.modes,
    typeof params.modeId === "string" ? params.modeId : undefined,
    typeof params.modeName === "string" ? params.modeName : undefined
  );

  if (typeof node.setExplicitVariableModeForCollection !== "function") {
    throw new Error(
      `Node does not support setExplicitVariableModeForCollection: ${nodeId}`
    );
  }
  node.setExplicitVariableModeForCollection(collection, modeId);

  return {
    nodeId: node.id,
    collectionId: collection.id,
    collectionName: collection.name,
    modeId,
    modeName: collection.modes.find((m) => m.modeId === modeId)?.name,
    explicitVariableModes: (
      node as SceneNode & { explicitVariableModes?: unknown }
    ).explicitVariableModes,
  };
}

async function clearExplicitVariableMode(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNodeById(nodeId);

  let collection: VariableCollection | null = null;
  if (typeof params.collectionId === "string") {
    collection = await getCollectionById(params.collectionId);
  } else if (typeof params.collectionName === "string") {
    collection = await findLocalCollectionByName(params.collectionName);
    if (!collection) {
      throw new Error(
        `Collection not found by name: ${params.collectionName}`
      );
    }
  } else {
    throw new Error("collectionId or collectionName is required");
  }

  if (typeof node.clearExplicitVariableModeForCollection !== "function") {
    throw new Error(
      `Node does not support clearExplicitVariableModeForCollection: ${nodeId}`
    );
  }
  node.clearExplicitVariableModeForCollection(collection);

  return {
    nodeId: node.id,
    collectionId: collection.id,
    cleared: true,
    explicitVariableModes: (
      node as SceneNode & { explicitVariableModes?: unknown }
    ).explicitVariableModes,
  };
}

async function findVariableConsumers(params: Params) {
  const variable = await resolveVariableRef({
    variableId:
      typeof params.variableId === "string" ? params.variableId : undefined,
    variableName:
      typeof params.variableName === "string" ? params.variableName : undefined,
    collectionId:
      typeof params.collectionId === "string" ? params.collectionId : undefined,
    collectionName:
      typeof params.collectionName === "string"
        ? params.collectionName
        : undefined,
    allowRemote: true,
  });
  const limit = typeof params.limit === "number" ? params.limit : 200;
  const pageId = typeof params.pageId === "string" ? params.pageId : undefined;

  const consumers: Array<{
    nodeId: string;
    nodeName: string;
    nodeType: string;
  }> = [];

  const usesVariable = (node: SceneNode): boolean => {
    const bv = (
      node as SceneNode & { boundVariables?: unknown }
    ).boundVariables;
    if (!bv) return false;
    const stack: unknown[] = [bv];
    while (stack.length) {
      const cur = stack.pop();
      if (!cur) continue;
      if (Array.isArray(cur)) {
        for (const item of cur) stack.push(item);
        continue;
      }
      if (typeof cur === "object") {
        const obj = cur as Record<string, unknown>;
        if (obj.type === "VARIABLE_ALIAS" && obj.id === variable.id) {
          return true;
        }
        for (const v of Object.values(obj)) stack.push(v);
      }
    }
    return false;
  };

  const visit = (node: BaseNode) => {
    if (consumers.length >= limit) return;
    if (node.type === "PAGE") {
      for (const child of (node as PageNode).children) visit(child);
      return;
    }
    if (node.type === "DOCUMENT") {
      for (const child of (node as DocumentNode).children) visit(child);
      return;
    }
    const scene = node as SceneNode;
    if (usesVariable(scene)) {
      consumers.push({
        nodeId: scene.id,
        nodeName: scene.name,
        nodeType: scene.type,
      });
    }
    if ("children" in scene) {
      for (const child of scene.children) visit(child);
    }
  };

  if (pageId) {
    const page = await figma.getNodeByIdAsync(pageId);
    if (!page || page.type !== "PAGE") {
      throw new Error(`Page not found: ${pageId}`);
    }
    visit(page);
  } else {
    visit(figma.currentPage);
  }

  return {
    variableId: variable.id,
    variableName: variable.name,
    total: consumers.length,
    limit,
    consumers,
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
  EFFECT_BINDABLE_FIELDS,
  GRID_BINDABLE_FIELDS,
};

// Silence unused type import when only used in casts under some TS configs
export type { CoercedVariableValue };
