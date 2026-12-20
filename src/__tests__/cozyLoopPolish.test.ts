import { describe, expect, it } from 'vitest';
import { VISITORS } from '../data/hatchery';
import domSource from '../ui/dom.ts?raw';
import gameSource from '../game.ts?raw';

// Regression guards for Worker A QA fixes (A-01..A-04). The UI is DOM/CSS only
// (Vitest runs in a node environment), so these assert the exact source-level contracts
// that were verified in a real browser with the QA harness (`qa/*.mjs` scripts).

describe('A-03 visitor postcards use a real short name', () => {
  it('every visitor exposes a distinct short name without the "the ..." title', () => {
    const shorts = VISITORS.map((v) => v.shortName);
    for (const v of VISITORS) {
      expect(typeof v.shortName).toBe('string');
      expect(v.shortName.length).toBeGreaterThan(1);
      expect(v.shortName.toLowerCase()).not.toContain('the');
      expect(v.shortName).not.toBe('Old');
    }
    expect(new Set(shorts).size).toBe(VISITORS.length);
    expect(VISITORS.find((v) => v.id === 'pell')?.shortName).toBe('Pell');
  });

  it('the visitor card uses visitor.shortName instead of splitting the display name', () => {
    expect(domSource).toContain('Postcards from ${visitor.shortName}');
    expect(domSource).not.toContain("visitor.name.split(' ')[0]");
  });
});

// Note: the A-01 Photo Studio layout fix is CSS-only and is guarded by the browser harness
// script `qa/bug-photo.mjs` (asserts the stamp preview does not intersect the frame row or
// action bar at 430x900, 390x844 and 768x1024 for every frame). Vitest's node environment
// does not expose raw CSS text, so it is not duplicated here.

describe('A-04 feeding an empty active tank never spends food', () => {
  it('onFeed guards tankFish.length === 0 before dropFoodAt', () => {
    const start = gameSource.indexOf('onFeed: () => {');
    expect(start).toBeGreaterThan(0);
    const end = gameSource.indexOf('onCollectAll:', start);
    expect(end).toBeGreaterThan(start);
    const block = gameSource.slice(start, end);
    const guard = block.indexOf('tankFish.length === 0');
    const drop = block.indexOf('dropFoodAt(');
    expect(guard).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(guard);
    expect(block).toContain('No fish in this tank to feed');
  });
});

describe('A-02 Escape while renaming only cancels the edit', () => {
  it('the nickname input Escape branch stops propagation before blurring', () => {
    const start = domSource.indexOf('private wireNickInput(');
    expect(start).toBeGreaterThan(0);
    const end = domSource.indexOf("input.addEventListener('blur'", start);
    expect(end).toBeGreaterThan(start);
    const block = domSource.slice(start, end);
    const escIdx = block.indexOf("e.key === 'Escape'");
    expect(escIdx).toBeGreaterThan(0);
    const branch = block.slice(escIdx, escIdx + 420);
    const stopIdx = branch.indexOf('e.stopPropagation()');
    const blurIdx = branch.indexOf('input.blur()');
    expect(stopIdx).toBeGreaterThanOrEqual(0);
    expect(blurIdx).toBeGreaterThan(stopIdx);
  });
});
