/**
 * ---------------------------------------------------------------------------------------------------
 * Keypad.tsx
 *
 * The keypad for typing a length.
 *
 * @module app/field/Keypad
 * ---------------------------------------------------------------------------------------------------
 */

import { formatLength, parseLength, type Um } from '@field-form/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useUnitSystem } from '../state/units';
import { TOUCH_TARGET, COLOR } from '../ui/theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * The keys, row by row. Marks for feet, inches and fractions sit beside the digits.
 */
const KEY_ROWS = [
  ['7', '8', '9', '⌫'],
  ['4', '5', '6', "'"],
  ['1', '2', '3', '"'],
  ['-', '0', '/', '.'],
];

/**
 * ---------------------------------------------------------------------------------------------------
 * What the keypad is for, and what it reports back.
 */
interface KeypadProps {
  title: string;
  onSubmit: (um: Um) => void;
  onCancel: () => void;

  /**
   * Fill the parent (the landscape side column) and share its height between the key rows,
   * instead of a bottom sheet with fixed-height keys that would not fit a short screen.
   */
  fill?: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Full-width keypad for numbers read off a plan or called out by a teammate. Accepts what
 * people actually write (12' 4-3/8", 3/8", 150.5", 3760 mm) and shows how it was read before
 * it is saved, so a mistyped value is caught here rather than in the office.
 */
export function Keypad({ title, onSubmit, onCancel, fill }: KeypadProps) {
  const [text, setText] = useState('');
  const system = useUnitSystem();
  // A bare number means whatever this device displays: inches in ft-in mode, mm in metric.
  const parsed = parseLength(text, system === 'metric' ? 'mm' : 'in');

  const press = (key: string) => {
    if (key === '⌫') setText((current) => current.slice(0, -1));
    else setText((current) => current + key);
  };

  return (
    <View style={[styles.sheet, fill && styles.fill]}>
      {!fill && <Text style={styles.title}>{title}</Text>}
      {/* Filling a short landscape column: the title becomes a caption and the input and its
          reading share one line, leaving the height for the keys. */}
      <View style={[styles.display, fill && styles.displayFill]}>
        {fill && <Text style={styles.caption}>{title}</Text>}
        <Text style={[styles.input, fill && styles.inputFill]}>{text || ' '}</Text>
        <Text style={[styles.preview, fill && styles.previewFill, !parsed && text ? styles.bad : null]}>
          {text
            ? parsed !== null
              ? `= ${formatLength(parsed, system)}`
              : "Can't read that yet"
            : system === 'metric'
              ? 'e.g. 3760 (mm) or 3.76 m'
              : 'e.g. 12\' 4-3/8"'}
        </Text>
      </View>
      {KEY_ROWS.map((row) => (
        <View key={row.join()} style={[styles.row, fill && styles.rowFill]}>
          {row.map((label) => (
            <Key key={label} label={label} onPress={() => press(label)} />
          ))}
        </View>
      ))}
      <View style={[styles.row, fill && styles.rowFill]}>
        <Key label="mm" onPress={() => press(' mm')} />
        <Key label="Cancel" onPress={onCancel} />
        <Key label="Save" wide primary disabled={parsed === null} onPress={() => parsed !== null && onSubmit(parsed)} />
      </View>
    </View>
  );
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One key.
 */
function Key({
  label,
  onPress,
  wide,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  wide?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.key,
        wide && styles.wide,
        primary && styles.primary,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.keyText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 12,
    gap: 8,
    backgroundColor: COLOR.paper,
    borderTopWidth: 3,
    borderTopColor: COLOR.ink,
  },
  title: { fontSize: 20, fontWeight: '800', color: COLOR.ink },
  display: { borderWidth: 2, borderColor: COLOR.ink, borderRadius: 10, padding: 10 },
  input: { fontSize: 32, fontWeight: '800', color: COLOR.ink },
  preview: { fontSize: 18, color: COLOR.muted },
  bad: { color: COLOR.bad },
  // Keys stretch to their row's height; the row sets the glove-sized minimum.
  row: { flexDirection: 'row', gap: 8, minHeight: TOUCH_TARGET },
  fill: { top: 0, padding: 8, gap: 6 },
  displayFill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    paddingVertical: 4,
  },
  caption: { width: '100%', fontSize: 14, fontWeight: '700', color: COLOR.muted },
  inputFill: { fontSize: 24 },
  previewFill: { fontSize: 15 },
  // Rows share what height is left (about 48 dp each on a landscape phone), never below 36 dp.
  rowFill: { flex: 1, minHeight: 36, gap: 6 },
  key: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLOR.ink,
    justifyContent: 'center',
    alignItems: 'center',
  },
  wide: { flex: 2 },
  primary: { backgroundColor: COLOR.ink },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
  keyText: { fontSize: 26, fontWeight: '800', color: COLOR.ink },
  primaryText: { color: COLOR.paper },
});
