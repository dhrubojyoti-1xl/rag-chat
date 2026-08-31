import { Button, Result, Tag } from 'antd';
import { LockOutlined, RocketOutlined, CrownOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { usePlanFeature, PLAN_INFO } from '../../hooks/usePlanFeature.js';
import PlanTag from './PlanTag.jsx';

const FEATURE_LABELS = {
  esignatures: 'E-Signatures',
  expiry_tracking: 'Expiry & Renewal Tracking',
  audit_logs: 'Audit Logs',
  advanced_roles: 'Advanced Roles & Permissions',
  watermarking: 'Document Watermarking',
  reports: 'Reports & Analytics',
  workflows: 'Approval Workflows',
};

/**
 * UpgradeGate — wraps a feature and shows an upgrade prompt if plan doesn't include it
 *
 * Props:
 *   feature       — feature key (e.g. 'esignatures')
 *   children      — content to show when feature is available
 *   mode          — 'page' (full page overlay) | 'banner' (top banner only, children still visible) | 'inline' (small card)
 */
const UpgradeGate = ({ feature, children, mode = 'page' }) => {
  const navigate = useNavigate();
  const { hasFeature, planLabel, requiredPlan, requiredPlanLabel } = usePlanFeature(feature);

  if (hasFeature) return children;

  const featureLabel = FEATURE_LABELS[feature] || feature;
  const planMeta = PLAN_INFO[requiredPlan];

  // ── Page Mode (full page lock) ─────────────────────────────────────────────
  if (mode === 'page') {
    return (
      <div style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
      }}>
        <Result
          icon={
            <div style={{
              width: 80, height: 80, borderRadius: '50%',
              background: `${planMeta?.color}15`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto',
            }}>
              <LockOutlined style={{ fontSize: 36, color: planMeta?.color }} />
            </div>
          }
          title={
            <span style={{ fontSize: 22 }}>
              {featureLabel} is not available on your plan
            </span>
          }
          subTitle={
            <div>
              <p style={{ color: '#666', marginBottom: 12 }}>
                You are currently on the{' '}
                <PlanTag plan={planLabel?.toLowerCase()}>
                  {planLabel}
                </PlanTag>
                plan. Upgrade to{' '}
                <PlanTag plan={requiredPlan}>{requiredPlanLabel}</PlanTag>
                or higher to unlock <strong>{featureLabel}</strong>.
              </p>
            </div>
          }
          extra={
            <Button
              type="primary"
              size="large"
              icon={<RocketOutlined />}
              onClick={() => navigate('/billing')}
              style={{ background: planMeta?.color, borderColor: planMeta?.color }}
            >
              Upgrade to {requiredPlanLabel}
            </Button>
          }
        />
      </div>
    );
  }

  // ── Banner Mode (banner on top, children blurred below) ───────────────────
  if (mode === 'banner') {
    return (
      <div style={{ position: 'relative' }}>
        {/* Upgrade Banner */}
        <div style={{
          background: `linear-gradient(135deg, ${planMeta?.color}15, ${planMeta?.color}08)`,
          border: `1px solid ${planMeta?.color}40`,
          borderRadius: 10,
          padding: '14px 20px',
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CrownOutlined style={{ color: planMeta?.color, fontSize: 20 }} />
            <div>
              <p style={{ margin: 0, fontWeight: 600, color: '#333' }}>
                {featureLabel} requires {requiredPlanLabel} plan
              </p>
              <p style={{ margin: 0, fontSize: 12, color: '#888' }}>
                Upgrade your plan to unlock this feature and more.
              </p>
            </div>
          </div>
          <Button
            type="primary"
            icon={<RocketOutlined />}
            onClick={() => navigate('/billing')}
            style={{ background: planMeta?.color, borderColor: planMeta?.color, flexShrink: 0 }}
          >
            Upgrade Now
          </Button>
        </div>

        {/* Blurred children */}
        <div style={{ position: 'relative', pointerEvents: 'none' }}>
          <div style={{ filter: 'blur(3px)', opacity: 0.4 }}>
            {children}
          </div>
          <div style={{
            position: 'absolute', inset: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <LockOutlined style={{ fontSize: 48, color: planMeta?.color, opacity: 0.6 }} />
          </div>
        </div>
      </div>
    );
  }

  // ── Inline Mode (small lock card) ─────────────────────────────────────────
  if (mode === 'inline') {
    return (
      <div style={{
        background: '#fafafa',
        border: `1px dashed ${planMeta?.color}60`,
        borderRadius: 8,
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}>
        <LockOutlined style={{ color: planMeta?.color, fontSize: 20 }} />
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, fontWeight: 500, fontSize: 13 }}>
            {featureLabel} — <PlanTag plan={requiredPlan}>{requiredPlanLabel}</PlanTag> plan required
          </p>
        </div>
        <Button
          size="small"
          type="primary"
          onClick={() => navigate('/billing')}
          style={{ background: planMeta?.color, borderColor: planMeta?.color }}
        >
          Upgrade
        </Button>
      </div>
    );
  }

  return null;
};

export default UpgradeGate;
