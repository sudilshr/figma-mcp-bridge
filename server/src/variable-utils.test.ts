import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coerceVariableValue,
  hexToRgba,
  planVariableImport,
  resolveModeId,
  validateValueForType,
} from "./variable-utils.js";
import { toolInputSchemas, validateRpc } from "./schema.js";

describe("hexToRgba", () => {
  it("converts 6-digit hex to Figma RGBA 0–1", () => {
    assert.deepEqual(hexToRgba("#FF0000"), {
      r: 1,
      g: 0,
      b: 0,
      a: 1,
    });
    assert.deepEqual(hexToRgba("#00FF80"), {
      r: 0,
      g: 1,
      b: 128 / 255,
      a: 1,
    });
  });

  it("expands 3-digit hex", () => {
    assert.deepEqual(hexToRgba("#F0A"), {
      r: 1,
      g: 0,
      b: 170 / 255,
      a: 1,
    });
  });

  it("parses 8-digit hex alpha and allows override", () => {
    const withAlpha = hexToRgba("#11223380");
    assert.ok(Math.abs(withAlpha.a - 128 / 255) < 1e-9);
    assert.deepEqual(hexToRgba("#11223380", 0.5).a, 0.5);
  });

  it("rejects invalid hex", () => {
    assert.throws(() => hexToRgba("nope"), /Invalid hex/);
    assert.throws(() => hexToRgba("#12"), /Invalid hex/);
  });
});

describe("coerceVariableValue", () => {
  it("coerces COLOR from hex and rgba object", () => {
    assert.deepEqual(coerceVariableValue("COLOR", "#00FF00"), {
      r: 0,
      g: 1,
      b: 0,
      a: 1,
    });
    assert.deepEqual(
      coerceVariableValue("COLOR", { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }),
      { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }
    );
    assert.deepEqual(
      coerceVariableValue("COLOR", { type: "COLOR", hex: "#0000FF", a: 0.25 }),
      { r: 0, g: 0, b: 1, a: 0.25 }
    );
  });

  it("coerces FLOAT, STRING, BOOLEAN and aliases", () => {
    assert.equal(coerceVariableValue("FLOAT", 8), 8);
    assert.equal(coerceVariableValue("STRING", "Inter"), "Inter");
    assert.equal(coerceVariableValue("BOOLEAN", true), true);
    assert.deepEqual(
      coerceVariableValue("COLOR", { type: "VARIABLE_ALIAS", id: "VariableID:1" }),
      { type: "VARIABLE_ALIAS", id: "VariableID:1" }
    );
  });

  it("rejects type mismatches with clear errors", () => {
    assert.throws(
      () => coerceVariableValue("FLOAT", "8"),
      /FLOAT variable value must be a number/
    );
    assert.throws(
      () => coerceVariableValue("BOOLEAN", 1),
      /BOOLEAN variable value must be a boolean/
    );
    assert.throws(
      () => coerceVariableValue("COLOR", 12),
      /COLOR variable value/
    );
    assert.throws(
      () => coerceVariableValue("STRING", false),
      /STRING variable value must be a string/
    );
  });

  it("validateValueForType returns message instead of throwing", () => {
    assert.equal(validateValueForType("FLOAT", 1), null);
    assert.match(
      validateValueForType("FLOAT", "x") ?? "",
      /FLOAT variable value/
    );
  });
});

describe("resolveModeId", () => {
  const modes = [
    { modeId: "m1", name: "Light" },
    { modeId: "m2", name: "Dark" },
  ];

  it("resolves by id or name", () => {
    assert.equal(resolveModeId(modes, "m2"), "m2");
    assert.equal(resolveModeId(modes, undefined, "Light"), "m1");
  });

  it("fails clearly when missing", () => {
    assert.throws(() => resolveModeId(modes, "nope"), /Mode not found/);
    assert.throws(
      () => resolveModeId(modes, undefined, "nope"),
      /Mode not found by name/
    );
    assert.throws(() => resolveModeId(modes), /modeId or modeName is required/);
  });
});

