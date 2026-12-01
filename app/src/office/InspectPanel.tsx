/**
 * ---------------------------------------------------------------------------------------------------
 * InspectPanel.tsx
 *
 * The office's side panel: an overview of the space, or one wall or feature in detail.
 *
 * @module app/office/InspectPanel
 * ---------------------------------------------------------------------------------------------------
 */

import { formatArea, formatLength, layoutSummary, otherSystem, type Layout, type Slot } from '@field-form/shared';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useUnitSystem } from '../state/units';
import { CLOSURE_COLOR, CLOSURE_TEXT } from '../ui/closure';
import { COLOR } from '../ui/theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * The tapped wall or feature: a title and its measurements.
 */
export interface Selection {
  title: string;
  slots: Slot[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * What the inspector shows, and what it reports back.
 */
interface InspectPanelProps {
  layout: Layout;
  selection: Selection | null;
  activeKey: string | null;
  onPick: (key: string) => void;
  onClear: () => void;

  /** Comments for the selection, or for the whole space in the overview (Marcus's only write path). */
  comments: ReactNode;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Marcus's read-only inspector. With something selected it shows every measurement in ft-in and
 * mm with where it came from; otherwise the numbers he quotes from and whether they are complete.
 */
export function InspectPanel({ layout, selection, activeKey, onPick, onClear, comments }: InspectPanelProps) {
  const system = useUnitSystem();
  if (selection) {
    return (
      <ScrollView style={styles.panel} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{selection.title}</Text>
          <Pressable accessibilityRole="button" onPress={onClear} style={styles.close}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>
        {selection.slots.map((slot) => (
          <Pressable
            key={slot.key}
            accessibilityRole="button"
            onPress={() => onPick(slot.key)}
            style={[styles.row, slot.key === activeKey && styles.rowActive]}
          >
            <Text style={styles.label}>
              {slot.label.split(' · ')[1] ?? 'length'}
              {slot.optional ? ' (optional)' : ''}
            </Text>
            {slot.value !== null ? (
              <>
                <Text style={styles.value}>
                  {formatLength(slot.value, system, slot.detail)}{' '}
                  <Text style={styles.mm}>· {formatLength(slot.value, otherSystem(system), slot.detail)}</Text>
                </Text>
                <Text style={styles.meta}>
                  {[slot.dim?.source, slot.dim?.device, formatCaptureTime(slot.dim?.capturedAt), slot.dim?.capturedBy]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </>
            ) : (
              <Text style={styles.missing}>Not measured yet · sketch ~{formatLength(slot.estimateUm, system)}</Text>
            )}
          </Pressable>
        ))}
        {comments}
      </ScrollView>
    );
  }

  const summary = layoutSummary(layout);
  const remaining = summary.total - summary.measured;
  return (
    <ScrollView style={styles.panel} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Overview</Text>
      <Stat
        label={summary.areaSqUm === null ? 'Length' : 'Perimeter'}
        value={formatLength(summary.perimeterUm, system)}
      />
      {summary.areaSqUm !== null && <Stat label="Area" value={formatArea(summary.areaSqUm, system)} />}
      {summary.closure && (
        <Text style={[styles.closure, { color: CLOSURE_COLOR[summary.closure.level] }]}>
          Off by {formatLength(Math.abs(summary.closure.errorUm), system)} — {CLOSURE_TEXT[summary.closure.level]}
        </Text>
      )}
      <Text style={[styles.progress, summary.readyToQuote ? styles.ready : styles.notReady]}>
        {summary.total === 0
          ? 'Nothing to measure yet'
          : remaining
            ? `${remaining} measurement${remaining === 1 ? '' : 's'} still to take`
            : summary.readyToQuote
              ? `All ${summary.total} measured · ready to quote`
              : `All ${summary.total} measured`}
      </Text>
      {/* Everything else that blocks a quote, so "not ready" always says why. */}
      {summary.openComments > 0 && (
        <Text style={[styles.progress, styles.notReady]}>
          {summary.openComments} open comment{summary.openComments === 1 ? '' : 's'} to resolve
        </Text>
      )}
      {summary.misfitIds.length > 0 && (
        <Text style={[styles.progress, styles.notReady]}>
          {summary.misfitIds.length} feature{summary.misfitIds.length === 1 ? " doesn't" : "s don't"} fit the wall
        </Text>
      )}
      {summary.closure?.level === 'bad' && (
        <Text style={[styles.progress, styles.notReady]}>{"Shape doesn't close: re-measure before quoting"}</Text>
      )}
      <Text style={styles.hint}>Tap a wall, door or post to inspect or comment on it.</Text>
      {comments}
    </ScrollView>
  );
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One labelled number in the overview.
 */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats when a value was captured, to the second, or an empty string if unknown.
 */
function formatCaptureTime(timestamp?: number): string {
  return timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })
    : '';
}

const styles = StyleSheet.create({
  panel: { backgroundColor: COLOR.paper },
  content: { padding: 16, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 22, fontWeight: '800', color: COLOR.ink },
  close: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  closeText: { fontSize: 24, fontWeight: '800', color: COLOR.ink },
  row: { padding: 12, borderWidth: 2, borderColor: COLOR.line, borderRadius: 10, gap: 2 },
  rowActive: { borderColor: COLOR.active, borderWidth: 3 },
  label: { fontSize: 16, color: COLOR.muted, fontWeight: '700' },
  value: { fontSize: 26, fontWeight: '800', color: COLOR.ink },
  mm: { fontSize: 18, fontWeight: '600', color: COLOR.muted },
  meta: { fontSize: 14, color: COLOR.muted },
  missing: { fontSize: 18, color: COLOR.warn, fontWeight: '700' },
  closure: { fontSize: 18, fontWeight: '800' },
  progress: { fontSize: 18, fontWeight: '800' },
  ready: { color: COLOR.ok },
  notReady: { color: COLOR.warn },
  hint: { fontSize: 15, color: COLOR.muted, marginTop: 8 },
});
