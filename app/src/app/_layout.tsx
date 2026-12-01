/**
 * ---------------------------------------------------------------------------------------------------
 * _layout.tsx
 *
 * The root of the app: navigation and gesture handling.
 *
 * @module app/app/_layout
 * ---------------------------------------------------------------------------------------------------
 */

import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

/**
 * ---------------------------------------------------------------------------------------------------
 * Wraps every screen in the gesture root and a header-less stack.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }} />
    </GestureHandlerRootView>
  );
}