describe("planVariableImport (idempotency + failures)", () => {
  it("plans create for new collections and variables", () => {
    const plan = planVariableImport(
      [],
      [
        {
          name: "Continuity/Primitives",
          modes: ["Light", "Dark"],
          variables: [
            {
              name: "color/bg",
              resolvedType: "COLOR",
              valuesByMode: {
                Light: "#FFFFFF",
                Dark: "#111111",
              },
            },
            {
              name: "space/4",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 16, Dark: 16 },
            },
            {
              name: "radius/md",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 8 },
            },
          ],
        },
      ]
    );

    assert.equal(plan.errors.length, 0);
    assert.ok(
      plan.actions.some(
        (a) =>
          a.kind === "create_collection" &&
          a.collectionName === "Continuity/Primitives"
      )
    );
    assert.equal(
      plan.actions.filter((a) => a.kind === "create_variable").length,
      3
    );
    assert.ok(plan.actions.some((a) => a.kind === "set_value"));
  });

  it("reuses existing collection/variable and adds missing modes only", () => {
    const plan = planVariableImport(
      [
        {
          id: "col1",
          name: "Continuity/Primitives",
          modes: [{ modeId: "m1", name: "Light" }],
          variables: [
            {
              id: "v1",
              name: "space/4",
              resolvedType: "FLOAT",
            },
          ],
        },
      ],
      [
        {
          name: "Continuity/Primitives",
          modes: ["Light", "Dark"],
          variables: [
            {
              name: "space/4",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 16, Dark: 16 },
            },
            {
              name: "radius/md",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 8, Dark: 8 },
            },
          ],
        },
      ]
    );

    assert.equal(plan.errors.length, 0);
    assert.ok(
      plan.actions.some(
        (a) => a.kind === "reuse_collection" && a.collectionId === "col1"
      )
    );
    assert.ok(
      plan.actions.some((a) => a.kind === "add_mode" && a.modeName === "Dark")
    );
    assert.ok(
      plan.actions.some(
        (a) =>
          a.kind === "update_variable" &&
          a.variableId === "v1" &&
          a.variableName === "space/4"
      )
    );
    assert.ok(
      plan.actions.some(
        (a) =>
          a.kind === "create_variable" && a.variableName === "radius/md"
      )
    );
    // Second import of same data should still be create_variable for new only —
    // re-running plan against same existing state is stable.
    const again = planVariableImport(
      [
        {
          id: "col1",
          name: "Continuity/Primitives",
          modes: [
            { modeId: "m1", name: "Light" },
            { modeId: "m2", name: "Dark" },
          ],
          variables: [
            { id: "v1", name: "space/4", resolvedType: "FLOAT" },
            { id: "v2", name: "radius/md", resolvedType: "FLOAT" },
          ],
        },
      ],
      [
        {
          name: "Continuity/Primitives",
          modes: ["Light", "Dark"],
          variables: [
            {
              name: "space/4",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 16, Dark: 16 },
            },
            {
              name: "radius/md",
              resolvedType: "FLOAT",
              valuesByMode: { Light: 8, Dark: 8 },
            },
          ],
        },
      ]
    );
    assert.equal(
      again.actions.filter((a) => a.kind === "create_variable").length,
      0
    );
    assert.equal(
      again.actions.filter((a) => a.kind === "update_variable").length,
      2
    );
    assert.equal(
      again.actions.filter((a) => a.kind === "add_mode").length,
      0
    );
  });

  it("errors on type conflicts and bad values", () => {
    const plan = planVariableImport(
      [
        {
          id: "col1",
          name: "Tokens",
          modes: [{ modeId: "m1", name: "Default" }],
          variables: [
            { id: "v1", name: "space/4", resolvedType: "FLOAT" },
          ],
        },
      ],
      [
        {
          name: "Tokens",
          modes: ["Default"],
          variables: [
            {
              name: "space/4",
              resolvedType: "COLOR",
              valuesByMode: { Default: "#fff" },
            },
            {
              name: "flag",
              resolvedType: "BOOLEAN",
              valuesByMode: { Default: "yes" as unknown as boolean },
            },
          ],
        },
      ]
    );

    assert.ok(
      plan.errors.some((e) =>
        e.includes("exists as FLOAT but import specifies COLOR")
      )
    );
    assert.ok(plan.errors.some((e) => e.includes("BOOLEAN variable value")));
  });
});

