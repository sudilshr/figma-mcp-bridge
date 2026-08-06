/**
 * Schemas for bridge completeness tools (variables extras, styles, pages, etc.).
 */
import { z } from "zod";

const fileKeyField = z
  .string()
  .optional()
  .describe(
    "The fileKey of the Figma file to query. Required when multiple files are connected. Use list_files to see connected files."
  );

const createFigmaNodeIdSchema = () =>
  z
    .string()
    .regex(
      /^(\d+:\d+|I\d+:\d+(;\d+:\d+)+)$/,
      "Node ID must use colon format, e.g. '4029:12345', or instance-child format 'I12740:17806;12740:17793'"
    );

const variableResolvedType = z.enum(["COLOR", "FLOAT", "STRING", "BOOLEAN"]);

const bindableField = z.enum([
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
  "fills",
  "strokes",
  "effect.color",
  "effect.radius",
  "effect.spread",
  "effect.offsetX",
  "effect.offsetY",
  "layoutGrid.sectionSize",
  "layoutGrid.count",
  "layoutGrid.offset",
  "layoutGrid.gutterSize",
]);

const bindItem = z
  .object({
    nodeId: createFigmaNodeIdSchema(),
    field: bindableField,
    variableId: z.string().optional(),
    variableName: z.string().optional(),
    collectionId: z.string().optional(),
    collectionName: z.string().optional(),
    paintIndex: z.number().int().min(0).optional(),
    effectIndex: z.number().int().min(0).optional(),
    gridIndex: z.number().int().min(0).optional(),
  })
  .refine((v) => v.variableId !== undefined || v.variableName !== undefined, {
    message: "variableId or variableName is required",
  });

