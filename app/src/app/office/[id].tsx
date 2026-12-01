/**
 * ---------------------------------------------------------------------------------------------------
 * [id].tsx
 *
 * @module app/app/office/[id]
 * ---------------------------------------------------------------------------------------------------
 */

import {
  featureNames,
  hitTest,
  measureGuide,
  measureSlots,
  type CommentTarget,
  type Hit,
  type Point,
} from '@field-form/shared';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LayoutCanvas } from '../../canvas/LayoutCanvas';
import { CommentsPanel } from '../../comments/CommentsPanel';
import { commentsOn, pinsFor } from '../../comments/targets';
import { InspectPanel, type Selection } from '../../office/InspectPanel';
import { useChangeFlash } from '../../office/useChangeFlash';
import { useFollowField, useFollowStore } from '../../state/follow';
import { useLayoutIndex } from '../../sync/useLayoutIndex';
import { useLayoutSync } from '../../sync/useLayoutSync';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { StatusBadge } from '../../ui/StatusBadge';
import { BREAKPOINTS, COLOR } from '../../ui/theme';

const TAP_RADIUS_PX = 24;

/**
 * ---------------------------------------------------------------------------------------------------
 * Marcus's read-only view of one layout, live from the field.
 */
export default function OfficeLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sync = useLayoutSync(id, 'office');
  const layout = sync.view;
  const { layouts } = useLayoutIndex('office');
  const follow = useFollowStore((state) => state.follow);
  const setFollow = useFollowStore((state) => state.setFollow);
  const [hit, setHit] = useState<Hit | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const flashIds = useChangeFlash(layout);
  // iPad-class widths (and phones in landscape) get a side panel; narrow screens get it below.
  const wide = useWindowDimensions().width >= BREAKPOINTS.sideBySideFrom;
  useFollowField(layouts, id);

  // Field devices on this space right now; wording scales from one crew lead to a whole crew.
  const inField = sync.presence.field;
  const liveText = inField === 0 ? null : inField === 1 ? '● Field editing' : `● ${inField} in the field`;
  const slots = useMemo(() => (layout ? measureSlots(layout) : []), [layout]);

  // What the tapped element's panel shows. Rebuilt on every change, so values update live.
  const selection: Selection | null = useMemo(() => {
    if (!layout || !hit) return null;
    if (hit.kind === 'feature') {
      const own = slots.filter((s) => s.target.kind === 'feature' && s.target.featureId === hit.id);
      return own.length ? { title: featureNames(layout)[hit.id] ?? 'Feature', slots: own } : null;
    }
    const closing = hit.id === layout.outline.closingWallId;
    const own = slots.filter((s) => (closing ? s.target.kind === 'closing' : s.key === `wall:${hit.id}`));
    return own[0] ? { title: own[0].label, slots: own } : null;
  }, [layout, hit, slots]);

  const active = selection?.slots.find((s) => s.key === activeKey) ?? selection?.slots[0] ?? null;

  // Comments follow the tapped wall or feature; with nothing tapped they are about the space.
  const commentTarget: CommentTarget =
    layout && selection && hit
      ? hit.kind === 'feature'
        ? { kind: 'feature', featureId: hit.id }
        : { kind: 'wall', wallId: hit.id }
      : null;
  const comments = layout ? (
    <CommentsPanel
      title={selection ? 'Comments' : 'Comments on this space'}
      comments={commentsOn(layout, commentTarget)}
      onAdd={(tag, text) =>
        sync.submit({
          t: 'comment.add',
          comment: {
            id: randomUUID(),
            target: commentTarget,
            tag,
            text,
            by: 'office',
            at: Date.now(),
            resolved: false,
          },
        })
      }
      onToggle={(commentId, resolved) => sync.submit({ t: 'comment.resolve', id: commentId, resolved })}
    />
  ) : null;

  const onTap = (point: Point, umPerPx: number) => {
    if (!layout) return;
    setHit(hitTest(layout, point, TAP_RADIUS_PX * umPerPx));
    setActiveKey(null);
  };

  const canvas = (
    <LayoutCanvas
      layout={layout}
      selectedId={selection ? (hit?.id ?? null) : null}
      flashIds={flashIds}
      onTap={onTap}
      guide={layout && active ? measureGuide(layout, active.target) : null}
      pins={layout ? pinsFor(layout) : undefined}
    />
  );

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScreenHeader
        title={layout?.name ?? 'Loading…'}
        onBack={() => router.back()}
        right={
          <>
            {liveText && <Text style={styles.live}>{liveText}</Text>}
            <View style={styles.follow}>
              <Text style={styles.followText}>Follow</Text>
              <Switch value={follow} onValueChange={setFollow} />
            </View>
            <StatusBadge status={sync.status} pending={sync.pendingCount} />
          </>
        }
      />
      {layout?.archived ? (
        <>
          {canvas}
          <Text style={styles.deleted}>Deleted in the field</Text>
        </>
      ) : (
        <View style={[styles.body, wide && styles.bodyWide]}>
          <View style={styles.canvasArea}>
            {canvas}
            {layout && layout.outline.walls.length === 0 && (
              <Text style={styles.hint}>Waiting for the field to draw this space…</Text>
            )}
          </View>
          {layout && layout.outline.walls.length > 0 && (
            <View style={wide ? styles.sidePanel : styles.bottomPanel}>
              <InspectPanel
                layout={layout}
                selection={selection}
                activeKey={active?.key ?? null}
                onPick={setActiveKey}
                onClear={() => setHit(null)}
                comments={comments}
              />
            </View>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLOR.paper },
  body: { flex: 1 },
  bodyWide: { flexDirection: 'row' },
  canvasArea: { flex: 1 },
  sidePanel: { width: 360, borderLeftWidth: 2, borderLeftColor: COLOR.line },
  bottomPanel: { maxHeight: '45%', borderTopWidth: 2, borderTopColor: COLOR.line },
  live: { fontSize: 18, fontWeight: '800', color: COLOR.ok },
  follow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  followText: { fontSize: 18, fontWeight: '700', color: COLOR.ink },
  deleted: {
    padding: 16,
    fontSize: 22,
    fontWeight: '800',
    color: COLOR.bad,
    textAlign: 'center',
    borderTopWidth: 3,
    borderTopColor: COLOR.bad,
  },
  hint: { position: 'absolute', bottom: 48, alignSelf: 'center', fontSize: 20, color: COLOR.muted },
});
