import { Stack } from 'expo-router';
import { colors } from '../../components/ui';

export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" options={{ title: 'My records' }} />
      <Stack.Screen name="new" options={{ title: 'New record' }} />
    </Stack>
  );
}
