import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps } from "react";

// Shadcn/ui Dialog composition with FinWise layout and close affordance.
export const Dialog = DialogPrimitive.Root;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;

export function DialogContent({
  children,
  wide,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { wide?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className="modal-backdrop"
      />
      <DialogPrimitive.Content
        {...props}
        data-slot="dialog-content"
        className={wide ? "modal wide" : "modal"}
      >
        {children}
        <DialogPrimitive.Close
          data-slot="dialog-close"
          className="icon-btn modal-close"
          aria-label="Close"
        >
          <X size={20} />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
