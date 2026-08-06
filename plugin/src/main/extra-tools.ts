/**
 * Pages, find, instances, constraints, text ranges, plugin data, copy props.
 */

type Params = Record<string, unknown>;

export type ExtraRequestType =
  | "create_page"
  | "rename_page"
  | "set_current_page"
  | "find_nodes"
  | "set_constraints"
  | "set_layout_child_properties"
  | "set_instance_properties"
  | "reset_instance_overrides"
  | "detach_instance"
  | "swap_instance"
  | "combine_as_variants"
  | "set_text_range"
  | "set_node_locked"
  | "set_clips_content"
  | "copy_properties"
  | "set_plugin_data"
  | "get_plugin_data"
  | "set_layout_grids";

const getSceneNode = async (nodeId: string): Promise<SceneNode> => {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.type === "DOCUMENT" || node.type === "PAGE") {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return node as SceneNode;
};

const getPage = async (pageId: string): Promise<PageNode> => {
  const node = await figma.getNodeByIdAsync(pageId);
  if (!node || node.type !== "PAGE") {
    throw new Error(`Page not found: ${pageId}`);
  }
  return node;
};

export async function handleExtraRequest(
  type: ExtraRequestType,
  params: Params = {}
): Promise<unknown> {
  switch (type) {
    case "create_page":
      return createPage(params);
    case "rename_page":
      return renamePage(params);
    case "set_current_page":
      return setCurrentPage(params);
    case "find_nodes":
      return findNodes(params);
    case "set_constraints":
      return setConstraints(params);
    case "set_layout_child_properties":
      return setLayoutChildProperties(params);
    case "set_instance_properties":
      return setInstanceProperties(params);
    case "reset_instance_overrides":
      return resetInstanceOverrides(params);
    case "detach_instance":
      return detachInstance(params);
    case "swap_instance":
      return swapInstance(params);
    case "combine_as_variants":
      return combineAsVariants(params);
    case "set_text_range":
      return setTextRange(params);
    case "set_node_locked":
      return setNodeLocked(params);
    case "set_clips_content":
      return setClipsContent(params);
    case "copy_properties":
      return copyProperties(params);
    case "set_plugin_data":
      return setPluginData(params);
    case "get_plugin_data":
      return getPluginData(params);
    case "set_layout_grids":
      return setLayoutGrids(params);
    default: {
      const _e: never = type;
      throw new Error(`Unknown extra request: ${_e}`);
    }
  }
}

async function createPage(params: Params) {
  const name =
    typeof params.name === "string" && params.name.trim()
      ? params.name
      : "Page";
  const page = figma.createPage();
  page.name = name;
  if (params.setCurrent === true) {
    await figma.setCurrentPageAsync(page);
  }
  return { pageId: page.id, name: page.name, current: params.setCurrent === true };
}

async function renamePage(params: Params) {
  const pageId = params.pageId;
  const name = params.name;
  if (typeof pageId !== "string") throw new Error("pageId is required");
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  const page = await getPage(pageId);
  page.name = name;
  return { pageId: page.id, name: page.name };
}

async function setCurrentPage(params: Params) {
  const pageId = params.pageId;
  if (typeof pageId !== "string") throw new Error("pageId is required");
  const page = await getPage(pageId);
  await figma.setCurrentPageAsync(page);
  return { pageId: page.id, name: page.name };
}

