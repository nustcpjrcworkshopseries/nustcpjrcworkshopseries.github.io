import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { Button, styles } from '../../components/ui';
import { emailRedirectUrl } from '../../lib/auth';
import { supabase } from '../../lib/supabase';

export default function CheckEmail() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function resend() {
    if (!email) return;
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: emailRedirectUrl() },
    });
    setBusy(false);
    setMessage(error ? error.message : 'A new confirmation email is on its way.');
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.h1}>Check your inbox</Text>
      <Text style={styles.body}>
        We sent a confirmation link to {email ?? 'your email address'}. Open it on this phone and the app
        will sign you in. If you opened it on another device, come back here and sign in.
      </Text>
      {message ? <Text style={styles.muted}>{message}</Text> : null}
      <Button title="Resend email" variant="secondary" onPress={resend} loading={busy} disabled={!email} />
      <Button title="I have confirmed, sign in" onPress={() => router.replace('/sign-in')} />
    </ScrollView>
  );
}
