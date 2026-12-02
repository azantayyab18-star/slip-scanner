import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen } from '@/components/ui/Screen';
import { VatBadge } from '@/components/receipt/VatBadge';
import {
  listOrganizationMembers,
  listSharedReceipts,
  type OrganizationMember,
  type SharedReceipt,
} from '@/services/receiptSync';
import { renameMember } from '@/services/orgApi';
import { useApp, useMoney } from '@/state/AppState';
import { colors, fonts, radius, spacing } from '@/theme/tokens';

interface MemberSection {
  member: OrganizationMember;
  name: string;
  receipts: SharedReceipt[];
}

function SlipRow({ receipt }: { receipt: SharedReceipt }) {
  const money = useMoney();
  const { payload } = receipt;
  const vat = payload.vat;
  const hasVat = vat !== null && payload.vatStatus !== 'not_identified';
  const date = payload.date ?? new Date(receipt.createdAt).toLocaleDateString();

  return (
    <View style={styles.slip}>
      <View style={styles.slipTop}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong" numberOfLines={2}>
            {payload.merchant || 'Unknown merchant'}
          </AppText>
          <AppText variant="caption" tone="muted">
            {date}
          </AppText>
        </View>
        <AppText variant="bodyStrong" style={styles.total}>
          {money(payload.total, payload.currency)}
        </AppText>
      </View>
      <View style={styles.vatRow}>
        {hasVat ? (
          <>
            <VatBadge status={payload.vatStatus} />
            <AppText variant="heading" style={styles.vatAmount}>
              {money(vat, payload.currency)}
            </AppText>
          </>
        ) : (
          <>
            <VatBadge status="not_identified" />
            <AppText variant="bodyStrong" tone="muted">
              VAT not identified
            </AppText>
          </>
        )}
      </View>
    </View>
  );
}

