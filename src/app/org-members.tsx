import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Divider, ListRow } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { AI_AVAILABLE, AI_BACKEND } from '@/config/app';
import { requireSupabase } from '@/services/supabase';
import { useApp } from '@/state/AppState';
import { spacing } from '@/theme/tokens';

interface Member {
  user_id: string;
  email: string;
  display_name: string | null;
  role: 'admin' | 'member';
  joined_at: string;
}

interface Invitation {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
}

export default function OrganizationMembers() {
  const { organizationId, organizationName, organizationRole, session } = useApp();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!organizationId) return;
    try {
      const client = requireSupabase();
      const [memberResult, invitationResult] = await Promise.all([
        client
          .from('organization_members')
          .select('user_id, email, display_name, role, joined_at')
          .eq('organization_id', organizationId)
          .order('joined_at', { ascending: true }),
        client
          .from('organization_invitations')
          .select('id, email, display_name, created_at, expires_at, accepted_at')
          .eq('organization_id', organizationId)
          .is('accepted_at', null)
          .order('created_at', { ascending: false }),
      ]);
      if (memberResult.error) throw memberResult.error;
      if (invitationResult.error) throw invitationResult.error;
      setMembers(memberResult.data);
      setInvitations(invitationResult.data);
      setError(null);
    } catch (loadError) {
      setError((loadError as Error).message || 'Could not load organization members.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial async load synchronizes remote membership data.
    void load();
  }, [load]);

  const invite = async () => {
    const memberName = name.replace(/\s+/g, ' ').trim();
    const invitedEmail = email.trim().toLowerCase();
    if (!memberName) {
      setError('Enter the member’s name.');
      return;
    }
    if (memberName.length > 80) {
      setError('The member’s name must be 80 characters or fewer.');
      return;
    }
    if (!invitedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (!AI_AVAILABLE) {
      setError('The invitation service is not configured. Contact your administrator.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`${AI_BACKEND.baseUrl.replace(/\/+$/, '')}/v1/org/invitations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-receiptly-token': AI_BACKEND.token,
          Authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ organizationId, email: invitedEmail, name: memberName }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Could not send the invitation.');
      }
      setName('');
      setEmail('');
      setMessage(`Invitation sent to ${memberName} (${invitedEmail}).`);
      await load();
    } catch (inviteError) {
      setError((inviteError as Error).message || 'Could not send the invitation.');
    } finally {
      setBusy(false);
    }
  };

  const removeMember = (member: Member) => {
    const label = member.display_name ?? member.email;
    Alert.alert('Remove this member?', `${label} will lose access to organization receipts.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove member',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              const { error: removeError } = await requireSupabase().rpc('remove_organization_member', {
                target_org: organizationId!,
                target_user_id: member.user_id,
              });
              if (removeError) throw removeError;
              await load();
            } catch (removeError) {
              setError((removeError as Error).message || 'Could not remove the member.');
            } finally {
              setBusy(false);
            }
          })();
        },
      },
    ]);
  };

  if (organizationRole !== 'admin' || !organizationId) {
    return (
      <Screen>
        <Header title="Organisation members" back />
        <Notice tone="warning">Only an organisation administrator can manage members.</Notice>
      </Screen>
    );
  }

  return (
    <Screen keyboard>
      <Header title="Team access" subtitle={organizationName ?? 'Organisation'} back />
      {error ? <Notice tone="danger" title="Could not complete the request">{error}</Notice> : null}
      {message ? <Notice tone="success">{message}</Notice> : null}

      <SectionTitle title="Invite a member" />
      <Card tone="accent">
        <View style={styles.inviteBody}>
          {!AI_AVAILABLE ? (
            <Notice tone="warning" title="Email invitations unavailable">
              Configure the invitation server URL and email settings to send invitations.
            </Notice>
          ) : null}
          <Field
            label="Member name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Jane Murphy"
            autoCapitalize="words"
            maxLength={80}
            autoComplete="name"
          />
          <Field
            label="Member email"
            value={email}
            placeholder="name@example.com"
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          <AppText variant="caption" tone="muted">
            The member must sign in or create an account using this email address. Their own receipts stay private from other members.
          </AppText>
          <Button
            label="Send email invitation"
            fullWidth
            loading={busy}
            disabled={!AI_AVAILABLE || !session}
            onPress={() => void invite()}
          />
        </View>
      </Card>

      <SectionTitle title={`Members${loading ? '' : ` · ${members.length}`}`} />
      {members.map((member, index) => (
        <Card key={member.user_id} padded={false} style={styles.memberCard}>
          <ListRow
            icon={member.role === 'admin' ? 'shield-checkmark-outline' : 'person-outline'}
            title={member.display_name ?? member.email}
            detail={member.email}
            value={member.role === 'admin' ? 'Administrator' : 'Member'}
          />
          {member.role === 'member' ? (
            <>
              <Divider />
              <View style={styles.removeWrap}>
                <Button
                  label="Remove member"
                  variant="danger"
                  disabled={busy}
                  onPress={() => removeMember(member)}
                />
              </View>
            </>
          ) : null}
          {index === members.length - 1 ? null : <Divider />}
        </Card>
      ))}

      <SectionTitle title={`Pending invitations${loading ? '' : ` · ${invitations.length}`}`} />
      {invitations.length ? (
        <Card padded={false} style={styles.memberCard}>
          {invitations.map((invitation, index) => (
            <View key={invitation.id}>
              <ListRow
                icon="mail-outline"
                title={invitation.display_name ?? invitation.email}
                detail={invitation.email}
                value={`Expires ${new Date(invitation.expires_at).toLocaleDateString()}`}
              />
              {index < invitations.length - 1 ? <Divider /> : null}
            </View>
          ))}
        </Card>
      ) : (
        <Card tone="sunken">
          <AppText variant="label" tone="muted">{loading ? 'Loading invitations…' : 'No pending invitations.'}</AppText>
        </Card>
      )}
      {!loading && members.length === 0 ? <Notice tone="warning">This organisation has no members yet.</Notice> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  inviteBody: { gap: spacing.lg },
  memberCard: { overflow: 'hidden' },
  removeWrap: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.lg },
});
