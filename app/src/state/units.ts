/**
 * ---------------------------------------------------------------------------------------------------
 * units.ts
 *
 * This device's choice of display units, remembered between launches.
 *
 * @module app/state/units
 * ---------------------------------------------------------------------------------------------------
 */

import type { UnitSystem } from '@field-form/shared';
import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';

const STORAGE_KEY = 'unitSystem';

/**
 * ---------------------------------------------------------------------------------------------------
 * Display units for this device, remembered between launches. Display only: every value is
 * stored in µm, so switching never changes data and the other device can use the other system.
 */
export const useUnits = create<{ system: UnitSystem; toggle(): void }>((set, get) => ({
  system: loadSavedSystem(),
  toggle: () => {
    const system: UnitSystem = get().system === 'imperial' ? 'metric' : 'imperial';
    try {
      Storage.setItemSync(STORAGE_KEY, system);
    } catch {
      // Not remembered after a restart, but the switch still applies now.
    }
    set({ system });
  },
}));

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the current display unit system.
 */
export const useUnitSystem = () => useUnits((state) => state.system);

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the saved unit system, or imperial if none was saved or storage cannot be read.
 */
function loadSavedSystem(): UnitSystem {
  try {
    return Storage.getItemSync(STORAGE_KEY) === 'metric' ? 'metric' : 'imperial';
  } catch {
    return 'imperial';
  }
}
