import { describe, expect, it } from 'vitest';

import { getTreeRowIndentation } from './tree-row-indentation';

describe('getTreeRowIndentation', () => {
  it('indents folders and offsets notes by depth', () => {
    expect(getTreeRowIndentation(0, true)).toBe(6);
    expect(getTreeRowIndentation(0, false)).toBe(26);
    expect(getTreeRowIndentation(1, true)).toBe(20);
    expect(getTreeRowIndentation(2, false)).toBe(54);
  });

  it('caps indentation for deep trees', () => {
    expect(getTreeRowIndentation(3, true)).toBe(48);
    expect(getTreeRowIndentation(10, true)).toBe(48);
    expect(getTreeRowIndentation(10, false)).toBe(68);
  });

  it('treats negative depth as the root level', () => {
    expect(getTreeRowIndentation(-2, true)).toBe(6);
  });
});
