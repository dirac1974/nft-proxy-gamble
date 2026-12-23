import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

// SecureStore (Keychain / Keystore) on device; localStorage on web, where there is no secure enclave.
// Only demo material is ever stored: a key for a chain whose assets have no value.

const web = () => Platform.OS === "web";
const box = () => (globalThis as { localStorage?: Storage }).localStorage;

export async function getItem(key: string): Promise<string | null> {
  if (web()) return box()?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (web()) {
    box()?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteItem(key: string): Promise<void> {
  if (web()) {
    box()?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