async function findNodes(params: Params) {
  const nameContains =
    typeof params.nameContains === "string" ? params.nameContains : undefined;
  const nameEquals =
    typeof params.nameEquals === "string" ? params.nameEquals : undefined;
  const types = Array.isArray(params.types)
    ? (params.types.filter((t) => typeof t === "string") as NodeType[])
    : undefined;
  const limit = typeof params.limit === "number" ? params.limit : 100;
  const pageId = typeof params.pageId === "string" ? params.pageId : undefined;
  const boundVariableId =
    typeof params.boundVariableId === "string"
      ? params.boundVariableId
      : undefined;
  const boundVariableName =
    typeof params.boundVariableName === "string"
      ? params.boundVariableName
      : undefined;

  let variableIdFilter = boundVariableId;
  if (!variableIdFilter && boundVariableName) {
    const locals = await figma.variables.getLocalVariablesAsync();
    const match = locals.find((v) => v.name === boundVariableName);
    if (!match) {
      return { total: 0, nodes: [], note: `No variable named ${boundVariableName}` };
    }
    variableIdFilter = match.id;
  }

  const roots: (PageNode | SceneNode)[] = [];
  if (pageId) {
    roots.push(await getPage(pageId));
  } else {
    roots.push(figma.currentPage);
  }

  const results: Array<{
    id: string;
    name: string;
    type: string;
    pageId?: string;
  }> = [];

  const visit = (node: BaseNode) => {
    if (results.length >= limit) return;
    if (node.type === "DOCUMENT") {
      for (const child of (node as DocumentNode).children) visit(child);
      return;
    }
    if (node.type === "PAGE") {
      for (const child of (node as PageNode).children) visit(child);
      return;
    }
    const scene = node as SceneNode;
    let ok = true;
    if (nameEquals && scene.name !== nameEquals) ok = false;
    if (nameContains && !scene.name.includes(nameContains)) ok = false;
    if (types && types.length > 0 && !types.includes(scene.type)) ok = false;
    if (ok && variableIdFilter) {
      ok = nodeUsesVariable(scene, variableIdFilter);
    }
    if (ok) {
      results.push({
        id: scene.id,
        name: scene.name,
        type: scene.type,
      });
    }
    if ("children" in scene) {
      for (const child of scene.children) visit(child);
    }
  };

  for (const root of roots) visit(root);

  // Prefer typed criteria when only types filter (faster on large pages)
  if (
    types &&
    types.length > 0 &&
    !nameContains &&
    !nameEquals &&
    !variableIdFilter
  ) {
    const page = pageId ? await getPage(pageId) : figma.currentPage;
    const found = page.findAllWithCriteria({ types });
    return {
      total: found.length,
      nodes: found.slice(0, limit).map((n) => ({
        id: n.id,
        name: n.name,
        type: n.type,
      })),
    };
  }

  return { total: results.length, nodes: results, limit };
}

function nodeUsesVariable(node: SceneNode, variableId: string): boolean {
  const bv = (node as SceneNode & { boundVariables?: Record<string, unknown> })
    .boundVariables;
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
      if (obj.type === "VARIABLE_ALIAS" && obj.id === variableId) return true;
      for (const v of Object.values(obj)) stack.push(v);
    }
  }
  return false;
}

async function setConstraints(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (!("constraints" in node)) {
    throw new Error(`Node does not support constraints: ${nodeId}`);
  }
  const horizontal =
    typeof params.horizontal === "string"
      ? (params.horizontal as ConstraintType)
      : node.constraints.horizontal;
  const vertical =
    typeof params.vertical === "string"
      ? (params.vertical as ConstraintType)
      : node.constraints.vertical;
  node.constraints = { horizontal, vertical };
  return {
    nodeId,
    constraints: node.constraints,
  };
}

