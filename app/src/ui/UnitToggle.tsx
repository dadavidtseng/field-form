/**
 * ---------------------------------------------------------------------------------------------------
 * UnitToggle.tsx
 *
 * The header button that switches display units.
 *
 * @module app/ui/UnitToggle
 * ---------------------------------------------------------------------------------------------------
 */

import { Pressable, StyleSheet, Text } from 'react-native';
import { useUnits } from '../state/units';
import { HEADER_CONTROL_HEIGHT, HEADER_CONTROL_RADIUS, COLOR } from './theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * Switches this device between ft-in and metric display.
 */
export function UnitToggle() {
  const system = useUnits((state) => state.system);
  const toggle = useUnits((state) => state.toggle);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Units: ${system === 'imperial' ? 'feet and inches' : 'metric'}. Tap to switch.`}
      onPress={toggle}
      style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
    >
      <Text style={styles.text}>{system === 'imperial' ? 'ft-in' : 'mm'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toggle: {
    minHeight: HEADER_CONTROL_HEIGHT,
    minWidth: HEADER_CONTROL_HEIGHT,
    paddingHorizontal: 12,
    borderWidth: 2,
    borderColor: COLOR.ink,
    borderRadius: HEADER_CONTROL_RADIUS,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: { opacity: 0.6 },
  text: { fontSize: 18, fontWeight: '800', color: COLOR.ink },
});