function MemberCard({
  section,
  expanded,
  isAdmin,
  onToggle,
  onRename,
}: {
  section: MemberSection;
  expanded: boolean;
  isAdmin: boolean;
  onToggle: () => void;
  onRename: () => void;
}) {
  const slipCount = section.receipts.length;
  return (
    <Card padded={false} style={styles.memberCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[section.name, `${slipCount} saved slips`].join(', ')}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => [styles.memberHeader, pressed && { backgroundColor: colors.surfaceSunken }]}
      >
        <View style={styles.memberIcon}>
          <Icon name="person-outline" size={18} color={colors.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {section.name}
          </AppText>
          <AppText variant="caption" tone="muted">
            {slipCount === 0 ? 'No saved slips' : `${slipCount} saved ${slipCount === 1 ? 'slip' : 'slips'}`}
          </AppText>
        </View>
        <View style={styles.rowActions}>
          {isAdmin && !section.member.displayName ? (
            <AppText variant="caption" tone="subtle" numberOfLines={1}>
              Add name
            </AppText>
          ) : null}
          {isAdmin ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rename ${section.name}`}
              hitSlop={8}
              onPress={(event) => {
                event.stopPropagation();
                onRename();
              }}
              style={({ pressed }) => [styles.editButton, pressed && { opacity: 0.7 }]}
            >
              <Icon name="pencil" size={16} color={colors.accentInk} />
            </Pressable>
          ) : null}
          <Icon name={expanded ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.inkSubtle} />
        </View>
      </Pressable>
      {expanded ? (
        <View style={styles.memberBody}>
          <AppText variant="caption" tone="muted">
            {section.member.email}
          </AppText>
          {slipCount === 0 ? (
            <AppText variant="caption" tone="subtle">
              No saved slips yet
            </AppText>
          ) : (
            section.receipts.map((receipt) => <SlipRow key={receipt.id} receipt={receipt} />)
          )}
        </View>
      ) : null}
    </Card>
  );
}

export default function OrganizationReceipts() {
  const { organizationId, organizationName, organizationRole } = useApp();
  const [sections, setSections] = useState<MemberSection[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MemberSection | null>(null);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);

  const load = useCallback(async () => {
    if (!organizationId) return;
    try {
      const [members, receipts] = await Promise.all([
        listOrganizationMembers(organizationId),
        listSharedReceipts(organizationId),
      ]);
      const byOwner = new Map<string, SharedReceipt[]>();
      for (const receipt of receipts) {
        const owned = byOwner.get(receipt.ownerId) ?? [];
        owned.push(receipt);
        byOwner.set(receipt.ownerId, owned);
      }
      setSections(
        members.map((member) => ({
          member,
          name: member.displayName ?? member.email,
          receipts: byOwner.get(member.userId) ?? [],
        })),
      );
      setError(null);
    } catch (loadError) {
      setError((loadError as Error).message || 'Could not load organization receipts.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  const refresh = () => {
    setLoading(true);
    setError(null);
    void load();
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial async load synchronizes remote receipt data.
    void load();
  }, [load]);

  const toggle = (memberId: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const openRename = (section: MemberSection) => {
    setEditing(section);
    setDraftName(section.member.displayName ?? '');
    setRenameError(null);
    setNameFocused(false);
  };

  const closeRename = () => {
    if (saving) return;
    setEditing(null);
    setDraftName('');
    setRenameError(null);
    setNameFocused(false);
  };

  const saveRename = async () => {
    if (!editing) return;
    const memberName = draftName.replace(/\s+/g, ' ').trim();
    if (!memberName) {
      setRenameError('Enter a member name.');
      return;
    }
    setSaving(true);
    setRenameError(null);
    try {
      const updated = await renameMember(editing.member.userId, memberName);
      setSections((current) => current.map((section) => (
        section.member.userId === updated.id
          ? {
            ...section,
            name: updated.name,
            member: { ...section.member, displayName: updated.name, email: updated.email },
          }
          : section
      )));
      setEditing(null);
      setDraftName('');
    } catch (renameFailure) {
      setRenameError((renameFailure as Error).message || 'Could not rename the member.');
    } finally {
      setSaving(false);
    }
  };

  if (organizationRole !== 'admin' || !organizationId) {
    return (
      <Screen>
        <Header title="Team receipts" back />
        <Notice tone="warning">Only an organisation administrator can view team receipts.</Notice>
      </Screen>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <FlatList
        data={sections}
        keyExtractor={(section) => section.member.userId}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.accent} />}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <Header title="Team receipts" subtitle={organizationName ?? 'Organisation'} back />
            <AppText variant="caption" tone="muted">
              Receipt details synced by members. Receipt photos and raw OCR text remain on each member’s device.
            </AppText>
            {error ? <ErrorState message={error} onRetry={refresh} /> : null}
            {!loading && !error ? (
              <AppText variant="label" tone="muted">{sections.length} members</AppText>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <MemberCard
            section={item}
            expanded={expanded.has(item.member.userId)}
            isAdmin={organizationRole === 'admin'}
            onToggle={() => toggle(item.member.userId)}
            onRename={() => openRename(item)}
          />
        )}
        ListEmptyComponent={
          error ? <View /> : loading ? (
            <LoadingState label="Loading team receipts…" />
          ) : (
            <EmptyState
              icon="people-outline"
              title="No team members yet"
              message="Members who join this organisation will appear here."
            />
          )
        }
      />
      <Modal
        visible={editing !== null}
        transparent
        animationType="fade"
        onRequestClose={closeRename}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalRoot}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close rename dialog"
            onPress={closeRename}
          />
          <Card style={styles.modalCard}>
            <View style={styles.modalBody}>
              <AppText variant="heading">Rename member</AppText>
              <AppText variant="caption" tone="muted" numberOfLines={1} ellipsizeMode="tail">
                {editing?.member.email}
              </AppText>
              <View style={styles.nameField}>
                <AppText variant="label" tone="muted">
                  Member name
                </AppText>
                <TextInput
                  accessibilityLabel="Member name"
                  value={draftName}
                  onChangeText={setDraftName}
                  placeholder="Enter member name"
                  placeholderTextColor={colors.inkSubtle}
                  selectionColor={colors.accent}
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={80}
                  autoFocus
                  returnKeyType="done"
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  onSubmitEditing={() => {
                    if (!saving && draftName.trim()) void saveRename();
                  }}
                  style={[styles.nameInput, nameFocused && styles.nameInputFocused]}
                />
                {renameError ? (
                  <AppText variant="caption" tone="danger">
                    {renameError}
                  </AppText>
                ) : null}
              </View>
              <View style={styles.modalActions}>
                <View style={styles.modalAction}>
                  <Button label="Cancel" variant="secondary" fullWidth disabled={saving} onPress={closeRename} />
                </View>
                <View style={styles.modalAction}>
                  <Button
                    label="Save"
                    fullWidth
                    loading={saving}
                    disabled={!draftName.trim() || saving}
                    onPress={() => void saveRename()}
                  />
                </View>
              </View>
            </View>
          </Card>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  listContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.huge, gap: spacing.md },
  listHeader: { gap: spacing.lg, paddingBottom: spacing.xs },
  memberCard: { overflow: 'hidden' },
  memberHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  memberIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberBody: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  editButton: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.scrim,
  },
  modalCard: { width: '100%' },
  modalBody: { gap: spacing.md },
  nameField: { gap: spacing.xs },
  nameInput: {
    height: 50,
    paddingHorizontal: spacing.lg,
    paddingVertical: 0,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 16,
    textAlignVertical: 'center',
  },
  nameInputFocused: { borderColor: colors.accent },
  modalActions: { flexDirection: 'row', gap: spacing.md },
  modalAction: { flex: 1 },
  slip: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  slipTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  total: { fontVariant: ['tabular-nums'] },
  vatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  vatAmount: { fontFamily: fonts.bold, fontVariant: ['tabular-nums'] },
});
