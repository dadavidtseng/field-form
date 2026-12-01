/**
 * ---------------------------------------------------------------------------------------------------
 * MeasurePanel.tsx
 *
 * The panel for taking measurements: the armed slot, the tape button and the keypad button.
 *
 * @module app/field/MeasurePanel
 * ---------------------------------------------------------------------------------------------------
 */

import { formatLength, otherSystem, type ClosureCheck, type Slot, type Um, type UnitSystem } from '@field-form/shared';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useUnitSystem } from '../state/units';
import { CLOSURE_COLOR, CLOSURE_TEXT } from '../ui/closure';
import { TOUCH_TARGET, COLOR } from '../ui/theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * The armed slot, progress and closure, and what the panel reports back.
 */
interface MeasurePanelProps {
  slot: Slot | null;
  measuredCount: number;

  /** Which tool the big button stands in for: the tape, or calipers for fine detail. */
  deviceLabel: 'TAPE' | 'CALIPER';
  totalCount: number;

  /** What the simulated tool reads on its next press. */
  nextReading: Um;
  realisticError: boolean;
  closure: ClosureCheck | null;
  onTape: () => void;
  onManual: () => void;
  onEditNext: () => void;
  onToggleError: (enabled: boolean) => void;

  /** Short screens (phone landscape): smaller type and buttons so the panel fits beside the plan. */
  dense?: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * The armed slot and the two ways to fill it. The tape button stands in for the button on
 * the physical tape: one press, no screen precision needed, then the next slot arms itself.
 */
export function MeasurePanel({
  slot,
  measuredCount,
  deviceLabel,
  totalCount,
  nextReading,
  realisticError,
  closure,
  onTape,
  onManual,
  onEditNext,
  onToggleError,
  dense,
}: MeasurePanelProps) {
  const system = useUnitSystem();
  return (
    <View style={[styles.panel, dense && styles.panelDense]}>
      <View style={styles.info}>
        {slot ? (
          <>
            <Text style={styles.armed}>{slot.label}</Text>
            <Text style={[styles.value, dense && styles.valueDense]}>
              {slot.value !== null
                ? formatReading(slot.value, slot.detail, system)
                : `~${formatReading(slot.estimateUm, slot.detail, system)}`}
            </Text>
            <Text style={styles.meta}>
              {measuredCount} of {totalCount} measured ·{' '}
              {slot.value !== null ? 're-measuring' : 'waiting for a reading'}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.armed}>
              {measuredCount < totalCount ? 'Nothing selected' : `All ${totalCount} measured`}
            </Text>
            <Text style={styles.meta}>
              {measuredCount < totalCount
                ? `${totalCount - measuredCount} still to measure · tap a wall or feature to measure it`
                : 'Tap any wall or feature to re-measure it'}
            </Text>
          </>
        )}
        {closure && (
          <Text style={[styles.closure, { color: CLOSURE_COLOR[closure.level] }]}>
            {/* The size of the error comes first: it is the number Dana acts on. */}
            Off by {formatLength(Math.abs(closure.errorUm), system)} — {CLOSURE_TEXT[closure.level]}
          </Text>
        )}
        <View style={styles.sim}>
          <Pressable accessibilityRole="button" onPress={onEditNext} style={styles.simButton}>
            <Text style={styles.simText}>Next: {formatReading(nextReading, !!slot?.detail, system)} ✎</Text>
          </Pressable>
          <Text style={styles.simText}>Simulate tape error</Text>
          <Switch value={realisticError} onValueChange={onToggleError} />
        </View>
      </View>
      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tape reading"
          disabled={!slot}
          onPress={onTape}
          style={({ pressed }) => [
            styles.tape,
            dense && styles.tapeDense,
            !slot && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.tapeText, deviceLabel.length > 5 && styles.tapeTextLong]}>{deviceLabel}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!slot}
          onPress={onManual}
          style={({ pressed }) => [
            styles.manual,
            dense && styles.manualDense,
            !slot && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.manualText}>Type</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats a value in this device's units. Detail (caliper) values are fine enough that both systems
 * are shown (1/32" and 0.01 mm), since small differences matter there.
 */
function formatReading(um: Um, detail: boolean, system: UnitSystem): string {
  return detail
    ? `${formatLength(um, system, true)} · ${formatLength(um, otherSystem(system), true)}`
    : formatLength(um, system);
}

const styles = StyleSheet.create({
  panel: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderTopWidth: 3,
    borderTopColor: COLOR.active,
    backgroundColor: COLOR.paper,
  },
  info: { flex: 1, gap: 2 },
  armed: { fontSize: 20, fontWeight: '800', color: COLOR.ink },
  value: { fontSize: 34, fontWeight: '800', color: COLOR.ink },
  meta: { fontSize: 16, color: COLOR.muted },
  closure: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  sim: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  simButton: { minHeight: 44, justifyContent: 'center' },
  simText: { fontSize: 16, color: COLOR.muted, fontWeight: '700' },
  buttons: { gap: 10, alignItems: 'center' },
  tape: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: COLOR.active,
    borderWidth: 4,
    borderColor: COLOR.ink,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tapeText: { fontSize: 24, fontWeight: '900', color: COLOR.ink },
  tapeTextLong: { fontSize: 16 },
  manual: {
    minHeight: TOUCH_TARGET - 8,
    width: 104,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLOR.ink,
    justifyContent: 'center',
    alignItems: 'center',
  },
  manualText: { fontSize: 20, fontWeight: '800', color: COLOR.ink },
  panelDense: { paddingVertical: 8 },
  valueDense: { fontSize: 26 },
  tapeDense: { width: 84, height: 84, borderRadius: 42 },
  manualDense: { minHeight: 48, width: 84 },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
});