export const completenessSchemas = {
  bind_variables: z.object({
    items: z.array(bindItem).min(1).describe("Bulk bind operations"),
    fileKey: fileKeyField,
  }),

  export_variables: z.object({
    collectionId: z.string().optional(),
    collectionName: z.string().optional(),
    fileKey: fileKeyField,
  }),

  get_bound_variables: z.object({
    nodeId: createFigmaNodeIdSchema(),
    includeInferred: z.boolean().optional(),
    fileKey: fileKeyField,
  }),

  set_explicit_variable_mode: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      collectionId: z.string().optional(),
      collectionName: z.string().optional(),
      modeId: z.string().optional(),
      modeName: z.string().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.collectionId !== undefined || v.collectionName !== undefined,
      "collectionId or collectionName is required"
    )
    .refine(
      (v) => v.modeId !== undefined || v.modeName !== undefined,
      "modeId or modeName is required"
    ),

  clear_explicit_variable_mode: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      collectionId: z.string().optional(),
      collectionName: z.string().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.collectionId !== undefined || v.collectionName !== undefined,
      "collectionId or collectionName is required"
    ),

  find_variable_consumers: z
    .object({
      variableId: z.string().optional(),
      variableName: z.string().optional(),
      collectionId: z.string().optional(),
      collectionName: z.string().optional(),
      pageId: z.string().optional(),
      limit: z.number().int().positive().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.variableId !== undefined || v.variableName !== undefined,
      "variableId or variableName is required"
    ),

  upsert_paint_style: z.object({
    name: z.string().min(1),
    styleId: z.string().optional(),
    description: z.string().optional(),
    hex: z.string().optional(),
    opacity: z.number().min(0).max(1).optional(),
    paints: z
      .array(
        z.object({
          type: z.literal("SOLID"),
          hex: z.string(),
          opacity: z.number().min(0).max(1).optional(),
        })
      )
      .optional(),
    fileKey: fileKeyField,
  }),

  upsert_text_style: z.object({
    name: z.string().min(1),
    styleId: z.string().optional(),
    description: z.string().optional(),
    fontFamily: z.string().optional(),
    fontStyle: z.string().optional(),
    fontSize: z.number().positive().optional(),
    lineHeight: z.record(z.unknown()).optional(),
    letterSpacing: z.record(z.unknown()).optional(),
    textCase: z.string().optional(),
    textDecoration: z.string().optional(),
    fileKey: fileKeyField,
  }),

  upsert_effect_style: z.object({
    name: z.string().min(1),
    styleId: z.string().optional(),
    description: z.string().optional(),
    effects: z.array(z.record(z.unknown())).optional(),
    fileKey: fileKeyField,
  }),

  upsert_grid_style: z.object({
    name: z.string().min(1),
    styleId: z.string().optional(),
    layoutGrids: z.array(z.record(z.unknown())).optional(),
    fileKey: fileKeyField,
  }),

  apply_paint_style: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      styleId: z.string().optional(),
      name: z.string().optional(),
      target: z.enum(["fill", "stroke"]).optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.styleId !== undefined || v.name !== undefined,
      "styleId or name is required"
    ),

  apply_text_style: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      styleId: z.string().optional(),
      name: z.string().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.styleId !== undefined || v.name !== undefined,
      "styleId or name is required"
    ),

  apply_effect_style: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      styleId: z.string().optional(),
      name: z.string().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.styleId !== undefined || v.name !== undefined,
      "styleId or name is required"
    ),

  apply_grid_style: z
    .object({
      nodeId: createFigmaNodeIdSchema(),
      styleId: z.string().optional(),
      name: z.string().optional(),
      fileKey: fileKeyField,
    })
    .refine(
      (v) => v.styleId !== undefined || v.name !== undefined,
      "styleId or name is required"
    ),

  delete_style: z.object({
    styleId: z.string().min(1),
    confirm: z.boolean(),
    fileKey: fileKeyField,
  }),

  create_page: z.object({
    name: z.string().optional(),
    setCurrent: z.boolean().optional(),
    fileKey: fileKeyField,
  }),

  rename_page: z.object({
    pageId: z.string().min(1),
    name: z.string().min(1),
    fileKey: fileKeyField,
  }),

  set_current_page: z.object({
    pageId: z.string().min(1),
    fileKey: fileKeyField,
  }),

  find_nodes: z.object({
    nameContains: z.string().optional(),
    nameEquals: z.string().optional(),
    types: z.array(z.string()).optional(),
    boundVariableId: z.string().optional(),
    boundVariableName: z.string().optional(),
    pageId: z.string().optional(),
    limit: z.number().int().positive().optional(),
    fileKey: fileKeyField,
  }),

  set_constraints: z.object({
    nodeId: createFigmaNodeIdSchema(),
    horizontal: z
      .enum(["MIN", "CENTER", "MAX", "STRETCH", "SCALE"])
      .optional(),
    vertical: z.enum(["MIN", "CENTER", "MAX", "STRETCH", "SCALE"]).optional(),
    fileKey: fileKeyField,
  }),

  set_layout_child_properties: z.object({
    nodeId: createFigmaNodeIdSchema(),
    layoutGrow: z.number().optional(),
    layoutAlign: z
      .enum(["MIN", "CENTER", "MAX", "STRETCH", "INHERIT"])
      .optional(),
    layoutPositioning: z.enum(["AUTO", "ABSOLUTE"]).optional(),
    minWidth: z.number().optional(),
    maxWidth: z.number().optional(),
    minHeight: z.number().optional(),
    maxHeight: z.number().optional(),
    layoutSizingHorizontal: z.enum(["FIXED", "HUG", "FILL"]).optional(),
    layoutSizingVertical: z.enum(["FIXED", "HUG", "FILL"]).optional(),
    fileKey: fileKeyField,
  }),

  set_instance_properties: z.object({
    nodeId: createFigmaNodeIdSchema(),
    properties: z.record(
      z.union([
        z.string(),
        z.boolean(),
        z.object({
          type: z.literal("VARIABLE_ALIAS"),
          id: z.string(),
        }),
      ])
    ),
    fileKey: fileKeyField,
  }),

  reset_instance_overrides: z.object({
    nodeId: createFigmaNodeIdSchema(),
    fileKey: fileKeyField,
  }),

  detach_instance: z.object({
    nodeId: createFigmaNodeIdSchema(),
    fileKey: fileKeyField,
  }),

  swap_instance: z.object({
    nodeId: createFigmaNodeIdSchema(),
    componentId: z.string().min(1),
    fileKey: fileKeyField,
  }),

  combine_as_variants: z.object({
    nodeIds: z.array(createFigmaNodeIdSchema()).min(2),
    parentId: createFigmaNodeIdSchema().optional(),
    name: z.string().optional(),
    fileKey: fileKeyField,
  }),

  set_text_range: z.object({
    nodeId: createFigmaNodeIdSchema(),
    start: z.number().int().min(0).optional(),
    end: z.number().int().positive().optional(),
    fontSize: z.number().positive().optional(),
    fontFamily: z.string().optional(),
    fontStyle: z.string().optional(),
    hex: z.string().optional(),
    opacity: z.number().min(0).max(1).optional(),
    textDecoration: z.string().optional(),
    textCase: z.string().optional(),
    variableId: z.string().optional(),
    field: z.string().optional(),
    fileKey: fileKeyField,
  }),

  set_node_locked: z.object({
    nodeId: createFigmaNodeIdSchema(),
    locked: z.boolean(),
    fileKey: fileKeyField,
  }),

  set_clips_content: z.object({
    nodeId: createFigmaNodeIdSchema(),
    clipsContent: z.boolean(),
    fileKey: fileKeyField,
  }),

  copy_properties: z.object({
    sourceNodeId: createFigmaNodeIdSchema(),
    targetNodeId: createFigmaNodeIdSchema(),
    include: z.array(z.string()).optional(),
    fileKey: fileKeyField,
  }),

  set_plugin_data: z.object({
    nodeId: createFigmaNodeIdSchema(),
    key: z.string().min(1),
    value: z.string(),
    shared: z.boolean().optional(),
    namespace: z.string().optional(),
    fileKey: fileKeyField,
  }),

  get_plugin_data: z.object({
    nodeId: createFigmaNodeIdSchema(),
    key: z.string().min(1),
    shared: z.boolean().optional(),
    namespace: z.string().optional(),
    fileKey: fileKeyField,
  }),

  set_layout_grids: z.object({
    nodeId: createFigmaNodeIdSchema(),
    layoutGrids: z.array(z.record(z.unknown())).min(0),
    fileKey: fileKeyField,
  }),
} as const;

