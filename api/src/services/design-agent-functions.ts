// Provider hints mirror the executor's validated tools. Rust remains authoritative.
const number = { type: "number" },
  string = { type: "string" },
  boolean = { type: "boolean" };
const frame = {
  type: "object",
  properties: {
    x: number,
    y: number,
    w: { type: "number", exclusiveMinimum: 0 },
    h: { type: "number", exclusiveMinimum: 0 },
  },
  required: ["x", "y", "w", "h"],
  additionalProperties: false,
};
const fn = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required = Object.keys(properties),
) => ({
  type: "function",
  function: {
    name,
    description,
    parameters: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
  },
});
export const designFunctions = [
  fn(
    "apply_operations",
    "Execute an atomic native document edit. Use the exact outdeck.design/1 operation contract in the system instructions.",
    {
      summary: { type: "string", maxLength: 200 },
      operations: {
        type: "array",
        minItems: 1,
        maxItems: 300,
        items: {
          type: "object",
          required: ["op"],
          properties: {
            op: {
              enum: [
                "document.title",
                "artboard.add",
                "artboard.replace",
                "node.add",
                "node.replace",
                "node.update",
                "node.remove",
              ],
            },
          },
          additionalProperties: true,
        },
      },
    },
  ),
  fn(
    "create_artboards",
    "Create additional pages only when the user requests them. Never duplicate the already committed starter pages.",
    {
      count: { type: "integer", minimum: 1, maximum: 12 },
      width: number,
      height: number,
      title: string,
    },
  ),
  fn(
    "compose_chart",
    "Insert or update a chart bound to real provided data or explicitly authorized synthetic data.",
    {
      artboard_id: string,
      chart_type: { enum: ["bar", "line", "pie"] },
      frame,
      title: string,
      dataset_id: string,
      data: { type: "object", additionalProperties: true },
      synthetic: boolean,
      group_id: string,
    },
    ["artboard_id", "chart_type"],
  ),
  fn(
    "search_images",
    "Search the Pexels catalog. Inspect the returned IDs before placing an image.",
    {
      query: string,
      orientation: { enum: ["landscape", "portrait", "square"] },
    },
    ["query"],
  ),
  fn(
    "place_pexels_image",
    "Import a previously searched Pexels photo into the requested artboard.",
    {
      photo_id: { type: "integer", minimum: 1 },
      artboard_id: string,
      frame,
      opacity: { type: "number", minimum: 0, maximum: 1 },
      behind: boolean,
    },
    ["photo_id", "artboard_id", "frame"],
  ),
  fn(
    "inspect_scene",
    "Read current geometry and document metadata. This is not a visual pixel inspection.",
    {},
  ),
];
