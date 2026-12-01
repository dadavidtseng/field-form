/**
 * ---------------------------------------------------------------------------------------------------
 * StatusBadge.tsx
 *
 * The sync status shown in every screen header.
 *
 * @module app/ui/StatusBadge
 * ---------------------------------------------------------------------------------------------------
 */

import { StyleSheet, Text, View } from 'react-native';
import type { SyncStatus } from '../sync/SyncClient';
import { HEADER_CONTROL_HEIGHT, HEADER_CONTROL_RADIUS, COLOR } from './theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * The symbol and word for each sync status.
 */
const STATUS_LABEL: Record<SyncStatus, string> = {
  connecting: '○ Connecting',
  syncing: '◐ Syncing',
  online: '● Synced',
  offline: '○ Offline',
};

/**
 * ---------------------------------------------------------------------------------------------------
 * What the badge reports.
 */
interface StatusBadgeProps {
  status: SyncStatus;

  /** Edits not yet confirmed by the server. */
  pending: number;

  /** Phones: symbol (+ pending count) only, so the screen title keeps its room. */
  compact?: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Sync status that never blocks work. Text + symbol, never colour alone, so it reads in bright sun.
 */
export function StatusBadge({ status, pending, compact }: StatusBadgeProps) {
  const fullText = status === 'online' && pending > 0 ? `◐ Pending ${pending}` : STATUS_LABEL[status];
  const text = compact
    ? status === 'online' && pending > 0
      ? `◐ ${pending}`
      : STATUS_LABEL[status].split(' ')[0]
    : fullText;
  const tint =
    status === 'online' ? (pending > 0 ? COLOR.warn : COLOR.ok) : status === 'offline' ? COLOR.bad : COLOR.muted;
  return (
    <View style={[styles.badge, { borderColor: tint }]} accessibilityLabel={fullText}>
      <Text style={[styles.text, { color: tint }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    // minHeight, not height: very large system font sizes grow the badge instead of clipping it.
    minHeight: HEADER_CONTROL_HEIGHT,
    minWidth: HEADER_CONTROL_HEIGHT,
    borderWidth: 2,
    borderRadius: HEADER_CONTROL_RADIUS,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: { fontSize: 18, fontWeight: '700' },
});
