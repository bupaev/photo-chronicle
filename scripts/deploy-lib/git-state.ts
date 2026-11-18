/**
 * Only committed code is deployed: the hash of what was deployed must name exactly the code that built the
 * site. A dirty tree is any change to a tracked file, or an untracked file in the folders that make the
 * build (untracked notes, scratch files and local content elsewhere do not count). Pure; `deploy.ts` runs git.
 */

const CODE_FOLDERS = ["src/", "pipeline/", "gate/", "scripts/", "integrations/", "public/"];

/** The problems in the lines of `git status --porcelain`; empty when the tree is clean for a deploy. */
export function dirtyTree(porcelain: string): string[] {
  const problems: string[] = [];
  for (const line of porcelain.split("\n")) {
    if (line.trim() === "") continue;
    const path = line.slice(3).replace(/^"|"$/g, "").split(" -> ").pop() ?? "";
    if (line.startsWith("??")) {
      if (CODE_FOLDERS.some((folder) => path.startsWith(folder))) problems.push(`untracked: ${path}`);
    } else if (!line.startsWith("!!")) {
      problems.push(`changed: ${path}`);
    }
  }
  return problems;
}

export type DeployRecord = { commit: string; deployedAt: string };