export type CompletenessToolName = keyof typeof completenessSchemas;

export const completenessRpcToArgs: Record<
  CompletenessToolName,
  (nodeIds?: string[], params?: Record<string, unknown>) => unknown
> = {
  bind_variables: (_n, p) => ({ ...p }),
  export_variables: (_n, p) => ({ ...p }),
  get_bound_variables: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_explicit_variable_mode: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  clear_explicit_variable_mode: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  find_variable_consumers: (_n, p) => ({ ...p }),
  upsert_paint_style: (_n, p) => ({ ...p }),
  upsert_text_style: (_n, p) => ({ ...p }),
  upsert_effect_style: (_n, p) => ({ ...p }),
  upsert_grid_style: (_n, p) => ({ ...p }),
  apply_paint_style: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  apply_text_style: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  apply_effect_style: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  apply_grid_style: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  delete_style: (_n, p) => ({ ...p }),
  create_page: (_n, p) => ({ ...p }),
  rename_page: (_n, p) => ({ ...p }),
  set_current_page: (_n, p) => ({ ...p }),
  find_nodes: (_n, p) => ({ ...p }),
  set_constraints: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_layout_child_properties: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_instance_properties: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  reset_instance_overrides: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  detach_instance: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  swap_instance: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  combine_as_variants: (n, p) => ({
    ...p,
    nodeIds: (p?.nodeIds as string[] | undefined) ?? n,
  }),
  set_text_range: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_node_locked: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_clips_content: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  copy_properties: (_n, p) => ({ ...p }),
  set_plugin_data: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  get_plugin_data: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
  set_layout_grids: (n, p) => ({
    ...p,
    nodeId: (p?.nodeId as string | undefined) ?? n?.[0],
  }),
};

// re-export for bind field extension of existing bind_variable schema
export { bindableField, variableResolvedType };
