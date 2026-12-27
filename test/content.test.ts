import { describe, expect, it } from "vitest";
import { continueTask, linkTitle, parseDroppedFiles, parseLink, toggleTask } from "../src/core/content";

describe("toggleTask", () => {
  const text = "# List\n- [ ] one\n  * [x] nested\n1. [ ] numbered\n> - [ ] quoted\n- plain [ ]";

  it("toggles the nth checkbox and leaves everything else alone", () => {
    expect(toggleTask(text, 0)).toBe(text.replace("- [ ] one", "- [x] one"));
    expect(toggleTask(text, 1)).toBe(text.replace("* [x] nested", "* [ ] nested"));
    expect(toggleTask(text, 2)).toBe(text.replace("1. [ ]", "1. [x]"));
    expect(toggleTask(text, 3)).toBe(text.replace("> - [ ]", "> - [x]"));
    expect(toggleTask(text, 4)).toBe(text);
  });

  it("skips lines inside code fences, which render no checkbox", () => {
    const fenced = "```\n- [ ] code\n```\n~~~md\n- [ ] code\n```\n~~~\n- [ ] real";
    expect(toggleTask(fenced, 0)).toBe(fenced.replace("- [ ] real", "- [x] real"));
  });

  // Each of these shows exactly one checkbox in Obsidian 1.16.2.
  it.each([
    ["inline code between triple backticks", "```npm test```\n- [ ] real"],
    ["a fence with a language inside a fence", "```\n```js\n- [ ] code\n```\n- [ ] real"],
    ["a fence inside a quote", "> ```\n> - [ ] code\n> ```\n\n- [ ] real"],
    ["indented code", "para\n\n    - [ ] code\n\n- [ ] real"],
    ["indented code after a list", "- a\n\npara\n\n\t- [ ] code\n\n- [ ] real"],
    ["indented code after a heading that ends a list", "- a\n# H\n    - [ ] code\n\n- [ ] real"],
    ["an Obsidian comment", "%%\n- [ ] hidden\n%%\n\n- [ ] real"],
    ["an HTML comment", "<!--\n- [ ] hidden\n-->\n\n- [ ] real"],
    ["a comment on one line", "%% note %%\n<!-- note -->\n- [ ] real"],
    ["a comment that never closes", "50%% off\n- [ ] real"],
    ["a task in a list item", "- - [ ] real"],
  ])("finds the checkbox next to %s", (_name, text) => {
    expect(toggleTask(text, 0)).toBe(text.replace("[ ] real", "[x] real"));
  });

  it("counts deeply nested tasks", () => {
    const text = "- [ ] a\n    - [ ] b\n\n        - [ ] c";
    expect(toggleTask(text, 2)).toBe(text.replace("[ ] c", "[x] c"));
  });

  it("keeps Windows line endings", () => {
    expect(toggleTask("- [ ] a\r\n- [ ] b\r\n", 1)).toBe("- [ ] a\r\n- [x] b\r\n");
  });
});

describe("continueTask", () => {
  it("starts the next task when Enter is pressed on a task line", () => {
    expect(continueTask("- [x] a", 7)).toEqual({ text: "- [x] a\n- [ ] ", caret: 14 });
    expect(continueTask("  * [ ] ab", 9)).toEqual({ text: "  * [ ] a\n  * [ ] b", caret: 18 });
  });

  it("adds an empty task above when Enter is pressed before the text of a task", () => {
    expect(continueTask("- [ ] a\n- [ ] b", 14)).toEqual({ text: "- [ ] a\n- [ ] \n- [ ] b", caret: 21 });
  });

  it("ends the list on an empty task, and ignores other lines", () => {
    expect(continueTask("- [ ] a\n- [ ] ", 14)).toEqual({ text: "- [ ] a\n", caret: 8 });
    expect(continueTask("plain", 5)).toBeNull();
    expect(continueTask("- [ ] a", 2)).toBeNull();
  });
});

describe("links", () => {
  it("accepts one web address, with an optional Markdown title", () => {
    expect(parseLink(" https://example.com/a?b=1 \n")).toEqual({ url: "https://example.com/a?b=1" });
    expect(parseLink("[My page](https://example.com/x)")).toEqual({ url: "https://example.com/x", title: "My page" });
  });

  it.each(["hello", "see https://example.com", "javascript:alert(1)", "file:///etc/passwd", "https://", "https://a.com\nhttps://b.com"])(
    "rejects %j",
    (text) => { expect(parseLink(text)).toBeNull(); },
  );

  it("falls back to the host name as title", () => {
    expect(linkTitle({ url: "https://www.example.com/a" })).toBe("example.com");
    expect(linkTitle({ url: "https://example.com", visualBoardTitle: "Mine" })).toBe("Mine");
    expect(linkTitle({ url: "not a url" })).toBe("not a url");
  });
});

it("reads the files dragged from the Obsidian file explorer of this vault", () => {
  const url = (file: string, vault = "My Vault") =>
    `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`;
  const text = [url("Notes/A & B"), url("Img/x+y.png"), url("Other", "Elsewhere"), "https://example.com", "junk"].join("\n");
  expect(parseDroppedFiles(text, "My Vault")).toEqual(["Notes/A & B", "Img/x+y.png"]);
  expect(parseDroppedFiles("", "My Vault")).toEqual([]);
});
