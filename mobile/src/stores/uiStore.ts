import { create } from "zustand";

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

// App-wide sheets that any screen (incl. games) can open.
interface UiState {
  buyOpen: boolean;
  cashOutOpen: boolean;
  connectOpen: boolean;
  complianceOpen: boolean;
  confirm: ConfirmRequest | null;
  openBuy: () => void;
  openCashOut: () => void;
  openConnect: () => void;
  openCompliance: () => void;
  /** Cross-platform replacement for Alert.alert, which does nothing on web. */
  askConfirm: (request: ConfirmRequest) => void;
  closeAll: () => void;
}

const CLOSED = { buyOpen: false, cashOutOpen: false, connectOpen: false, complianceOpen: false, confirm: null };

export const useUiStore = create<UiState>((set) => ({
  ...CLOSED,
  openBuy: () => set({ ...CLOSED, buyOpen: true }),
  openCashOut: () => set({ ...CLOSED, cashOutOpen: true }),
  openConnect: () => set({ ...CLOSED, connectOpen: true }),
  openCompliance: () => set({ ...CLOSED, complianceOpen: true }),
  askConfirm: (confirm) => set({ ...CLOSED, confirm }),
  closeAll: () => set(CLOSED),
}));
