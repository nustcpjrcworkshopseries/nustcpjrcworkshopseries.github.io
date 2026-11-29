import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text } from 'react-native';
import { Button, colors, styles } from '../../components/ui';
import { completeAuthFromUrl } from '../../lib/auth';

/** Opened by the link in the confirmation email: fieldcollector://auth/callback?... */
export default function AuthCallback() {
  const url = Linking.useLinkingURL();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    completeAuthFromUrl(url).then((err) => {
      if (err) setError(err);
      else router.replace('/');
    });
  }, [url]);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {error ? (
        <>
          <Text style={styles.h1}>Could not confirm</Text>
          <Text style={styles.error}>{error}</Text>
          <Text style={styles.body}>Your email may already be confirmed. Try signing in.</Text>
          <Button title="Go to sign in" onPress={() => router.replace('/sign-in')} />
        </>
      ) : (
        <>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.body}>Confirming your email…</Text>
        </>
      )}
    </ScrollView>
  );
}
