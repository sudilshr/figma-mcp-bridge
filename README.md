# Figma MCP Bridge

[![Pairing with Hopp](https://gethopp.app/git/hopp-shield.svg?ref=hopp-repo)](https://gethopp.app)

- [Demo](#demo)
- [Quick Start](#quick-start)
- [Available Tools](#available-tools)
- [Local development](#local-development)
- [Structure](#structure)
- [How it works](#how-it-works)

<br/>

<img src="https://raw.githubusercontent.com/gethopp/figma-mcp-bridge/main/logo.png" alt="Figma MCP Bridge" align="center" />

<br/>

While other amazing Figma MCP servers like [Figma-Context-MCP](https://github.com/GLips/Figma-Context-MCP/) exist, one issues is the [API limiting](https://github.com/GLips/Figma-Context-MCP/issues/258) for free users.

The limit for free accounts is 6 requests per month, yes **per month**.

Figma MCP Bridge is a solution to this problem. It is a plugin + MCP server that streams live Figma document data to AI tools without hitting Figma API rate limits, so its Figma MCP for the rest of us ✊

It supports **multiple Figma files connected simultaneously**; open the plugin in each file and your AI agent can query any of them by `fileKey`. Single-file setups work exactly as before with no changes required.

It also includes a small, opt-in set of **write tools** for safe agent-driven edits — see [Editing Notes](#editing-notes) below.

## Demo

[Watch a demo of building a UI in Cursor with Figma MCP Bridge](https://youtu.be/ouygIhFBx0g)

[![Watch the video](https://img.youtube.com/vi/ouygIhFBx0g/maxresdefault.jpg)](https://youtu.be/ouygIhFBx0g)


## Quick Start

### 1. Add the MCP server to your favourite AI tool

Add the following to your AI tool's MCP configuration (e.g. Cursor, Windsurf, Claude Desktop):

```json
{
  "figma-bridge": {
    "command": "npx",
    "args": ["-y", "@gethopp/figma-mcp-bridge"]
  }
}
```

That's it — no binaries to download or install.

### 2. Add the Figma plugin

Download the plugin from the [latest release](https://github.com/gethopp/figma-mcp-bridge/releases) page, then in Figma go to `Plugins > Development > Import plugin from manifest` and select the `manifest.json` file from the `plugin/` folder.

### 3. Start using it 🎉

Open a Figma file, run the plugin, and start prompting your AI tool. The MCP server will automatically connect to the plugin.

To work across multiple files, just open the plugin in each Figma file. The bridge keeps all connections active and your AI agent can target any of them by `fileKey`.

If you want to know more about how it works, read the [How it works](#how-it-works) section.

## Available Tools

| Tool | Description |
|------|-------------|
| `list_files` | List all connected Figma files (supports multi-file workflows) |
| `get_document` | Get the current Figma page document tree |
| `get_selection` | Get the currently selected nodes in Figma |
| `get_node` | Get a specific Figma node by ID (colon format, e.g. `4029:12345`) |
| `get_styles` | Get all local paint, text, effect, and grid styles |
| `get_metadata` | Get file name, pages, and current page info |
| `get_design_context` | Get a depth-limited tree optimized for understanding design context |
| `get_variable_defs` | Get all variable collections, modes, and values (design tokens) |
| `upsert_variable_collection` | Create or update a variable collection (optional modes) |
| `delete_variable_collection` | Delete a collection (`confirm: true` required) |
| `add_variable_mode` / `rename_variable_mode` / `remove_variable_mode` | Manage modes (`remove` requires confirm) |
| `upsert_variable` | Create or update COLOR/FLOAT/STRING/BOOLEAN variables + values |
| `set_variable_values` | Set values for one or more modes on an existing variable |
| `delete_variable` | Delete a variable (`confirm: true` required) |
| `bind_variable` / `unbind_variable` / `bind_variables` | Bind by id or name; bulk bind; fills/strokes/effect.*/layoutGrid.* |
| `import_variables` / `export_variables` | Idempotent import + round-trip export JSON |
| `get_bound_variables` | Read bindings + modes on a node |
| `set_explicit_variable_mode` / `clear_explicit_variable_mode` | Light/Dark (etc.) on frames |
| `find_variable_consumers` | Nodes using a variable |
| `upsert_*_style` / `apply_*_style` / `delete_style` | Paint/text/effect/grid styles |
| `create_page` / `rename_page` / `set_current_page` | Pages |
| `find_nodes` | Query by name, type, or bound variable |
| `set_constraints` / `set_layout_child_properties` / `set_layout_grids` | Layout |
| `set_instance_properties` / `reset_instance_overrides` / `detach_instance` / `swap_instance` / `combine_as_variants` | Instances & variant sets |
| `set_text_range` | Per-segment text styling |
| `set_node_locked` / `set_clips_content` / `copy_properties` | Misc node ops |
| `set_plugin_data` / `get_plugin_data` | Provenance / Continuity metadata |
| `get_screenshot` | Export nodes as PNG/SVG/JPG/PDF (base64-encoded) |
| `save_screenshots` | Export and save screenshots directly to the local filesystem |
| `get_motion_styles` | List all available animation presets (beta) |
| `get_node_motion` | Read a node's current animation styles and properties (beta) |
| `apply_animation_style` | Apply a preset animation style to a node (beta) |
| `remove_animation_style` | Remove an applied animation style from a node (beta) |
| `apply_manual_keyframe_track` | Apply a manual keyframe track to a node property (beta) |
| `remove_manual_keyframe_track` | Remove a manual keyframe track from a node property (beta) |
| `set_timeline_duration` | Set the duration of a timeline in seconds (beta) |
| `set_node_visibility` | Show or hide specific nodes |
| `set_text_content` | Replace the contents of a text node |
| `set_text_properties` | Patch font, size, alignment, auto-resize, color, and bounds on a text node |
| `set_node_properties` | Patch common node properties: name, position, size, visibility, opacity, corner radius |
| `set_solid_fill` | Replace a node's fill or stroke with a single solid paint |
| `set_gradient_fill` | Replace a node's fill or stroke with a linear/radial/angular/diamond gradient |
| `set_effects` | Replace a node's effects list (drop/inner shadows, layer/background blurs) |
| `set_stroke_properties` | Patch stroke weight, align, dash pattern, cap, and join |
| `set_auto_layout` | Configure auto-layout direction, padding, gap, alignment, sizing, and wrap |
| `create_frame` | Create a new frame, optionally under a parent |
| `create_text` | Create a new text node |
| `create_shape` | Create a rectangle, ellipse, or line |
| `create_image` | Create an image-backed rectangle from a local path, URL, or data URI |
| `create_component` | Create a new empty Component (main component master) |
| `create_component_from_node` | Promote a frame/group/shape into a real Figma Component |
| `create_components_from_nodes` | Batch-promote multiple nodes into Components |
| `create_instance` | Create an Instance of a Component (or default variant of a set) |
| `duplicate_nodes` | Duplicate nodes in place |
| `reparent_nodes` | Move nodes into another parent |
| `group_nodes` | Wrap a list of nodes (sharing a parent) in a new group |
| `ungroup_node` | Ungroup a group or frame — children move up to its parent |
| `set_selection` | Set the page selection to a list of node IDs (works in Dev Mode) |
| `scroll_and_zoom_into_view` | Frame the viewport around the given nodes (works in Dev Mode) |
| `delete_nodes` | Delete nodes with explicit confirmation |

All tools accept an optional `fileKey` parameter when multiple Figma files are connected. Use `list_files` to discover connected files and their keys.

### Editing Notes

- Edit tools work only when the plugin is opened in Figma's design editor (Dev Mode is read-only — they will return a clear error there).
- The current user must have permission to edit the target file.
- `delete_nodes`, `delete_variable`, `delete_variable_collection`, and `remove_variable_mode` are gated behind `confirm: true`.
- Text edits automatically load the fonts currently used by the target text node before applying the new content.
- New text nodes default to `Inter Regular` unless a font is provided.
- `create_image` reads local paths relative to the MCP server working directory unless you pass an absolute path.

### What You Can Build

With the current write surface, an agent can build a basic slide deck in a new empty Figma file: create slide frames, style titles and body copy, lay out rectangles/ellipses/lines for cards and dividers, duplicate slide templates, reparent content into the right frame, and adjust common geometry/visual properties — including solid/gradient paints, shadows and blurs, stroke geometry, and auto-layout configuration.

Component promote, instances, and variant sets are supported (`create_component*`, `create_instance`, `combine_as_variants`, instance property/swap/detach tools). Variable authoring, binding, modes, styles, pages, find, and layout helpers are supported (see tables below). Still not supported: team library publish/subscribe, Enterprise extended collections, vector boolean operations, and full multiplayer awareness.


### Plugin version in UI

The plugin panel shows **`v0.1.4+completeness`** (window title + badge). If you still see no version stamp / an older build, re-import the plugin from `plugin/manifest.json` after `npm run build` in `plugin/`.

### Components (this fork)

These tools use the Figma Plugin API (`createComponent`, `createComponentFromNode`, `ComponentNode.createInstance`):

1. **Build UI as frames** with the existing `create_*` tools (or hand-drawn masters).
2. **`create_component_from_node`** (or batch `create_components_from_nodes`) to promote masters into real Components.
3. **`create_instance`** to place linked instances (optional parent / x / y).

Notes:
- `INSTANCE` and `COMPONENT_SET` cannot be promoted — detach instances first if needed.
- Nodes that are already `COMPONENT` are left alone and reported as `alreadyComponent: true`.
- Requires the plugin open in the **design editor** (not Dev Mode), same as other write tools.

### Variables (this fork)

Write tools use the Figma Plugin Variables API (`createVariableCollection`, `createVariable`, `setValueForMode`, `setBoundVariable`, `setBoundVariableForPaint`). Read support via `get_variable_defs` is unchanged.

Supported resolved types: **`COLOR`**, **`FLOAT`**, **`STRING`**, **`BOOLEAN`**.

#### Colour wire format

COLOR values accept:

- Hex: `#RGB`, `#RRGGBB`, `#RRGGBBAA` (converted to Figma RGBA channels `0–1`)
- Object: `{ r, g, b, a? }` with channels already in `0–1`
- Alias: `{ "type": "VARIABLE_ALIAS", "id": "VariableID:…" }`

#### Tool schemas (summary)

| Tool | Key inputs | Returns |
|------|------------|---------|
| `upsert_variable_collection` | `name` and/or `collectionId`, optional `modes[]`, `hiddenFromPublishing` | `{ created, collection: { id, name, modes[{modeId,name}], variableIds } }` |
| `delete_variable_collection` | `collectionId`, `confirm: true` | `{ deleted, collection }` |
| `add_variable_mode` | `collectionId`, `name` | `{ created, modeId, name, collection }` |
| `rename_variable_mode` | `collectionId`, `modeId`, `name` | `{ modeId, name, collection }` |
| `remove_variable_mode` | `collectionId`, `modeId`, `confirm: true` | `{ removed, collection }` |
| `upsert_variable` | `name`+`collectionId`+`resolvedType` **or** `variableId`; optional `valuesByMode`, `scopes`, `codeSyntax` | `{ created, variable: { id, name, resolvedType, valuesByMode }, collection.modes }` |
| `set_variable_values` | `variableId`, `values: [{ modeId\|modeName, value }]` | `{ variable, updated[] }` |
| `delete_variable` | `variableId`, `confirm: true` | `{ deleted, variable }` |
| `bind_variable` | `nodeId`, `field`, `variableId`, optional `paintIndex` | `{ nodeId, field, variableId, bound }` |
| `unbind_variable` | `nodeId`, `field`, optional `paintIndex` | `{ nodeId, field, bound: false }` |
| `import_variables` | `collections[{ name, modes?, variables[{ name, resolvedType, valuesByMode }] }]`, optional `dryRun` | IDs for created/updated collections & variables |

Bindable `field` values include geometry/layout (`width`, `height`, `itemSpacing`, `padding*`, `cornerRadius`, `opacity`, …), text (`fontSize`, `fontFamily`, …), and paints (`fills` / `strokes` — COLOR variables on SOLID paints only).

#### Examples

**Create a primitives collection with Light/Dark modes:**

```json
{
  "name": "Continuity/Primitives",
  "modes": ["Light", "Dark"]
}
```

**Upsert a colour + spacing token:**

```json
{
  "name": "color/bg/primary",
  "collectionId": "VariableCollectionId:…",
  "resolvedType": "COLOR",
  "valuesByMode": {
    "Light": "#FFFFFF",
    "Dark": "#0B0B0B"
  },
  "scopes": ["ALL_FILLS"]
}
```

```json
{
  "name": "space/4",
  "collectionId": "VariableCollectionId:…",
  "resolvedType": "FLOAT",
  "valuesByMode": { "Light": 16, "Dark": 16 },
  "scopes": ["GAP", "WIDTH_HEIGHT"]
}
```

**Bind radius / fill without duplicating variables:**

```json
{
  "nodeId": "12:34",
  "field": "cornerRadius",
  "variableId": "VariableID:…"
}
```

```json
{
  "nodeId": "12:34",
  "field": "fills",
  "variableId": "VariableID:…",
  "paintIndex": 0
}
```

**Bulk idempotent import (re-run safe):**

```json
{
  "collections": [
    {
      "name": "Continuity/Primitives",
      "modes": ["Light", "Dark"],
      "variables": [
        {
          "name": "color/bg/primary",
          "resolvedType": "COLOR",
          "valuesByMode": { "Light": "#FFFFFF", "Dark": "#0B0B0B" }
        },
        {
          "name": "space/4",
          "resolvedType": "FLOAT",
          "valuesByMode": { "Light": 16, "Dark": 16 }
        },
        {
          "name": "radius/md",
          "resolvedType": "FLOAT",
          "valuesByMode": { "Light": 8, "Dark": 8 }
        }
      ]
    }
  ]
}
```

Matching is by **collection name** and **variable name**. Existing tokens are updated; missing modes are added; types cannot change (clear error). Use `dryRun: true` to preview the plan. Re-import does not create duplicates.

**Aliases by name** (semantic layers):

```json
{
  "type": "VARIABLE_ALIAS",
  "name": "color/blue-500",
  "collectionName": "Primitives"
}
```

**Apply Dark mode after import:**

```json
{
  "collections": [/* … */],
  "applyModes": [
    {
      "nodeId": "12:34",
      "collectionName": "Continuity/Primitives",
      "modeName": "Dark"
    }
  ]
}
```

**Bulk bind by name:**

```json
{
  "items": [
    {
      "nodeId": "12:34",
      "field": "fills",
      "variableName": "color/bg/primary",
      "collectionName": "Continuity/Primitives"
    },
    {
      "nodeId": "12:34",
      "field": "cornerRadius",
      "variableName": "radius/md"
    }
  ]
}
```

#### Continuity checklist

1. `import_variables` (primitives + semantic aliases by name)
2. `get_bound_variables` / enriched `get_node` — audit existing binds
3. `bind_variables` by name — wire components
4. `set_explicit_variable_mode` — Light/Dark on frames
5. Re-run import — no dups; `export_variables` for round-trip

#### Tests

```bash
cd server && npm test
```

Covers hex→RGBA conversion, type coercion failures, mode resolution, idempotent import planning, deletion confirmation schemas, bind field validation, and completeness tool schemas (modes, bulk bind, find, variants).

## Local development

#### 1. Clone this repository locally

```bash
git clone git@github.com:gethopp/figma-mcp-bridge.git
```

#### 2. Build the server

```bash
cd server && npm install && npm run build
```

#### 3. Build the plugin

```bash
cd plugin && bun install && bun run build
```

#### 4. Add the MCP server to your favourite AI tool

For local development, add the following to your AI tool's MCP config:

```json
{
  "figma-bridge": {
    "command": "node",
    "args": ["/path/to/figma-mcp-bridge/server/dist/index.js"]
  }
}
```

## Structure

```
Figma-MCP-Bridge/
├── plugin/   # Figma plugin (TypeScript/React)
└── server/   # MCP server (TypeScript/Node.js)
    └── src/
        ├── index.ts      # Entry point
        ├── bridge.ts     # WebSocket bridge to Figma plugin
        ├── leader.ts     # Leader: HTTP server + bridge
        ├── follower.ts   # Follower: proxies to leader via HTTP
        ├── node.ts       # Dynamic leader/follower role switching
        ├── election.ts   # Leader election & health monitoring
        ├── tools.ts      # MCP tool definitions
        └── types.ts      # Shared types
```

## How it works

There are two main components to the Figma MCP Bridge:

### 1. The Figma Plugin

The Figma plugin is the user interface for the Figma MCP Bridge. You run this inside the Figma file you want to use the MCP server for, and its responsible for getting you all the information you need.

### 2. The MCP Server

The MCP server is the core of the Figma MCP Bridge. It maintains a registry of WebSocket connections keyed by `fileKey`, so multiple Figma files can be connected simultaneously. The server is responsible for:
- Handling WebSocket connections from one or more Figma plugin instances
- Routing tool calls to the correct file based on `fileKey`
- Forwarding responses back to the AI client
- Handling leader election (as we can have only one WS connection to an MCP server at a time)


```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              FIGMA (Browser)                                │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                         Figma Plugin                                  │  │
│  │                    (TypeScript/React)                                 │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      │ WebSocket
                                      │ (ws://localhost:1994/ws)
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                          PRIMARY MCP SERVER                                 │
│                         (Leader on :1994)                                   │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │  Bridge                                    Endpoints:               │    │
│  │  • Manages WebSocket conn                  • /ws    (plugin)        │    │
│  │  • Forwards requests to plugin             • /ping  (health)        │    │
│  │  • Routes responses back                   • /rpc   (followers)     │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────────────┘
                           ▲                              ▲
                           │ HTTP /rpc                    │ HTTP /rpc
                           │ POST requests                │ POST requests
                           │                              │
         ┌─────────────────┴───────────┐    ┌─────────────┴───────────────┐
         │    FOLLOWER MCP SERVER 1    │    │    FOLLOWER MCP SERVER 2    │
         │                             │    │                             │
         │  • Pings leader /ping       │    │  • Pings leader /ping       │
         │  • Forwards tool calls      │    │  • Forwards tool calls      │
         │    via HTTP /rpc            │    │    via HTTP /rpc            │
         │  • If leader dies →         │    │  • If leader dies →         │
         │    attempts takeover        │    │    attempts takeover        │
         └─────────────────────────────┘    └─────────────────────────────┘
                    ▲                                      ▲
                    │                                      │
                    │ MCP Protocol                         │ MCP Protocol
                    │ (stdio)                              │ (stdio)
                    ▼                                      ▼
         ┌─────────────────────────────┐    ┌─────────────────────────────┐
         │      AI Tool / IDE 1        │    │      AI Tool / IDE 2        │
         │      (e.g., Cursor)         │    │      (e.g., Cursor)         │
         └─────────────────────────────┘    └─────────────────────────────┘
```
