import React from "react";
import { AppText, Button, Sheet } from "@/components/ui";
import { useUiStore } from "@/stores/uiStore";

export function ConfirmSheet() {
  const request = useUiStore((s) => s.confirm);
  const close = useUiStore((s) => s.closeAll);
  if (!request) return null;
  return (
    <Sheet visible onClose={close} title={request.title} testID="confirm-sheet">
      <AppText variant="body">{request.body}</AppText>
      <Button
        label={request.confirmLabel}
        variant={request.danger ? "danger" : "primary"}
        onPress={() => {
          close();
          request.onConfirm();
        }}
        fullWidth
        testID="confirm-yes"
      />
      <Button label="Cancel" variant="ghost" onPress={close} fullWidth testID="confirm-no" />
    </Sheet>
  );
}
