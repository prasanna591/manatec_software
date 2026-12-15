import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Pressable,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { usePendingTrainingFeedback, useSubmitTrainingFeedback } from '../api/hooks';
import type { FeedbackQuestion, TrainingFeedbackPending } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  PageHeader,
  ScreenSkeleton,
  StatStrip,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, radius, spacing, typography } from '../theme';

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function questionInput(
  q: FeedbackQuestion,
  value: string,
  onChange: (v: string) => void,
): React.ReactNode {
  const isRequired = q.required ? ' *' : '';
  switch (q.type) {
    case 'rating':
      return (
        <View style={styles.ratingRow}>
          <Text style={styles.questionLabel}>{q.question}{isRequired}</Text>
          <View style={styles.ratingStars}>
            {[1, 2, 3, 4, 5].map((star) => (
              <PressableRating
                key={star}
                star={star}
                selected={Number(value || 0) >= star}
                onPress={() => onChange(String(star))}
              />
            ))}
          </View>
        </View>
      );
    case 'boolean':
      return (
        <View style={styles.booleanRow}>
          <Text style={styles.questionLabel}>{q.question}{isRequired}</Text>
          <View style={styles.booleanButtons}>
            <OptionButton
              label="Yes"
              selected={value === 'true'}
              onPress={() => onChange('true')}
            />
            <OptionButton
              label="No"
              selected={value === 'false'}
              onPress={() => onChange('false')}
            />
          </View>
        </View>
      );
    case 'choice':
      return (
        <View style={styles.choiceRow}>
          <Text style={styles.questionLabel}>{q.question}{isRequired}</Text>
          {q.options.map((opt) => (
            <OptionButton
              key={opt}
              label={opt}
              selected={value === opt}
              onPress={() => onChange(opt)}
            />
          ))}
        </View>
      );
    default: // text
      return (
        <View style={styles.textRow}>
          <Text style={styles.questionLabel}>{q.question}{isRequired}</Text>
          <TextInput
            style={styles.textInput}
            value={value}
            onChangeText={onChange}
            placeholder="Type your answer…"
            multiline
            numberOfLines={3}
          />
        </View>
      );
  }
}

interface PressableRatingProps {
  star: number;
  selected: boolean;
  onPress: () => void;
}

