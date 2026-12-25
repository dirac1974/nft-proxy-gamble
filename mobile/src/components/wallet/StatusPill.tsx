import React from "react";
import { Badge, type BadgeTone } from "@/components/ui";

export type VoucherDisplayStatus = "creating" | "ready" | "redeemed" | "sent" | "voided" | "frozen" | "failed" | "processing" | "refunded" | "gone";

/**
 * `chainStatus` is what the server learned from chain events (or what was read from the chain); it
 * wins over the mint job's status so a redeemed or sent voucher is never shown as ready.
 */
export function voucherDisplayStatus(mintStatus: string, chainStatus?: string | null): VoucherDisplayStatus {
  switch ((chainStatus ?? "").toUpperCase()) {
    case "PENDING":
      return mintStatus === "FAILED" ? "failed" : "creating";
    case "REFUNDED":
      return "refunded";
    case "CHAIN_RESET":
      return "gone";
    case "REDEEMED":
      return "redeemed";
    case "TRANSFERRED":
      return "sent";
    case "VOIDED":
      return "voided";
    case "FROZEN":
      return "frozen";
  }
  switch (mintStatus) {
    case "PENDING":
    case "MINTING":
      return "creating";
    case "MINTED":
      return "ready";
    case "REDEEMED":
      return "redeemed";
    case "TRANSFERRED":
      return "sent";
    case "FAILED":
      return "failed";
    default:
      return "processing";
  }
}

type Icon = "time-outline" | "checkmark-circle" | "alert-circle" | "checkmark-done" | "paper-plane-outline" | "lock-closed-outline";

const LABELS: Record<VoucherDisplayStatus, { label: string; tone: BadgeTone; icon: Icon }> = {
  creating: { label: "Creating…", tone: "warn", icon: "time-outline" },
  ready: { label: "Ready", tone: "success", icon: "checkmark-circle" },
  redeemed: { label: "Redeemed", tone: "neutral", icon: "checkmark-done" },
  sent: { label: "Sent", tone: "neutral", icon: "paper-plane-outline" },
  voided: { label: "Voided", tone: "danger", icon: "alert-circle" },
  frozen: { label: "Frozen", tone: "warn", icon: "lock-closed-outline" },
  failed: { label: "Failed", tone: "danger", icon: "alert-circle" },
  processing: { label: "Processing", tone: "neutral", icon: "time-outline" },
  refunded: { label: "Refunded", tone: "neutral", icon: "checkmark-done" },
  gone: { label: "Chain was reset", tone: "warn", icon: "alert-circle" },
};

export function StatusPill({ status }: { status: VoucherDisplayStatus }) {
  const s = LABELS[status];
  return <Badge label={s.label} tone={s.tone} icon={s.icon} testID={`voucher-status-${status}`} />;
}
