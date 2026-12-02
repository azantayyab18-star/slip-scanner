import { useCallback, useEffect, useState } from 'react';
import { FlatList, LayoutAnimation, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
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
  onToggle,
}: {
  section: MemberSection;
  expanded: boolean;
  onToggle: () => void;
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
        <Icon name={expanded ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.inkSubtle} />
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
            onToggle={() => toggle(item.member.userId)}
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
