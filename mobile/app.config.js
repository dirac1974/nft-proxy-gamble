// A demonstration with simulated value. There are no store, payment or wallet-provider settings here.

/** @type {import('@expo/config').ExpoConfig} */
module.exports = {
  expo: {
    name: "Aurum Demo",
    slug: "aurum-demo",
    version: "0.3.0",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "dark", // Android needs expo-system-ui for this, and withDarkFromStart for its navigation bar
    scheme: "aurumdemo",
    splash: {
      image: "./assets/splash.png",
      resizeMode: "contain",
      backgroundColor: "#07090F",
    },
    assetBundlePatterns: ["**/*"],
    ios: {
      supportsTablet: true,
      requireFullScreen: true,
      bundleIdentifier: "com.example.aurumdemo",
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        // Plain HTTP to the demo server on this machine or LAN only; no NSAllowsArbitraryLoads.
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        NSLocalNetworkUsageDescription: "Connects to the demo server running on your own network.",
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#07090F",
      },
      package: "com.example.aurumdemo",
      // The template adds these; the demo needs none of them.
      blockedPermissions: [
        "android.permission.RECORD_AUDIO",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
    },
    web: {
      bundler: "metro",
      output: "single",
      favicon: "./assets/favicon.png",
      name: "Aurum Demo",
      backgroundColor: "#07090F",
      themeColor: "#07090F",
    },
    plugins: ["expo-router", "expo-secure-store", "./plugins/withLocalCleartext", "./plugins/withDarkFromStart"],
    experiments: {
      typedRoutes: true,
    },
  },
};
