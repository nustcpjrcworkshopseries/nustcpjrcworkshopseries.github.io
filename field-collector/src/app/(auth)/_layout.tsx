import { Stack } from 'expo-router';
import { colors } from '../../components/ui';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
      <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
      <Stack.Screen name="check-email" options={{ title: 'Confirm your email' }} />
    </Stack>
  );
}
