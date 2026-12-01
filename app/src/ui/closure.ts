/**
 * ---------------------------------------------------------------------------------------------------
 * closure.ts
 *
 * How a closure check is shown, the same on the field and office screens.
 *
 * @module app/ui/closure
 * ---------------------------------------------------------------------------------------------------
 */

import type { ClosureLevel } from '@field-form/shared';
import { COLOR } from './theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * What each closure level tells the reader to do.
 */
export const CLOSURE_TEXT: Record<ClosureLevel, string> = {
  ok: 'closes ✓',
  warn: 'check a wall',
  bad: 're-measure',
};

/**
 * ---------------------------------------------------------------------------------------------------
 * The colour each closure level is shown in, alongside its text (never colour alone).
 */
export const CLOSURE_COLOR: Record<ClosureLevel, string> = { ok: COLOR.ok, warn: COLOR.warn, bad: COLOR.bad };