async function setLayoutChildProperties(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  const out: Record<string, unknown> = { nodeId };

  if ("layoutGrow" in node && typeof params.layoutGrow === "number") {
    (node as FrameNode).layoutGrow = params.layoutGrow;
    out.layoutGrow = params.layoutGrow;
  }
  if ("layoutAlign" in node && typeof params.layoutAlign === "string") {
    (node as FrameNode).layoutAlign = params.layoutAlign as
      | "MIN"
      | "CENTER"
      | "MAX"
      | "STRETCH"
      | "INHERIT";
    out.layoutAlign = params.layoutAlign;
  }
  if ("layoutPositioning" in node && typeof params.layoutPositioning === "string") {
    (node as FrameNode).layoutPositioning = params.layoutPositioning as
      | "AUTO"
      | "ABSOLUTE";
    out.layoutPositioning = params.layoutPositioning;
  }
  if ("minWidth" in node && typeof params.minWidth === "number") {
    (node as FrameNode).minWidth = params.minWidth;
    out.minWidth = params.minWidth;
  }
  if ("maxWidth" in node && typeof params.maxWidth === "number") {
    (node as FrameNode).maxWidth = params.maxWidth;
    out.maxWidth = params.maxWidth;
  }
  if ("minHeight" in node && typeof params.minHeight === "number") {
    (node as FrameNode).minHeight = params.minHeight;
    out.minHeight = params.minHeight;
  }
  if ("maxHeight" in node && typeof params.maxHeight === "number") {
    (node as FrameNode).maxHeight = params.maxHeight;
    out.maxHeight = params.maxHeight;
  }
  if ("layoutSizingHorizontal" in node && typeof params.layoutSizingHorizontal === "string") {
    (node as FrameNode).layoutSizingHorizontal =
      params.layoutSizingHorizontal as "FIXED" | "HUG" | "FILL";
    out.layoutSizingHorizontal = params.layoutSizingHorizontal;
  }
  if ("layoutSizingVertical" in node && typeof params.layoutSizingVertical === "string") {
    (node as FrameNode).layoutSizingVertical =
      params.layoutSizingVertical as "FIXED" | "HUG" | "FILL";
    out.layoutSizingVertical = params.layoutSizingVertical;
  }

  return out;
}

async function setInstanceProperties(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "INSTANCE") {
    throw new Error(`set_instance_properties requires INSTANCE: ${nodeId}`);
  }
  if (!params.properties || typeof params.properties !== "object") {
    throw new Error("properties object is required");
  }
  node.setProperties(
    params.properties as { [propertyName: string]: string | boolean | VariableAlias }
  );
  return {
    nodeId: node.id,
    componentProperties: node.componentProperties,
  };
}

async function resetInstanceOverrides(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "INSTANCE") {
    throw new Error(`reset_instance_overrides requires INSTANCE: ${nodeId}`);
  }
  node.resetOverrides();
  return { nodeId: node.id, reset: true };
}

async function detachInstance(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "INSTANCE") {
    throw new Error(`detach_instance requires INSTANCE: ${nodeId}`);
  }
  const detached = node.detachInstance();
  return {
    nodeId: detached.id,
    nodeName: detached.name,
    nodeType: detached.type,
    previousInstanceId: nodeId,
  };
}

async function swapInstance(params: Params) {
  const nodeId = params.nodeId;
  const componentId = params.componentId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  if (typeof componentId !== "string") throw new Error("componentId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "INSTANCE") {
    throw new Error(`swap_instance requires INSTANCE: ${nodeId}`);
  }
  const component = await figma.getNodeByIdAsync(componentId);
  if (!component || component.type !== "COMPONENT") {
    throw new Error(`Component not found: ${componentId}`);
  }
  node.swapComponent(component);
  return {
    nodeId: node.id,
    mainComponentId: component.id,
    mainComponentName: component.name,
  };
}

