import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Button, Typography, Space, Spin } from 'antd';
import { BankOutlined, CheckCircleFilled, ArrowRightOutlined } from '@ant-design/icons';
import { useAuth } from '../../hooks/useAuth.js';
import Logo from '../../components/common/Logo.jsx';
import { ROLE_LABELS } from '../../utils/constants.js';

const { Title, Text } = Typography;

const roleLabel = (name) =>
  (name && (ROLE_LABELS[name] || name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))) || 'Member';

// Same dark, branded backdrop as the Dizola sign-in page (see AuthLayout) so the
// login-time company picker matches the sign-in format, colours, and layout.
const PAGE_BG = `
  radial-gradient(circle at 50% -10%, rgba(99,102,241,0.20), transparent 55%),
  radial-gradient(circle at 1px 1px, rgba(255,255,255,0.04) 1px, transparent 0),
  linear-gradient(180deg, #0B0F19 0%, #0E1225 50%, #0B0F19 100%)
`;

const BLUE = '#1677ff'; // matches the sign-in page's primary blue

/**
 * Login-time organisation picker. Shown after sign-in when the account belongs
 * to more than one organisation. Styled to mirror the Dizola sign-in page:
 * dark navy backdrop, centred logo, single white card, blue accents.
 */
const SelectCompany = () => {
  const navigate = useNavigate();
  const { user, memberships, activeOrgId, switchCompany, logout } = useAuth();

  const list = useMemo(() => (Array.isArray(memberships) ? memberships : []), [memberships]);
  const [selected, setSelected] = useState(activeOrgId || list[0]?.orgId || null);
  const [entering, setEntering] = useState(false);

  // Nothing to choose from → straight to the dashboard.
  useEffect(() => {
    if (list.length <= 1) navigate('/dashboard', { replace: true });
  }, [list.length, navigate]);

  useEffect(() => {
    if (!selected && list.length) setSelected(activeOrgId || list[0].orgId);
  }, [list, activeOrgId, selected]);

  const onContinue = async () => {
    if (!selected || entering) return;
    setEntering(true);
    try {
      if (selected === activeOrgId) navigate('/dashboard');
      else await switchCompany(selected); // re-issues tokens, then reloads into /dashboard
    } finally {
      setEntering(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: PAGE_BG,
        backgroundSize: 'auto, 22px 22px, auto',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
      }}
    >
      <div style={{ width: '100%', maxWidth: 460 }}>
        {/* Brand — identical to the sign-in page */}
        <Space direction="vertical" align="center" size={14} style={{ width: '100%', marginBottom: 28 }}>
          <Logo size="xl" />
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13, letterSpacing: 0.2 }}>
            Office Document Management System
          </Text>
        </Space>

        <Card style={{ borderRadius: 12 }}>
          <Title level={4} style={{ textAlign: 'center', marginBottom: 6 }}>
            Select Organisation
          </Title>
          <Text type="secondary" style={{ display: 'block', textAlign: 'center', marginBottom: 22 }}>
            {user?.firstName ? `Welcome, ${user.firstName}. ` : ''}You have access to{' '}
            <strong>{list.length}</strong> organisations. Pick one to continue.
          </Text>

          <Space direction="vertical" size={10} style={{ width: '100%', marginBottom: 22 }}>
            {list.map((m) => {
              const sel = m.orgId === selected;
              return (
                <div
                  key={m.orgId}
                  onClick={() => setSelected(m.orgId)}
                  onDoubleClick={onContinue}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 14px',
                    border: `1.5px solid ${sel ? BLUE : '#e5e7eb'}`,
                    borderRadius: 10,
                    cursor: 'pointer',
                    background: sel ? '#e6f4ff' : '#fff',
                    boxShadow: sel ? `0 0 0 3px rgba(22,119,255,0.10)` : 'none',
                    transition: 'border-color .15s, background .15s, box-shadow .15s',
                  }}
                >
                  <span
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 9,
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: sel ? BLUE : '#f0f2f5',
                      color: sel ? '#fff' : '#8c8c8c',
                      fontSize: 18,
                    }}
                  >
                    <BankOutlined />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, color: '#1f2329' }}>{m.orgName}</span>
                    <span style={{ fontSize: 12.5, color: '#8c8c8c' }}>{roleLabel(m.role)}</span>
                  </span>
                  {sel ? (
                    <CheckCircleFilled style={{ color: BLUE, fontSize: 20 }} />
                  ) : (
                    <span style={{ width: 20, height: 20, borderRadius: '50%', border: '2px solid #d9d9d9', flexShrink: 0 }} />
                  )}
                </div>
              );
            })}
          </Space>

          <Button type="primary" block size="large" onClick={onContinue} disabled={!selected || entering}>
            {entering ? <Spin size="small" /> : <>Continue <ArrowRightOutlined /></>}
          </Button>

          <div style={{ textAlign: 'center', marginTop: 14 }}>
            <Button type="link" onClick={logout} style={{ color: '#8c8c8c', fontSize: 13 }}>
              ← Back to sign in
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default SelectCompany;
