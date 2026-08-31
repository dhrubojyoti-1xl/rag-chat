import { Button } from 'antd';
import { EyeOutlined, LogoutOutlined } from '@ant-design/icons';
import { useImpersonationStore } from '../../store/impersonationStore.js';
import superadminService from '../../services/superadmin.service.js';

// Visible only to the super admin who started the session. The impersonated
// user never sees this — the whole session lives in the super admin's browser.
const ImpersonationBanner = () => {
  const { active, impersonatedUser, stop } = useImpersonationStore();

  if (!active) return null;

  const name = impersonatedUser
    ? `${impersonatedUser.firstName || ''} ${impersonatedUser.lastName || ''}`.trim() || impersonatedUser.email
    : 'user';

  const handleExit = async () => {
    const targetId = impersonatedUser?.id;
    // Restore the super-admin session FIRST so this call is authorized (the
    // read-only impersonation token would reject a POST). Then log the end.
    stop();
    if (targetId) {
      try {
        await superadminService.endImpersonation(targetId);
      } catch {
        // Best-effort — never block the exit on a logging hiccup.
      }
    }
    window.location.assign('/superadmin/organizations');
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        background: '#ad4e00',
        color: '#fff',
        padding: '8px 16px',
        fontSize: 13,
        fontWeight: 500,
      }}
    >
      <EyeOutlined />
      <span>
        <strong>Impersonation active</strong> — viewing as <strong>{name}</strong>
        {impersonatedUser?.email ? ` (${impersonatedUser.email})` : ''}, read-only
      </span>
      <Button size="small" icon={<LogoutOutlined />} onClick={handleExit}>
        Exit impersonation
      </Button>
    </div>
  );
};

export default ImpersonationBanner;