async function combineAsVariants(params: Params) {
  const nodeIds = params.nodeIds;
  if (!Array.isArray(nodeIds) || nodeIds.length < 2) {
    throw new Error("nodeIds must contain at least 2 component node IDs");
  }
  const nodes = await Promise.all(
    nodeIds.map((id) => figma.getNodeByIdAsync(String(id)))
  );
  const components = nodes.filter(
    (n): n is ComponentNode => n !== null && n.type === "COMPONENT"
  );
  if (components.length < 2) {
    throw new Error("combine_as_variants requires at least 2 COMPONENT nodes");
  }
  const parentId = typeof params.parentId === "string" ? params.parentId : undefined;
  let parent: BaseNode & ChildrenMixin = figma.currentPage;
  if (parentId) {
    const p = await figma.getNodeByIdAsync(parentId);
    if (!p || !("appendChild" in p)) {
      throw new Error(`Parent does not support children: ${parentId}`);
    }
    parent = p as BaseNode & ChildrenMixin;
  }
  const set = figma.combineAsVariants(components, parent);
  if (typeof params.name === "string") {
    set.name = params.name;
  }
  return {
    componentSetId: set.id,
    name: set.name,
    variantCount: set.children.length,
    children: set.children.map((c) => ({ id: c.id, name: c.name, type: c.type })),
  };
}

async function setTextRange(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "TEXT") {
    throw new Error(`set_text_range requires TEXT node: ${nodeId}`);
  }
  const start = typeof params.start === "number" ? params.start : 0;
  const end =
    typeof params.end === "number" ? params.end : node.characters.length;
  if (start < 0 || end > node.characters.length || start >= end) {
    throw new Error(
      `Invalid range [${start}, ${end}) for text length ${node.characters.length}`
    );
  }

  // Load fonts used in range
  const len = node.characters.length;
  if (len > 0) {
    const fonts =
      start === 0 && end === len
        ? node.getRangeAllFontNames(0, len)
        : node.getRangeAllFontNames(start, end);
    await Promise.all(fonts.map((f) => figma.loadFontAsync(f)));
  }

  if (typeof params.fontSize === "number") {
    node.setRangeFontSize(start, end, params.fontSize);
  }
  if (typeof params.fontFamily === "string") {
    const style =
      typeof params.fontStyle === "string" ? params.fontStyle : "Regular";
    await figma.loadFontAsync({ family: params.fontFamily, style });
    node.setRangeFontName(start, end, {
      family: params.fontFamily,
      style,
    });
  }
  if (typeof params.hex === "string") {
    const n = params.hex.trim().replace(/^#/, "");
    const body =
      n.length === 3
        ? n
            .split("")
            .map((c) => `${c}${c}`)
            .join("")
        : n;
    const color = {
      r: parseInt(body.slice(0, 2), 16) / 255,
      g: parseInt(body.slice(2, 4), 16) / 255,
      b: parseInt(body.slice(4, 6), 16) / 255,
    };
    node.setRangeFills(start, end, [
      {
        type: "SOLID",
        color,
        opacity: typeof params.opacity === "number" ? params.opacity : 1,
      },
    ]);
  }
  if (typeof params.textDecoration === "string") {
    node.setRangeTextDecoration(start, end, params.textDecoration as TextDecoration);
  }
  if (typeof params.textCase === "string") {
    node.setRangeTextCase(start, end, params.textCase as TextCase);
  }
  if (typeof params.variableId === "string" && typeof params.field === "string") {
    const variable = await figma.variables.getVariableByIdAsync(params.variableId);
    if (!variable) throw new Error(`Variable not found: ${params.variableId}`);
    node.setRangeBoundVariable(
      start,
      end,
      params.field as VariableBindableTextField,
      variable
    );
  }

  return {
    nodeId: node.id,
    start,
    end,
    characters: node.characters.slice(start, end),
  };
}

async function setNodeLocked(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  if (typeof params.locked !== "boolean") {
    throw new Error("locked boolean is required");
  }
  const node = await getSceneNode(nodeId);
  node.locked = params.locked;
  return { nodeId: node.id, locked: node.locked };
}

async function setClipsContent(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  if (typeof params.clipsContent !== "boolean") {
    throw new Error("clipsContent boolean is required");
  }
  const node = await getSceneNode(nodeId);
  if (!("clipsContent" in node)) {
    throw new Error(`Node does not support clipsContent: ${nodeId}`);
  }
  (node as FrameNode).clipsContent = params.clipsContent;
  return { nodeId: node.id, clipsContent: (node as FrameNode).clipsContent };
}