function PressableRating({ star, selected, onPress }: PressableRatingProps) {
  return (
    <Pressable
      style={[
        styles.ratingStar,
        selected && { borderColor: colors.warn },
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Rate ${star} star${star > 1 ? 's' : ''}`}
    >
      <Ionicons
        name={selected ? 'star' : 'star-outline'}
        size={24}
        color={selected ? colors.warn : colors.muted}
      />
    </Pressable>
  );
}

interface OptionButtonProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

function OptionButton({ label, selected, onPress }: OptionButtonProps) {
  return (
    <Pressable
      style={[
        styles.optionButton,
        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text
        style={[
          styles.optionButtonText,
          selected && { color: '#ffffff' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function TrainingFeedbackScreen() {
  const { can } = useAuth();
  const canView = can('Training', 'view');

  const pendingQuery = usePendingTrainingFeedback({ enabled: canView });
  const submitFeedback = useSubmitTrainingFeedback();

  const pending = pendingQuery.data ?? [];
  const loading = pendingQuery.isLoading;
  const refreshing = !loading && pendingQuery.isFetching;

  const refresh = useCallback(() => void pendingQuery.refetch(), [pendingQuery.refetch]);
  useRefreshOnFocus(refresh);

  const [forms, setForms] = useState<Map<number, TrainingFeedbackPending>>(new Map());
  const [answers, setAnswers] = useState<Map<number, Map<string, string | number | boolean>>>(
    new Map(),
  );
  const [submitting, setSubmitting] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<number | null>(null);

  // Keep existing answers when a refetch returns the same pending forms; only
  // initialize question slots that have not been seen yet.
  useEffect(() => {
    setForms(new Map(pending.map((f) => [f.form_id, f])));
    setAnswers((prev) => {
      const pendingIds = new Set(pending.map((f) => f.form_id));
      const next = new Map(prev);
      for (const id of [...next.keys()]) {
        if (!pendingIds.has(id)) next.delete(id);
      }
      for (const f of pending) {
        const questionAnswers = new Map(next.get(f.form_id) ?? []);
        for (const q of f.questions) {
          if (!questionAnswers.has(q.id)) questionAnswers.set(q.id, '');
        }
        next.set(f.form_id, questionAnswers);
      }
      return next;
    });
  }, [pending]);

  const busy = submitting !== null || submitFeedback.isPending;
  const error =
    pendingQuery.error?.message ?? submitFeedback.error?.message ?? null;

  const formList = Array.from(forms.values());

  const answerFor = (
    formId: number,
    questionId: string,
  ): string | number | boolean => {
    return answers.get(formId)?.get(questionId) ?? '';
  };

  const setAnswer = (formId: number, questionId: string, value: string | number | boolean) => {
    setAnswers((prev) => {
      const formAnswers = new Map(prev.get(formId) ?? []);
      formAnswers.set(questionId, value);
      return new Map(prev).set(formId, formAnswers);
    });
  };

  const isFormComplete = (f: TrainingFeedbackPending): boolean => {
    const formAnswers = answers.get(f.form_id);
    if (!formAnswers) return false;
    return f.questions.every((q) => {
      if (!q.required) return true;
      const v = formAnswers.get(q.id);
      return v !== undefined && v !== null && v !== '';
    });
  };

  const submit = async (formId: number) => {
    const f = forms.get(formId);
    if (!f) return;
    if (!isFormComplete(f)) return;

    setSubmitting(formId);
    try {
      const answersObj: Record<string, string | number | boolean> = {};
      for (const q of f.questions) {
        const v = answers.get(formId)?.get(q.id);
        if (v !== undefined) answersObj[q.id] = v;
      }
      await submitFeedback.mutateAsync({
        form_id: formId,
        session_id: f.session_id,
        answers: answersObj,
      });
      setSubmitted(formId);
      // Remove from pending UI
      const next = new Map(forms);
      next.delete(formId);
      setForms(next);
    } catch {
      // error rendered via banner
    } finally {
      setSubmitting(null);
    }
  };

  if (!canView) return null;
  if (loading) return <ScreenSkeleton label="Loading feedback forms" rows={4} />;

  if (formList.length === 0) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} tintColor={colors.primary} onRefresh={refresh} />
        }
      >
        {error ? <ErrorBanner message={error} onRetry={refresh} /> : null}
        <EmptyState
          title="No pending feedback"
          hint="You have no training feedback forms to complete."
        />
      </ScrollView>
    );
  }

  return (
    <FlatList
      style={styles.screen}
      data={formList}
      keyExtractor={(item) => String(item.form_id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
      ListHeaderComponent={
        <View style={styles.header}>
          {error ? <ErrorBanner message={error} onRetry={refresh} /> : null}
          <PageHeader
            eyebrow="My Work"
            title="Training Feedback"
            subtitle="Complete the feedback form for each training session you attended."
          />
          <StatStrip
            items={[
              { label: 'Pending forms', value: formList.length, icon: 'chatbubble-outline', tone: colors.primary },
              { label: 'Ready', value: formList.filter((f) => isFormComplete(f)).length, icon: 'checkmark-circle-outline', tone: colors.ok },
              { label: 'Questions', value: formList.reduce((sum, f) => sum + f.questions.length, 0), icon: 'list-outline', tone: colors.info },
            ]}
          />
        </View>
      }
      renderItem={({ item }) => {
        const complete = isFormComplete(item);
        return (
          <Card key={item.form_id} style={styles.card} level={2}>
            <View style={styles.cardHeader}>
              <View style={styles.flex}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.cardMeta}>
                  {item.session_title} · {item.session_topic}
                </Text>
                <Text style={styles.cardMeta}>
                  {shortDate(item.scheduled_at)}
                </Text>
              </View>
              <Badge
                label={complete ? 'Ready to submit' : 'Incomplete'}
                color={complete ? colors.ok : colors.warn}
              />
            </View>

            <ScrollView
              style={styles.formScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.formContent}
            >
              {item.questions.map((q) => (
                <View key={q.id} style={styles.questionBlock}>
                  {questionInput(
                    q,
                    String(answerFor(item.form_id, q.id) ?? ''),
                    (v) => setAnswer(item.form_id, q.id, v),
                  )}
                </View>
              ))}
            </ScrollView>

            <View style={styles.cardFooter}>
              <Text style={styles.submitHint}>
                {complete ? 'All required questions answered.' : 'Please answer all required questions.'}
              </Text>
              <Button
                label="Submit Feedback"
                onPress={() => void submit(item.form_id)}
                loading={submitting === item.form_id || submitFeedback.isPending}
                disabled={!complete || submitting === item.form_id || submitFeedback.isPending}
                variant="primary"
                style={styles.submitButton}
              />
              {submitted === item.form_id ? (
                <Text style={styles.submittedText}>✓ Submitted</Text>
              ) : null}
            </View>
          </Card>
        );
      }}
      ListEmptyComponent={
        <EmptyState
          title="No pending feedback"
          hint="You have no training feedback forms to complete."
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  list: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  subtitle: {
    ...typography.bodyMuted,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  card: { marginBottom: spacing.md },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  flex: { flex: 1 },
  cardTitle: { ...typography.section, marginBottom: 2 },
  cardMeta: { ...typography.caption, color: colors.textLight, marginBottom: 1 },
  formScroll: { flex: 1 },
  formContent: { paddingBottom: spacing.md },
  questionBlock: { marginBottom: spacing.md },
  questionLabel: {
    ...typography.body,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  ratingRow: { gap: spacing.sm },
  ratingStars: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  ratingStar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  booleanRow: { gap: spacing.sm },
  booleanButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  choiceRow: { gap: spacing.sm },
  textRow: { gap: spacing.sm },
  textInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    minHeight: 80,
    textAlignVertical: 'top',
    color: colors.text,
    backgroundColor: '#ffffff',
  },
  optionButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minWidth: 80,
    alignItems: 'center',
  },
  optionButtonText: { ...typography.body, color: colors.text },
  cardFooter: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  submitHint: {
    ...typography.caption,
    color: colors.textLight,
  },
  submitButton: { flex: 1 },
  submittedText: {
    ...typography.caption,
    color: colors.ok,
    fontWeight: '700',
    marginLeft: spacing.sm,
  },
});
