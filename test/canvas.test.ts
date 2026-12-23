import { describe, expect, it } from "vitest";
import { isCanvasNode, jsonEqual, parseBoard, serializeBoard } from "../src/core/canvas";
import unknownFields from "../spike/fixtures/unknown-fields.canvas?raw";
import nativeAfterDrag from "./fixtures/native-after-drag.canvas?raw";
import nativeNestedValues from "./fixtures/native-nested-values.canvas?raw";
import { mustParse } from "./helpers";

describe("round-trip", () => {
  it("keeps unknown fields, node types, edges, and node order", () => {
    const output = serializeBoard(mustParse(unknownFields));
    expect(JSON.parse(output)).toEqual(JSON.parse(unknownFields));
  });

  it.each([
    ["after a drag", nativeAfterDrag],
    ["with nested values", nativeNestedValues],
  ])("reproduces the bytes native Canvas wrote %s", (_name, native) => {
    expect(serializeBoard(mustParse(native))).toBe(native);
  });
});

describe("parseBoard", () => {
  it.each(["", "{}"])("treats %j as an empty board, as native Canvas does", (text) => {
    expect(parseBoard(text)).toEqual({ ok: true, board: { nodes: [], edges: [] } });
  });

  it.each([
    ["truncated JSON", '{"nodes":[{"id":"a"'],
    ["merge markers", "<<<<<<< HEAD\n{}"],
    ["whitespace only", " \n"],
    ["array root", "[]"],
    ["null root", "null"],
    ["nodes not an array", '{"nodes":{}}'],
    ["edges not an array", '{"edges":"x"}'],
    ["a node that is not an object", '{"nodes":[null]}'],
    ["duplicate node ids", '{"nodes":[{"id":"a"},{"id":"a"}]}'],
    ["duplicate edge ids", '{"edges":[{"id":"a"},{"id":"a"}]}'],
  ])("reports an error for %s", (_name, text) => {
    const result = parseBoard(text);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/\S/);
  });

  it("keeps nodes it cannot place, and flags them as not placeable", () => {
    const board = mustParse('{"nodes":[{"id":"a","type":"text","x":"left"},{"type":"text"}]}');
    expect(board.nodes).toHaveLength(2);
    expect(board.nodes.some(isCanvasNode)).toBe(false);
  });
});

describe("jsonEqual", () => {
  it("ignores key order but not array order", () => {
    expect(jsonEqual({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });

  it("tells missing keys, null, arrays, and objects apart", () => {
    expect(jsonEqual({ a: null }, {})).toBe(false);
    expect(jsonEqual({ a: undefined }, { b: undefined })).toBe(false);
    expect(jsonEqual([], {})).toBe(false);
    expect(jsonEqual(null, {})).toBe(false);
  });
});