async function copyProperties(params: Params) {
  const sourceId = params.sourceNodeId;
  const targetId = params.targetNodeId;
  if (typeof sourceId !== "string" || typeof targetId !== "string") {
    throw new Error("sourceNodeId and targetNodeId are required");
  }
  const source = await getSceneNode(sourceId);
  const target = await getSceneNode(targetId);
  const include = Array.isArray(params.include)
    ? (params.include as string[])
    : ["fills", "strokes", "effects", "opacity", "cornerRadius"];

  const applied: string[] = [];
  if (include.includes("fills") && "fills" in source && "fills" in target) {
    (target as GeometryMixin).fills = [
      ...((source as GeometryMixin).fills as Paint[]),
    ];
    applied.push("fills");
  }
  if (include.includes("strokes") && "strokes" in source && "strokes" in target) {
    (target as GeometryMixin).strokes = [
      ...((source as GeometryMixin).strokes as Paint[]),
    ];
    applied.push("strokes");
  }
  if (include.includes("effects") && "effects" in source && "effects" in target) {
    (target as BlendMixin).effects = [
      ...((source as BlendMixin).effects as Effect[]),
    ];
    applied.push("effects");
  }
  if (include.includes("opacity") && "opacity" in source && "opacity" in target) {
    (target as BlendMixin).opacity = (source as BlendMixin).opacity;
    applied.push("opacity");
  }
  if (
    include.includes("cornerRadius") &&
    "cornerRadius" in source &&
    "cornerRadius" in target
  ) {
    const src = source as RectangleNode;
    const dst = target as RectangleNode;
    if (typeof src.cornerRadius === "number") {
      dst.cornerRadius = src.cornerRadius;
      applied.push("cornerRadius");
    }
  }
  if (include.includes("strokeWeight") && "strokeWeight" in source && "strokeWeight" in target) {
    (target as GeometryMixin).strokeWeight = (source as GeometryMixin)
      .strokeWeight as number;
    applied.push("strokeWeight");
  }

  return {
    sourceNodeId: sourceId,
    targetNodeId: targetId,
    applied,
  };
}

async function setPluginData(params: Params) {
  const nodeId = params.nodeId;
  const key = params.key;
  const value = params.value;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  if (typeof key !== "string" || !key) throw new Error("key is required");
  if (typeof value !== "string") throw new Error("value must be a string");
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node) throw new Error(`Node not found: ${nodeId}`);
  const namespace =
    typeof params.namespace === "string" && params.namespace
      ? params.namespace
      : "figma-mcp-bridge";
  if (params.shared === true) {
    node.setSharedPluginData(namespace, key, value);
  } else {
    node.setPluginData(key, value);
  }
  return { nodeId, key, namespace, shared: params.shared === true };
}

async function getPluginData(params: Params) {
  const nodeId = params.nodeId;
  const key = params.key;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  if (typeof key !== "string" || !key) throw new Error("key is required");
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node) throw new Error(`Node not found: ${nodeId}`);
  const namespace =
    typeof params.namespace === "string" && params.namespace
      ? params.namespace
      : "figma-mcp-bridge";
  const value =
    params.shared === true
      ? node.getSharedPluginData(namespace, key)
      : node.getPluginData(key);
  return {
    nodeId,
    key,
    namespace,
    shared: params.shared === true,
    value: value || null,
  };
}

async function setLayoutGrids(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (!("layoutGrids" in node)) {
    throw new Error(`Node does not support layoutGrids: ${nodeId}`);
  }
  if (!Array.isArray(params.layoutGrids)) {
    throw new Error("layoutGrids array is required");
  }
  (node as BaseFrameMixin).layoutGrids = params.layoutGrids as LayoutGrid[];
  return {
    nodeId,
    layoutGrids: (node as BaseFrameMixin).layoutGrids,
  };
}
