// MUST be the very first import: crypto.getRandomValues for the demo key and client seeds.
import "react-native-get-random-values";
import React, { useEffect } from "react";
import { AppState, View } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
import { Cinzel_700Bold, Cinzel_900Black } from "@expo-google-fonts/cinzel";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { colors } from "@/theme";
import { useWalletStore } from "@/stores/walletStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { watchAccount } from "@/services/browserWallet";
import { initSounds } from "@/services/soundService";
import { FirstRunFlow } from "@/components/FirstRunFlow";
import { GlobalSheets } from "@/components/GlobalSheets";
import { DemoGate } from "@/components/demo/DemoGate";
import { DemoRibbon } from "@/components/demo/DemoRibbon";
import { installWebStyles } from "@/components/layout/webStyles";

SplashScreen.preventAutoHideAsync().catch(() => null);
installWebStyles();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 2 },
    mutations: { retry: 0 },
  },
});
// Never serve the balance from cache, and refetch when the app returns to the foreground.
queryClient.setQueryDefaults(["balance"], { staleTime: 0, refetchOnWindowFocus: true });
focusManager.setEventListener((handleFocus) => {
  const sub = AppState.addEventListener("change", (state) => handleFocus(state === "active"));
  return () => sub.remove();
});

export default function RootLayout() {
  const hydrate = useWalletStore((s) => s.hydrate);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const settingsHydrated = useSettingsStore((s) => s.hydrated);

  const [fontsLoaded, fontError] = useFonts({
    Cinzel_700Bold,
    Cinzel_900Black,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });
  const ready = (fontsLoaded || !!fontError) && settingsHydrated;

  useEffect(() => {
    void hydrate();
    void hydrateSettings();
    void initSounds();
    return watchAccount();
  }, [hydrate, hydrateSettings]);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => null);
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <StatusBar style="light" />
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <DemoRibbon />
          {/* Nested provider: screens below the ribbon must not pad for the status bar again. */}
          <SafeAreaProvider>
            <DemoGate>
              <QueryClientProvider client={queryClient}>
                <Stack
                  screenOptions={{
                    contentStyle: { backgroundColor: colors.background },
                    headerShown: false,
                  }}
                >
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="games/video-poker" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/blackjack" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/roulette" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/baccarat" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/derby" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/keno" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/slot" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="games/studio/[id]" options={{ animation: "slide_from_right" }} />
                  <Stack.Screen name="voucher/[tokenId]" />
                  <Stack.Screen name="server" />
                  <Stack.Screen name="admin" options={{ animation: "slide_from_right" }} />
                </Stack>
                <GlobalSheets />
                <FirstRunFlow />
              </QueryClientProvider>
            </DemoGate>
          </SafeAreaProvider>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