describe("variable tool schemas", () => {
  it("accepts create collection + variable shapes", () => {
    const col = toolInputSchemas.upsert_variable_collection.safeParse({
      name: "Primitives",
      modes: ["Light", "Dark"],
    });
    assert.equal(col.success, true);

    const variable = toolInputSchemas.upsert_variable.safeParse({
      name: "color/primary",
      collectionId: "VariableCollectionId:1",
      resolvedType: "COLOR",
      valuesByMode: {
        Light: "#3366FF",
        Dark: { r: 0.2, g: 0.3, b: 0.9, a: 1 },
      },
    });
    assert.equal(variable.success, true);

    const values = toolInputSchemas.set_variable_values.safeParse({
      variableId: "VariableID:1",
      values: [{ modeName: "Light", value: 12 }],
    });
    assert.equal(values.success, true);
  });

  it("requires confirm for deletions", () => {
    assert.equal(
      toolInputSchemas.delete_variable.safeParse({
        variableId: "VariableID:1",
        confirm: true,
      }).success,
      true
    );
    assert.equal(
      toolInputSchemas.delete_variable.safeParse({
        variableId: "VariableID:1",
      }).success,
      false
    );
    assert.equal(
      toolInputSchemas.delete_variable_collection.safeParse({
        collectionId: "c1",
        confirm: false,
      }).success,
      true
    );
    // confirm false is schema-valid; plugin rejects non-true at runtime
    assert.equal(
      toolInputSchemas.remove_variable_mode.safeParse({
        collectionId: "c1",
        modeId: "m1",
      }).success,
      false
    );
  });

  it("validates bind fields and import bulk shape", () => {
    const bind = toolInputSchemas.bind_variable.safeParse({
      nodeId: "1:2",
      field: "cornerRadius",
      variableId: "VariableID:9",
    });
    assert.equal(bind.success, true);

    const badField = toolInputSchemas.bind_variable.safeParse({
      nodeId: "1:2",
      field: "notAField",
      variableId: "VariableID:9",
    });
    assert.equal(badField.success, false);

    const paintBind = toolInputSchemas.bind_variable.safeParse({
      nodeId: "1:2",
      field: "fills",
      variableId: "VariableID:9",
      paintIndex: 0,
    });
    assert.equal(paintBind.success, true);

    const imp = toolInputSchemas.import_variables.safeParse({
      collections: [
        {
          name: "Continuity",
          modes: ["Default"],
          variables: [
            {
              name: "space/2",
              resolvedType: "FLOAT",
              valuesByMode: { Default: 8 },
            },
          ],
        },
      ],
      dryRun: true,
    });
    assert.equal(imp.success, true);
  });

  it("fails create without collectionId/resolvedType", () => {
    const result = toolInputSchemas.upsert_variable.safeParse({
      name: "x",
    });
    assert.equal(result.success, false);
  });

  it("validateRpc accepts import_variables and rejects bad delete", () => {
    const ok = validateRpc("import_variables", undefined, {
      collections: [
        {
          name: "C",
          variables: [
            {
              name: "v",
              resolvedType: "STRING",
              valuesByMode: { "Mode 1": "hi" },
            },
          ],
        },
      ],
    });
    assert.equal(ok.error, null);

    const bad = validateRpc("delete_variable", undefined, {
      variableId: "v1",
    });
    assert.ok(bad.error);
  });
});

describe("binding field coverage (schema)", () => {
  it("includes spacing, radius, paint, effect, and grid bind targets", () => {
    for (const field of [
      "itemSpacing",
      "paddingTop",
      "cornerRadius",
      "width",
      "opacity",
      "fills",
      "strokes",
      "effect.color",
      "effect.radius",
      "layoutGrid.gutterSize",
    ] as const) {
      const result = toolInputSchemas.bind_variable.safeParse({
        nodeId: "10:20",
        field,
        variableId: "VariableID:1",
      });
      assert.equal(result.success, true, `expected field ${field} to be valid`);
    }
  });

  it("accepts bind by variableName and bulk bind_variables", () => {
    assert.equal(
      toolInputSchemas.bind_variable.safeParse({
        nodeId: "1:2",
        field: "fills",
        variableName: "color/bg",
        collectionName: "Primitives",
      }).success,
      true
    );
    assert.equal(
      validateRpc("bind_variables", undefined, {
        items: [
          {
            nodeId: "1:2",
            field: "cornerRadius",
            variableName: "radius/md",
          },
        ],
      }).error,
      null
    );
  });

  it("validates mode tools and completeness schemas via validateRpc", () => {
    assert.equal(
      validateRpc("set_explicit_variable_mode", ["1:2"], {
        collectionName: "Primitives",
        modeName: "Dark",
      }).error,
      null
    );
    assert.equal(
      validateRpc("get_bound_variables", ["1:2"], {}).error,
      null
    );
    assert.equal(
      validateRpc("export_variables", undefined, {
        collectionName: "Primitives",
      }).error,
      null
    );
    assert.equal(
      validateRpc("find_nodes", undefined, {
        nameContains: "Card",
        types: ["FRAME", "COMPONENT"],
      }).error,
      null
    );
    assert.equal(
      validateRpc("combine_as_variants", ["1:2", "1:3"], {
        name: "Button",
      }).error,
      null
    );
    assert.equal(
      validateRpc("delete_style", undefined, {
        styleId: "S:1",
        confirm: true,
      }).error,
      null
    );
    assert.ok(
      validateRpc("delete_style", undefined, {
        styleId: "S:1",
      }).error
    );
  });
});
