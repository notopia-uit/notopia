const TREE_ROW_INDENT_BASE = 6;
const TREE_ROW_INDENT_PER_DEPTH = 14;
const TREE_ROW_INDENT_MAX = 48;
const TREE_ROW_NOTE_OFFSET = 20;

export function getTreeRowIndentation(depth: number, isFolder: boolean): number {
  const clampedDepth = Math.max(0, depth);
  const baseIndent = Math.min(
    TREE_ROW_INDENT_BASE + clampedDepth * TREE_ROW_INDENT_PER_DEPTH,
    TREE_ROW_INDENT_MAX
  );

  return isFolder ? baseIndent : baseIndent + TREE_ROW_NOTE_OFFSET;
}
