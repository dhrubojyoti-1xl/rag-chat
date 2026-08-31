import { useState } from 'react';
import { Button, Tooltip, Popconfirm } from 'antd';

/**
 * PermissionButton
 * Renders an action button that is DISABLED (not removed) when the user lacks
 * the required permission, with a tooltip explaining why. When allowed, it works
 * as a normal button and can optionally trigger a Popconfirm.
 *
 * Props:
 *   allowed        - boolean. When false the button is disabled + shows deniedTooltip.
 *   tooltip        - tooltip text shown when allowed (e.g. "Edit").
 *   deniedTooltip  - tooltip text shown when NOT allowed.
 *   confirm        - optional Popconfirm props { title, description, okText, okButtonProps, onConfirm }.
 *                    Only used when allowed.
 *   ...buttonProps - any antd Button props (icon, size, danger, onClick, children, etc.).
 */
export default function PermissionButton({
  allowed = true,
  tooltip,
  deniedTooltip = "You don't have permission to perform this action.",
  confirm,
  children,
  ...buttonProps
}) {
  // Whether the attached Popconfirm is currently open — used to force the hover
  // tooltip closed while the confirmation popup shows, so the tooltip can't
  // linger (the cursor is still over the button) and overlap the popup.
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Denied → disabled button. A disabled button suppresses hover events, so wrap
  // it in a span that receives the hover and carries the tooltip.
  if (!allowed) {
    return (
      <Tooltip title={deniedTooltip}>
        <span style={{ display: 'inline-block', cursor: 'not-allowed' }}>
          <Button
            {...buttonProps}
            disabled
            style={{ ...(buttonProps.style || {}), pointerEvents: 'none' }}
          >
            {children}
          </Button>
        </span>
      </Tooltip>
    );
  }

  const button = (
    // While the Popconfirm is open, force the tooltip closed; otherwise leave it
    // uncontrolled so normal hover behaviour is unchanged.
    <Tooltip title={tooltip} open={confirmOpen ? false : undefined}>
      <Button {...buttonProps}>{children}</Button>
    </Tooltip>
  );

  if (confirm) {
    // Track the Popconfirm's open state to suppress the tooltip while it shows,
    // chaining any caller-provided onOpenChange so we don't clobber it.
    const { onOpenChange, ...confirmProps } = confirm;
    return (
      <Popconfirm
        {...confirmProps}
        onOpenChange={(open, e) => { setConfirmOpen(open); onOpenChange?.(open, e); }}
      >
        {button}
      </Popconfirm>
    );
  }
  return button;
}
