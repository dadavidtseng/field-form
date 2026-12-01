/**
 * ---------------------------------------------------------------------------------------------------
 * useChangeFlash.ts
 *
 * Briefly highlights what the field just changed, on the office screen.
 *
 * @module app/office/useChangeFlash
 * ---------------------------------------------------------------------------------------------------
 */

import type { Layout } from '@field-form/shared';
import { useEffect, useState } from 'react';

const FLASH_MS = 1200;
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the ids of walls and features that just changed, cleared after a moment. The first load
 * flashes nothing.
 */
export function useChangeFlash(layout: Layout | null): ReadonlySet<string> {
  const [previous, setPrevious] = useState(layout);
  const [flash, setFlash] = useState<ReadonlySet<string>>(NO_IDS);

  // Adjusting state when a prop changes is done during render (React's documented pattern),
  // not in an effect, so the flash appears in the same frame as the change.
  if (layout !== previous) {
    setPrevious(layout);
    const changed = previous && layout ? changedIds(previous, layout) : NO_IDS;
    if (changed.size) setFlash(changed);
  }

  useEffect(() => {
    if (!flash.size) return;
    const timer = setTimeout(() => setFlash(NO_IDS), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  return flash;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns walls and features whose object changed. The reducer keeps unchanged ones as the same
 * objects, so a reference check is enough.
 */
function changedIds(previous: Layout, next: Layout): Set<string> {
  const changed = new Set<string>();
  const previousWalls = new Map(previous.outline.walls.map((wall) => [wall.id, wall]));
  for (const wall of next.outline.walls) if (previousWalls.get(wall.id) !== wall) changed.add(wall.id);
  const closingId = next.outline.closingWallId;
  if (
    closingId &&
    (previous.outline.closingWallId !== closingId || previous.outline.closingLength !== next.outline.closingLength)
  ) {
    changed.add(closingId);
  }
  for (const feature of Object.values(next.features)) {
    if (previous.features[feature.id] !== feature) changed.add(feature.id);
  }
  return changed;
}
