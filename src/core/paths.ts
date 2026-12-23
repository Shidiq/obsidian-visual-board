/** Finds a free path in a folder, numbering the name like Obsidian does: "Clip 1.md". */
export async function availablePath(
  folder: string,
  fileName: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string> {
  const prefix = folder === "" || folder === "/" ? "" : `${folder}/`;
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot) : "";
  let path = `${prefix}${fileName}`;
  for (let i = 1; await exists(path); i++) path = `${prefix}${base} ${i}${extension}`;
  return path;
}

export const isInFolder = (path: string, folder: string): boolean => path.startsWith(`${folder}/`);

export const baseName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.(md|canvas)$/, "");
