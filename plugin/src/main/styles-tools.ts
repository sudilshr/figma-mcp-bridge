/**
 * Local style authoring + apply (paint / text / effect / grid).
 */

type Params = Record<string, unknown>;

export type StyleRequestType =
  | "upsert_paint_style"
  | "upsert_text_style"
  | "upsert_effect_style"
  | "upsert_grid_style"
  | "apply_paint_style"
  | "apply_text_style"
  | "apply_effect_style"
  | "apply_grid_style"
  | "delete_style";

const parseHex = (hex: string): RGB => {
  const n = hex.trim().replace(/^#/, "");
  const body =
    n.length === 3
      ? n
          .split("")
          .map((c) => `${c}${c}`)
          .join("")
      : n;
  if (!/^[0-9a-fA-F]{6}$/.test(body)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return {
    r: parseInt(body.slice(0, 2), 16) / 255,
    g: parseInt(body.slice(2, 4), 16) / 255,
    b: parseInt(body.slice(4, 6), 16) / 255,
  };
};

const getSceneNode = async (nodeId: string): Promise<SceneNode> => {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.type === "DOCUMENT" || node.type === "PAGE") {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return node as SceneNode;
};

const findPaintByName = async (name: string): Promise<PaintStyle | null> => {
  const styles = await figma.getLocalPaintStylesAsync();
  return styles.find((s) => s.name === name) ?? null;
};

const findTextByName = async (name: string): Promise<TextStyle | null> => {
  const styles = await figma.getLocalTextStylesAsync();
  return styles.find((s) => s.name === name) ?? null;
};

const findEffectByName = async (name: string): Promise<EffectStyle | null> => {
  const styles = await figma.getLocalEffectStylesAsync();
  return styles.find((s) => s.name === name) ?? null;
};

const findGridByName = async (name: string): Promise<GridStyle | null> => {
  const styles = await figma.getLocalGridStylesAsync();
  return styles.find((s) => s.name === name) ?? null;
};

export async function handleStyleRequest(
  type: StyleRequestType,
  params: Params = {}
): Promise<unknown> {
  switch (type) {
    case "upsert_paint_style":
      return upsertPaintStyle(params);
    case "upsert_text_style":
      return upsertTextStyle(params);
    case "upsert_effect_style":
      return upsertEffectStyle(params);
    case "upsert_grid_style":
      return upsertGridStyle(params);
    case "apply_paint_style":
      return applyPaintStyle(params);
    case "apply_text_style":
      return applyTextStyle(params);
    case "apply_effect_style":
      return applyEffectStyle(params);
    case "apply_grid_style":
      return applyGridStyle(params);
    case "delete_style":
      return deleteStyle(params);
    default: {
      const _e: never = type;
      throw new Error(`Unknown style request: ${_e}`);
    }
  }
}

async function upsertPaintStyle(params: Params) {
  const name = params.name;
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  let style: PaintStyle | null = null;
  let created = false;
  if (typeof params.styleId === "string") {
    const all = await figma.getLocalPaintStylesAsync();
    style = all.find((s) => s.id === params.styleId) ?? null;
    if (!style) throw new Error(`Paint style not found: ${params.styleId}`);
  } else {
    style = await findPaintByName(name);
  }
  if (!style) {
    style = figma.createPaintStyle();
    style.name = name;
    created = true;
  } else if (style.name !== name) {
    style.name = name;
  }

  if (typeof params.description === "string") {
    style.description = params.description;
  }

  const paints: Paint[] = [];
  if (typeof params.hex === "string") {
    paints.push({
      type: "SOLID",
      color: parseHex(params.hex),
      opacity: typeof params.opacity === "number" ? params.opacity : 1,
    });
  } else if (Array.isArray(params.paints)) {
    for (const p of params.paints) {
      if (!p || typeof p !== "object") continue;
      const row = p as Record<string, unknown>;
      if (row.type === "SOLID" && typeof row.hex === "string") {
        paints.push({
          type: "SOLID",
          color: parseHex(row.hex),
          opacity: typeof row.opacity === "number" ? row.opacity : 1,
        });
      }
    }
  }
  if (paints.length > 0) {
    style.paints = paints;
  }

  return {
    created,
    style: { id: style.id, name: style.name, paints: style.paints },
  };
}

async function upsertTextStyle(params: Params) {
  const name = params.name;
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  let style: TextStyle | null = null;
  let created = false;
  if (typeof params.styleId === "string") {
    const all = await figma.getLocalTextStylesAsync();
    style = all.find((s) => s.id === params.styleId) ?? null;
    if (!style) throw new Error(`Text style not found: ${params.styleId}`);
  } else {
    style = await findTextByName(name);
  }
  if (!style) {
    style = figma.createTextStyle();
    style.name = name;
    created = true;
  } else if (style.name !== name) {
    style.name = name;
  }

  if (typeof params.description === "string") {
    style.description = params.description;
  }

  const family =
    typeof params.fontFamily === "string" ? params.fontFamily : "Inter";
  const fontStyle =
    typeof params.fontStyle === "string" ? params.fontStyle : "Regular";
  await figma.loadFontAsync({ family, style: fontStyle });
  style.fontName = { family, style: fontStyle };

  if (typeof params.fontSize === "number") style.fontSize = params.fontSize;
  if (params.lineHeight && typeof params.lineHeight === "object") {
    style.lineHeight = params.lineHeight as LineHeight;
  }
  if (params.letterSpacing && typeof params.letterSpacing === "object") {
    style.letterSpacing = params.letterSpacing as LetterSpacing;
  }
  if (typeof params.textCase === "string") {
    style.textCase = params.textCase as TextCase;
  }
  if (typeof params.textDecoration === "string") {
    style.textDecoration = params.textDecoration as TextDecoration;
  }

  return {
    created,
    style: {
      id: style.id,
      name: style.name,
      fontSize: style.fontSize,
      fontName: style.fontName,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
    },
  };
}

async function upsertEffectStyle(params: Params) {
  const name = params.name;
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  let style: EffectStyle | null = null;
  let created = false;
  if (typeof params.styleId === "string") {
    const all = await figma.getLocalEffectStylesAsync();
    style = all.find((s) => s.id === params.styleId) ?? null;
    if (!style) throw new Error(`Effect style not found: ${params.styleId}`);
  } else {
    style = await findEffectByName(name);
  }
  if (!style) {
    style = figma.createEffectStyle();
    style.name = name;
    created = true;
  } else if (style.name !== name) {
    style.name = name;
  }

  if (typeof params.description === "string") {
    style.description = params.description;
  }

  if (Array.isArray(params.effects)) {
    const effects: Effect[] = [];
    for (const e of params.effects) {
      if (!e || typeof e !== "object") continue;
      const row = e as Record<string, unknown>;
      if (row.type === "DROP_SHADOW" || row.type === "INNER_SHADOW") {
        const hex = typeof row.hex === "string" ? row.hex : "#000000";
        const rgb = parseHex(hex);
        effects.push({
          type: row.type,
          color: {
            r: rgb.r,
            g: rgb.g,
            b: rgb.b,
            a: typeof row.opacity === "number" ? row.opacity : 0.25,
          },
          offset: {
            x:
              typeof (row.offset as { x?: number })?.x === "number"
                ? (row.offset as { x: number }).x
                : 0,
            y:
              typeof (row.offset as { y?: number })?.y === "number"
                ? (row.offset as { y: number }).y
                : 4,
          },
          radius: typeof row.radius === "number" ? row.radius : 8,
          spread: typeof row.spread === "number" ? row.spread : 0,
          visible: row.visible !== false,
          blendMode: (typeof row.blendMode === "string"
            ? row.blendMode
            : "NORMAL") as BlendMode,
        } as DropShadowEffect | InnerShadowEffect);
      } else if (row.type === "LAYER_BLUR" || row.type === "BACKGROUND_BLUR") {
        effects.push({
          type: row.type,
          radius: typeof row.radius === "number" ? row.radius : 4,
          visible: row.visible !== false,
        } as BlurEffect);
      }
    }
    style.effects = effects;
  }

  return {
    created,
    style: { id: style.id, name: style.name, effects: style.effects },
  };
}

async function upsertGridStyle(params: Params) {
  const name = params.name;
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("name is required");
  }
  let style: GridStyle | null = null;
  let created = false;
  if (typeof params.styleId === "string") {
    const all = await figma.getLocalGridStylesAsync();
    style = all.find((s) => s.id === params.styleId) ?? null;
    if (!style) throw new Error(`Grid style not found: ${params.styleId}`);
  } else {
    style = await findGridByName(name);
  }
  if (!style) {
    style = figma.createGridStyle();
    style.name = name;
    created = true;
  } else if (style.name !== name) {
    style.name = name;
  }

  if (Array.isArray(params.layoutGrids)) {
    style.layoutGrids = params.layoutGrids as LayoutGrid[];
  }

  return {
    created,
    style: {
      id: style.id,
      name: style.name,
      layoutGrids: style.layoutGrids,
    },
  };
}

async function applyPaintStyle(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  let styleId = typeof params.styleId === "string" ? params.styleId : undefined;
  if (!styleId && typeof params.name === "string") {
    const s = await findPaintByName(params.name);
    if (!s) throw new Error(`Paint style not found by name: ${params.name}`);
    styleId = s.id;
  }
  if (!styleId) throw new Error("styleId or name is required");
  const target = params.target === "stroke" ? "stroke" : "fill";
  if (target === "stroke") {
    if (!("strokeStyleId" in node)) {
      throw new Error(`Node does not support stroke styles: ${nodeId}`);
    }
    await (node as GeometryMixin).setStrokeStyleIdAsync(styleId);
  } else {
    if (!("fillStyleId" in node)) {
      throw new Error(`Node does not support fill styles: ${nodeId}`);
    }
    await (node as GeometryMixin).setFillStyleIdAsync(styleId);
  }
  return { nodeId, styleId, target };
}

async function applyTextStyle(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  if (node.type !== "TEXT") {
    throw new Error(`apply_text_style requires a TEXT node: ${nodeId}`);
  }
  let styleId = typeof params.styleId === "string" ? params.styleId : undefined;
  if (!styleId && typeof params.name === "string") {
    const s = await findTextByName(params.name);
    if (!s) throw new Error(`Text style not found by name: ${params.name}`);
    styleId = s.id;
  }
  if (!styleId) throw new Error("styleId or name is required");
  await node.setTextStyleIdAsync(styleId);
  return { nodeId, styleId };
}

async function applyEffectStyle(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  let styleId = typeof params.styleId === "string" ? params.styleId : undefined;
  if (!styleId && typeof params.name === "string") {
    const s = await findEffectByName(params.name);
    if (!s) throw new Error(`Effect style not found by name: ${params.name}`);
    styleId = s.id;
  }
  if (!styleId) throw new Error("styleId or name is required");
  if (!("effectStyleId" in node)) {
    throw new Error(`Node does not support effect styles: ${nodeId}`);
  }
  await (node as BlendMixin).setEffectStyleIdAsync(styleId);
  return { nodeId, styleId };
}

async function applyGridStyle(params: Params) {
  const nodeId = params.nodeId;
  if (typeof nodeId !== "string") throw new Error("nodeId is required");
  const node = await getSceneNode(nodeId);
  let styleId = typeof params.styleId === "string" ? params.styleId : undefined;
  if (!styleId && typeof params.name === "string") {
    const s = await findGridByName(params.name);
    if (!s) throw new Error(`Grid style not found by name: ${params.name}`);
    styleId = s.id;
  }
  if (!styleId) throw new Error("styleId or name is required");
  if (!("gridStyleId" in node)) {
    throw new Error(`Node does not support grid styles: ${nodeId}`);
  }
  await (node as BaseFrameMixin).setGridStyleIdAsync(styleId);
  return { nodeId, styleId };
}

async function deleteStyle(params: Params) {
  if (params.confirm !== true) {
    throw new Error("delete_style requires confirm: true");
  }
  const styleId = params.styleId;
  if (typeof styleId !== "string") throw new Error("styleId is required");
  const style = await figma.getStyleByIdAsync(styleId);
  if (!style) throw new Error(`Style not found: ${styleId}`);
  const summary = { id: style.id, name: style.name, type: style.type };
  style.remove();
  return { deleted: true, style: summary };
}
