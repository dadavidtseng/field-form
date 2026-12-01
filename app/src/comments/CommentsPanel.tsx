/**
 * ---------------------------------------------------------------------------------------------------
 * CommentsPanel.tsx
 *
 * The comment thread for one target, with one-tap tags for gloved hands.
 *
 * @module app/comments/CommentsPanel
 * ---------------------------------------------------------------------------------------------------
 */

import type { Comment, CommentTag } from '@field-form/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { BigButton } from '../ui/BigButton';
import { COLOR } from '../ui/theme';

/**
 * ---------------------------------------------------------------------------------------------------
 * The label on each one-tap tag chip.
 */
const TAG_LABEL: Record<CommentTag, string> = {
  verify: 'Verify',
  obstruction: 'Obstruction',
  out_of_square: 'Out of square',
  damage: 'Damage',
};

/**
 * ---------------------------------------------------------------------------------------------------
 * What the panel shows, and what it reports back.
 */
interface CommentsPanelProps {
  title: string;
  comments: Comment[];

  /** A new comment: a tag, some text, or both. */
  onAdd: (tag: CommentTag | undefined, text: string | undefined) => void;

  /** Resolve or reopen a comment. */
  onToggle: (id: string, resolved: boolean) => void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Two-way notes pinned to one wall, feature or the whole space. A tag is one tap (gloves);
 * text is optional. Either side can resolve or reopen, and comments never change geometry.
 */
export function CommentsPanel({ title, comments, onAdd, onToggle }: CommentsPanelProps) {
  const [tag, setTag] = useState<CommentTag | undefined>();
  const [text, setText] = useState('');
  const trimmed = text.trim();

  const send = () => {
    if (!tag && !trimmed) return;
    onAdd(tag, trimmed || undefined);
    setTag(undefined);
    setText('');
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>{title}</Text>
      {comments.length === 0 && <Text style={styles.empty}>No comments yet.</Text>}
      {comments.map((comment) => (
        <View key={comment.id} style={[styles.comment, comment.resolved && styles.resolved]}>
          <View style={styles.commentMain}>
            <Text style={styles.commentText}>
              {comment.tag ? <Text style={styles.tag}>{TAG_LABEL[comment.tag]}</Text> : null}
              {comment.tag && comment.text ? ' · ' : ''}
              {comment.text}
            </Text>
            <Text style={styles.meta}>
              {comment.by === 'field' ? 'Field' : 'Office'} · {formatTime(comment.at)}
              {comment.resolved ? ' · resolved' : ''}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => onToggle(comment.id, !comment.resolved)}
            style={styles.toggle}
          >
            <Text style={styles.toggleText}>{comment.resolved ? 'Reopen' : 'Resolve'}</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.tags}>
        {(Object.keys(TAG_LABEL) as CommentTag[]).map((chipTag) => (
          <Pressable
            key={chipTag}
            accessibilityRole="button"
            accessibilityState={{ selected: tag === chipTag }}
            onPress={() => setTag(tag === chipTag ? undefined : chipTag)}
            style={[styles.tagChip, tag === chipTag && styles.tagChipActive]}
          >
            <Text style={styles.tagChipText}>{TAG_LABEL[chipTag]}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Add a note (optional)"
        placeholderTextColor={COLOR.muted}
        style={styles.input}
        maxLength={500}
        returnKeyType="send"
        onSubmitEditing={send}
      />
      <BigButton label="Send comment" onPress={send} />
    </View>
  );
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats a timestamp as a short local time, e.g. "3:07 PM".
 */
function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  title: { fontSize: 20, fontWeight: '800', color: COLOR.ink },
  empty: { fontSize: 16, color: COLOR.muted },
  comment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderWidth: 2,
    borderColor: COLOR.warn,
    borderRadius: 10,
  },
  resolved: { borderColor: COLOR.line, opacity: 0.6 },
  commentMain: { flex: 1 },
  commentText: { fontSize: 17, color: COLOR.ink },
  tag: { fontWeight: '800' },
  meta: { fontSize: 13, color: COLOR.muted, marginTop: 2 },
  toggle: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 2, borderRadius: 10 },
  toggleText: { fontSize: 15, fontWeight: '800', color: COLOR.ink },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagChip: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: COLOR.ink,
    justifyContent: 'center',
  },
  tagChipActive: { backgroundColor: COLOR.active, borderWidth: 3 },
  tagChipText: { fontSize: 16, fontWeight: '800', color: COLOR.ink },
  input: {
    minHeight: 48,
    borderWidth: 2,
    borderColor: COLOR.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 17,
    color: COLOR.ink,
  },
});
