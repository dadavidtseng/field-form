/**
 * ---------------------------------------------------------------------------------------------------
 * BigButton.tsx
 *
 * The app's primary button.
 *
 * @module app/ui/BigButton
 * ---------------------------------------------------------------------------------------------------
 */

import { Pressable, StyleSheet, Text } from 'react-native';
import { TOUCH_TARGET, COLOR } from './theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * What the button says and does.
 */
interface BigButtonProps {
  label: string;
  onPress: () => void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Primary button sized for gloved hands (at least 64 dp tall).
 */
export function BigButton({ label, onPress }: BigButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: COLOR.ink,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  pressed: { opacity: 0.7 },
  label: { color: COLOR.paper, fontSize: 22, fontWeight: '700' },
});
