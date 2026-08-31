import { Modal, Button, Typography } from 'antd';
import { UserSwitchOutlined, BankOutlined } from '@ant-design/icons';

const { Title, Text } = Typography;

// Confirmation dialog shown before a Super Admin starts a read-only "view as"
// session. Uses the app's primary colour (#1890ff) for consistency.
//
// Props:
//   open      - boolean
//   target    - { name, email, orgName } the user about to be impersonated
//   loading   - boolean (Start button spinner)
//   onConfirm - () => void
//   onCancel  - () => void
const ImpersonateModal = ({ open, target, loading, onConfirm, onCancel }) => {
  return (
    <Modal open={open} onCancel={onCancel} footer={null} width={460} centered destroyOnClose>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div
          style={{
            flexShrink: 0,
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: '#e6f4ff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <UserSwitchOutlined style={{ fontSize: 22, color: '#1890ff' }} />
        </div>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            Impersonate User
          </Title>
          <Text type="secondary">
            You&apos;ll step into this user&apos;s session to view their account in read-only
            mode. Your real admin identity stays recorded on every action you take.
          </Text>
        </div>
      </div>

      {/* ── Acting as ── */}
      <div
        style={{
          background: '#e6f4ff',
          border: '1px solid #91caff',
          borderRadius: 8,
          padding: 16,
          margin: '20px 0',
        }}
      >
        <Text style={{ color: '#1890ff', fontWeight: 600, fontSize: 12, letterSpacing: 0.5 }}>
          ACTING AS
        </Text>
        <div style={{ fontWeight: 600, fontSize: 16, marginTop: 4 }}>
          {target?.name || '—'}
        </div>
        {target?.email && <Text type="secondary">{target.email}</Text>}
        {target?.orgName && (
          <div style={{ marginTop: 8, color: '#595959' }}>
            <BankOutlined style={{ marginRight: 6 }} />
            {target.orgName}
          </div>
        )}
      </div>

      <ul style={{ color: '#595959', paddingLeft: 18, marginBottom: 24 }}>
        <li style={{ marginBottom: 6 }}>An on-screen banner will indicate impersonation is active.</li>
        <li style={{ marginBottom: 6 }}>
          This is a read-only session — all changes (passwords, payments, plan changes, org
          deletion, etc.) are blocked.
        </li>
        <li style={{ marginBottom: 6 }}>
          Starting this session is recorded in the audit log under your admin account — the
          user is not notified.
        </li>
        <li>
          The session stays active until you click <strong>Exit view-as</strong> on the banner.
        </li>
      </ul>

      <div style={{ display: 'flex', gap: 12 }}>
        <Button onClick={onCancel} block size="large">
          Cancel
        </Button>
        <Button type="primary" loading={loading} onClick={onConfirm} block size="large">
          Start Impersonation
        </Button>
      </div>
    </Modal>
  );
};

export default ImpersonateModal;
