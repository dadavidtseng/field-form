/**
 * ---------------------------------------------------------------------------------------------------
 * ScreenHeader.tsx
 *
 * The top bar every screen shares.
 *
 * @module app/ui/ScreenHeader
 * ---------------------------------------------------------------------------------------------------
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HEADER_CONTROL_HEIGHT, TOUCH_TARGET, COLOR } from './theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * What the header shows.
 */
interface ScreenHeaderProps {
  title: string;

  /** Shows a back button when given. */
  onBack?: () => void;

  /** Controls on the right, e.g. the sync status. */
  right?: ReactNode;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Top bar: a glove-sized back button, a title, and optional controls on the right.
 */
export function ScreenHeader({ title, onBack, right }: ScreenHeaderProps) {
  return (
    <View style={styles.bar}>
      {onBack && (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
      )}
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 2,
    borderBottomColor: COLOR.line,
    backgroundColor: COLOR.paper,
  },
  // Wider than tall: still a glove-sized target (≥ 64 dp across) without a taller row.
  back: { width: TOUCH_TARGET, minHeight: HEADER_CONTROL_HEIGHT, justifyContent: 'center', alignItems: 'center' },
  backText: { fontSize: 44, lineHeight: 48, color: COLOR.ink, fontWeight: '700' },
  title: { flex: 1, fontSize: 24, fontWeight: '800', color: COLOR.ink },
  right: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
