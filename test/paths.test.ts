import { expect, it } from "vitest";
import { availablePath, isInFolder } from "../src/core/paths";

const taken = (...paths: string[]) => (path: string) =>
  Promise.resolve(paths.some((p) => p.toLowerCase() === path.toLowerCase()));

it("keeps the name when it is free", async () => {
  expect(await availablePath("Boards", "Clip.md", taken())).toBe("Boards/Clip.md");
  expect(await availablePath("/", "Clip.md", taken())).toBe("Clip.md");
  expect(await availablePath("", "Clip.md", taken())).toBe("Clip.md");
});

it("numbers the name when it is taken, also when only the case differs", async () => {
  const exists = taken("Boards/clip.md", "Boards/Clip 1.md");
  expect(await availablePath("Boards", "Clip.md", exists)).toBe("Boards/Clip 2.md");
  expect(await availablePath("Boards", "v1.2.tar.gz", taken("Boards/v1.2.tar.gz"))).toBe("Boards/v1.2.tar 1.gz");
  expect(await availablePath("Boards", "README", taken("Boards/README"))).toBe("Boards/README 1");
});

it("tells files inside a folder from files beside it", () => {
  expect(isInFolder("Unsorted/a.md", "Unsorted")).toBe(true);
  expect(isInFolder("Unsorted/deep/a.md", "Unsorted")).toBe(true);
  expect(isInFolder("Unsorted 2/a.md", "Unsorted")).toBe(false);
  expect(isInFolder("a.md", "Unsorted")).toBe(false);
});
