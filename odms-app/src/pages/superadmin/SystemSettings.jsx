import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  Card,
  Form,
  Input,
  InputNumber,
  Switch,
  Button,
  Space,
  Typography,
  message,
  Alert,
  Divider,
  Spin,
  Modal,
  DatePicker,
} from 'antd';
import {
  SaveOutlined,
  ReloadOutlined,
  WarningOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import orgSettingsService from '../../services/orgSettings.service.js';
import SmtpSettings from '../../components/superadmin/SmtpSettings.jsx';
import UsageReportSettings from '../../components/superadmin/UsageReportSettings.jsx';
import ActivityReminderSettings from '../../components/superadmin/ActivityReminderSettings.jsx';
import InactivityReminderSettings from '../../components/superadmin/InactivityReminderSettings.jsx';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';
import { useAuthStore } from '../../store/authStore.js';

const { Text, Paragraph } = Typography;

const SystemSettings = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // ── Platform security (2FA enforcement) ───────────────────────────────────
  // The Profile page lets a user configure their authenticator app and says
  // enforcement "depends on your organisation's security settings". For a
  // regular org that toggle lives on the Org Settings page; the Super Admin
  // had no equivalent UI, so 2FA could never be REQUIRED for the platform
  // org. This wires the existing, proven org-settings `authentication`
  // capability (read by auth.service at login) into System Settings. The
  // Super Admin's org is the platform-admin org, and isOrgAdmin allows
  // super_admin — so these existing endpoints work as-is, no backend change.
  const [require2fa, setRequire2fa] = useState(false);
  const [authMeta, setAuthMeta] = useState({ ssoEnabled: false, sessionTimeout: 30 });
  const [securityLoaded, setSecurityLoaded] = useState(false);
  const [savingSecurity, setSavingSecurity] = useState(false);

  const fetchSecurity = async () => {
    try {
      const res = await orgSettingsService.getAll();
      const data = res.data?.data?.settings || res.data?.data || {};
      const auth = data.authentication || {};
      setRequire2fa(auth.require2fa ?? false);
      setAuthMeta({
        ssoEnabled: auth.ssoEnabled ?? false,
        sessionTimeout: auth.sessionTimeout ?? 30,
      });
    } catch {
      // non-fatal — leave defaults
    } finally {
      setSecurityLoaded(true);
    }
  };

  const handleToggle2fa = async (val) => {
    setSavingSecurity(true);
    // Optimistic — revert on failure.
    setRequire2fa(val);
    try {
      // updateSettings replaces the whole `authentication` value, so send the
      // full object (preserve ssoEnabled / sessionTimeout) — same contract as
      // the regular Org Settings page.
      const res = await orgSettingsService.updateAll({
        authentication: {
          require2fa: val,
          ssoEnabled: authMeta.ssoEnabled,
          sessionTimeout: authMeta.sessionTimeout,
        },
      });
      // The backend mints fresh tokens for the acting admin (issued after the
      // policy bump) so THIS session survives while other Super Admins are
      // logged out. Store them so our next requests use the valid token.
      const tokens = res?.data?.data?.tokens;
      if (tokens?.accessToken) {
        useAuthStore.getState().setTokens(tokens.accessToken, tokens.refreshToken);
      }
      message.success(
        val
          ? 'Two-Factor Authentication is now required at login.'
          : 'Two-Factor Authentication requirement disabled.',
      );
    } catch (err) {
      setRequire2fa(!val); // revert
      const backendMessage = err?.response?.data?.message;
      message.error(backendMessage || 'Unable to update 2FA setting. Please try again.');
    } finally {
      setSavingSecurity(false);
    }
  };
  // Watch the form's maintenanceMode value so the Alert banner reflects the
  // current toggle position without needing a parallel local state. The
  // previous local state + custom onChange handler on the Switch was racing
  // with Form.Item's internal onChange wiring and made the toggle look frozen.
  const maintenanceMode = Form.useWatch('maintenanceMode', form);
  // Also watch the schedule fields so the banner can show the planned window
  // live as the admin picks dates, without needing to save first.
  const maintenanceStartAt = Form.useWatch('maintenanceStartAt', form);
  const maintenanceEndAt = Form.useWatch('maintenanceEndAt', form);

  // A ticking "now" so the banner re-derives the effective maintenance state
  // (scheduled vs active vs ended) live, without the admin having to refresh.
  const [nowTs, setNowTs] = useState(Date.now());
  // The last *saved* schedule (ISO strings | null). Tracked separately from
  // the editable form so we can arm an auto-refetch at the exact moment the
  // saved window starts/ends — independent of any unsaved edits.
  const [savedSchedule, setSavedSchedule] = useState({
    mode: false,
    startAt: null,
    endAt: null,
  });
  // Set true whenever a SCHEDULED window ends and maintenance auto-turns OFF
  // (whether or not we could silently refresh). Drives the persistent green
  // "maintenance has ended — back to normal" notice.
  const [showEndedNotice, setShowEndedNotice] = useState(false);
  // Whether maintenance was ON the last time this page observed it. Used to
  // detect an ON→OFF transition for the DIRECT case (manual toggle-off + Save,
  // handled synchronously in handleSave).
  const wasActiveRef = useRef(false);
  // Server-fact path for the SCHEDULED case: the backend stamps
  // `maintenanceEndedAt` when a window auto-expires. We show the green notice
  // whenever we see a stamp the admin hasn't acknowledged yet — reliable on
  // ANY load (poll, socket, manual refresh, fresh page open).
  const seenEndedAtRef = useRef(null); // latest stamp seen from the server
  const ackEndedRef = useRef(null); // stamp the admin has dismissed/acked
  // True until the first (mount) fetch completes. On a full page refresh we
  // baseline whatever auto-expiry stamp already exists as "acknowledged", so
  // a stale stamp doesn't pop the green notice on every reload — it only
  // appears for an expiry that happens WHILE the page is open.
  const isInitialLoadRef = useRef(true);

  // `silent` = background refresh (poll/socket): skip the full-page spinner so
  // the page doesn't flash every few seconds. Manual load/refresh shows it.
  const fetchSettings = async ({ silent = false, force = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await superadminService.getSystemSettings();
      const settings = res.data?.data || res.data;
      const nowActive = !!settings.maintenanceMode;
      const endedAt = settings.maintenanceEndedAt || null;
      seenEndedAtRef.current = endedAt;

      // Server-fact (scheduled auto-expiry). On the FIRST load (mount / full
      // page refresh) just baseline the current stamp as acknowledged — don't
      // show the notice for an expiry that already happened before this page
      // session. On later fetches, a stamp different from the baseline means a
      // window ended WHILE the page was open → show the green notice.
      if (isInitialLoadRef.current) {
        ackEndedRef.current = endedAt;
        isInitialLoadRef.current = false;
      } else if (endedAt && endedAt !== ackEndedRef.current) {
        setShowEndedNotice(true);
      }

      // Live transition (direct manual off observed via a fetch). STICKY:
      // only ever SET here, never clear — explicit user actions clear it.
      if (wasActiveRef.current && !nowActive) setShowEndedNotice(true);
      wasActiveRef.current = nowActive;

      // IMPORTANT: the notice detection above ALWAYS runs on every fetch.
      // Only the form-field overwrite below is gated by "not mid-edit" so we
      // never clobber unsaved changes. Previously the *callers* skipped the
      // whole fetch when the form looked touched, which is why the green
      // notice never appeared on its own.
      // Apply server values to the form when either (a) the form is clean, or
      // (b) this is an EXPLICIT user reload (force). "Discard & Reload" must
      // override unsaved edits and restore the last saved settings — otherwise
      // the touched-guard skips the overwrite and the toggle appears to ignore
      // the reload (bug 0008219). Background/silent refetches keep respecting
      // in-progress edits so they never clobber typing.
      if (force || !form.isFieldsTouched()) {
        // Clear dirty/touched flags first so the discard truly sticks and a
        // subsequent Reload/Reset doesn't re-prompt about "unsaved changes".
        if (force) form.resetFields();
        form.setFieldsValue({
          trialDays: settings.trialDays ?? 14,
          maxFileSizeMb: settings.maxFileSizeMb ?? 50,
          ipBlockerEnabled: settings.ipBlockerEnabled ?? false,
          maintenanceMode: nowActive,
          // Backend stores schedule as ISO strings (or null). DatePicker needs
          // dayjs instances, so hydrate here and serialize back on save.
          maintenanceStartAt: settings.maintenanceStartAt ? dayjs(settings.maintenanceStartAt) : null,
          maintenanceEndAt: settings.maintenanceEndAt ? dayjs(settings.maintenanceEndAt) : null,
          platformName: settings.platformName ?? 'Dizola',
          supportEmail: settings.supportEmail ?? 'support@odms.io',
          visitorLogRetentionDays: settings.visitorLogRetentionDays ?? 90,
        });
        setSavedSchedule({
          mode: nowActive,
          startAt: settings.maintenanceStartAt || null,
          endAt: settings.maintenanceEndAt || null,
        });
      }
    } catch {
      if (!silent) message.error('Unable to load system settings. Please try again.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchSecurity();
  }, []);

  // Keep a ref mirror of the saved schedule so the unconditional background
  // poll (deps []) can read the latest value without re-subscribing.
  const savedScheduleRef = useRef(savedSchedule);
  useEffect(() => {
    savedScheduleRef.current = savedSchedule;
  }, [savedSchedule]);

  // Heartbeat: every 10s tick the clock (re-derives the banner) AND — while a
  // maintenance window is configured and the admin isn't mid-edit — do a
  // SILENT re-fetch. This is the bulletproof path: when the scheduled window
  // ends the backend auto-expires maintenance, and within 10s this poll sees
  // ON→OFF and shows the green notice. No fragile precise timer, no socket
  // dependency. (Polls only while maintenance is ON — zero cost otherwise.)
  useEffect(() => {
    const id = setInterval(() => {
      setNowTs(Date.now());
      // Always poll while a maintenance window is configured. The notice
      // detection inside fetchSettings runs regardless of edit state; the
      // form overwrite is gated internally.
      if (savedScheduleRef.current.mode) {
        fetchSettings({ silent: true });
      }
    }, 10 * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Instant path: the API broadcasts `maintenance:changed` on save and on
  // scheduled auto-expiry. When the socket is available this makes the update
  // near-instant; the 10s heartbeat above is the guaranteed fallback.
  useEffect(() => {
    const socketUrl = import.meta.env.VITE_API_URL || '/';
    const socket = io(socketUrl, { transports: ['websocket'] });
    socket.on('maintenance:changed', () => {
      setNowTs(Date.now());
      fetchSettings({ silent: true });
    });
    return () => socket.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Catch-up on tab focus / visibility. Browsers heavily throttle background
  // timers, so if this tab was hidden while a scheduled window ended, the 10s
  // heartbeat is suspended and the green notice wouldn't appear. Re-fetching
  // the instant the admin returns to this tab makes it update on its own —
  // no manual refresh.
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible') {
        fetchSettings({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Effective maintenance state for the banner (derived from the editable
  // form values + the live clock).
  const maintenanceState = (() => {
    if (!maintenanceMode) return 'off';
    const start = maintenanceStartAt ? dayjs(maintenanceStartAt) : null;
    const end = maintenanceEndAt ? dayjs(maintenanceEndAt) : null;
    if (start && nowTs < start.valueOf()) return 'scheduled';
    if (end && nowTs > end.valueOf()) return 'ended';
    return 'active';
  })();

  // Refresh / Reset action: re-fetch saved settings from the server.
  // If the user has unsaved changes (the form is dirty), confirm first —
  // otherwise the click silently overwrites their typed-but-unsaved values.
  const reloadFromServer = () => {
    // Explicit user action — acknowledge the current "ended" stamp and clear
    // the notice + transition tracker so the upcoming fetch doesn't
    // immediately re-trigger it, then pull fresh state.
    ackEndedRef.current = seenEndedAtRef.current;
    setShowEndedNotice(false);
    wasActiveRef.current = false;
    // Explicit reload → force the form to restore the last saved server state,
    // overriding any unsaved edits (that's what the Reload button promises).
    fetchSettings({ force: true });
  };

  const handleRefresh = () => {
    if (form.isFieldsTouched()) {
      Modal.confirm({
        title: 'Discard unsaved changes?',
        content:
          'You have unsaved changes on this page. Reloading will discard them and restore the last saved settings.',
        okText: 'Discard & Reload',
        okButtonProps: { danger: true },
        cancelText: 'Cancel',
        onOk: reloadFromServer,
      });
    } else {
      reloadFromServer();
    }
  };

  const handleSave = async (values) => {
    // Explicit schedule-window validation. We do this here (not only via the
    // Form.Item rule) because AntD's field-level validator can be skipped when
    // the schedule fields are conditionally rendered and the dependent field
    // changes — making the inline rule unreliable. This guard always runs on
    // submit, so an invalid window can never reach the API.
    if (values.maintenanceMode) {
      const start = values.maintenanceStartAt;
      const end = values.maintenanceEndAt;

      if (start && end && !end.isAfter(start)) {
        message.error('Scheduled End must be after Scheduled Start.');
        return;
      }
      if (!start && end && !end.isAfter(dayjs())) {
        message.error('Scheduled End must be in the future.');
        return;
      }
    }

    setSaving(true);
    try {
      // Serialize the dayjs DatePicker values to ISO strings for the API.
      // If maintenance is turned OFF, clear any scheduled window so a stale
      // schedule doesn't surprise the admin next time they flip it back on.
      const payload = {
        ...values,
        maintenanceStartAt: values.maintenanceMode && values.maintenanceStartAt
          ? values.maintenanceStartAt.toISOString()
          : null,
        maintenanceEndAt: values.maintenanceMode && values.maintenanceEndAt
          ? values.maintenanceEndAt.toISOString()
          : null,
      };
      await superadminService.updateSystemSettings(payload);
      message.success('System settings saved successfully.');

      // Sync the form to what was ACTUALLY persisted — not the raw submitted
      // `values`. When maintenance is turned OFF, the payload cleared the
      // schedule (null) and the backend deleted those rows; if we re-seeded
      // the form from `values` it would still hold the old dayjs dates, and
      // AntD preserves unmounted Form.Item values — so re-toggling ON would
      // resurrect the stale window. Hydrating from `payload` keeps the form,
      // DB, and UI in agreement.
      const persisted = {
        ...values,
        maintenanceStartAt: payload.maintenanceStartAt
          ? dayjs(payload.maintenanceStartAt)
          : null,
        maintenanceEndAt: payload.maintenanceEndAt
          ? dayjs(payload.maintenanceEndAt)
          : null,
      };
      // resetFields clears the dirty/touched flags (so Refresh/Reset won't
      // prompt about unsaved changes), then setFieldsValue applies the
      // persisted state without re-marking the form dirty.
      form.resetFields(Object.keys(persisted));
      form.setFieldsValue(persisted);

      // Re-arm the auto-refetch timer for the newly saved window so the page
      // updates itself when this schedule starts/ends.
      setSavedSchedule({
        mode: !!payload.maintenanceMode,
        startAt: payload.maintenanceStartAt || null,
        endAt: payload.maintenanceEndAt || null,
      });
      // If THIS save turned maintenance OFF (direct case: admin flips the
      // toggle off and saves), that's an ON→OFF transition too — show the
      // green notice. Otherwise (turning it ON, or an unrelated settings
      // change) clear any stale notice.
      const nowActive = !!payload.maintenanceMode;
      // The backend cleared its auto-expiry stamp on this save, so reset our
      // ack trackers — a future scheduled expiry should show fresh.
      seenEndedAtRef.current = null;
      ackEndedRef.current = null;
      if (wasActiveRef.current && !nowActive) {
        setShowEndedNotice(true);
      } else {
        setShowEndedNotice(false);
      }
      wasActiveRef.current = nowActive;
      setNowTs(Date.now());
    } catch (err) {
      // Surface the real backend error so the user can act on it instead of
      // seeing a generic "Please try again" toast. Most common case here is
      // a 503 from the maintenance middleware when the super-admin bypass
      // misfires — that message tells the admin what's actually wrong.
      const backendMessage = err?.response?.data?.message;
      const status = err?.response?.status;
      if (status === 503) {
        message.error(
          backendMessage ||
            'Cannot save while the platform is in maintenance mode. Restart the API server so the super-admin bypass loads, then try again.',
        );
      } else {
        message.error(backendMessage || 'Unable to save settings. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', marginTop: 80 }}>
        <Spin size="large" tip="Loading settings..." />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="System Settings"
        subtitle="Configure platform-wide settings"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'System Settings' }]}
      />

      <Form form={form} layout="vertical" onFinish={handleSave}>
      <div
        style={{
          display: 'flex',
          gap: 24,
          alignItems: 'stretch',
          flexWrap: 'wrap',
        }}
      >
      {/* No maxWidth: the columns were capped at 640 + 420, so beyond ~1084px
          the form stopped and left the rest of the page empty. The flex-basis
          values keep the 560/340 proportion at narrow widths, and flexWrap on
          the parent still stacks them on small screens. */}
      <Card style={{ flex: '1 1 560px' }}>
        {/* Refresh button — top-right inside the card */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
          <Button icon={<ReloadOutlined />} onClick={handleRefresh} loading={loading}>
            Refresh
          </Button>
        </div>

        {/* Auto-expiry notice — appears here (same spot as the maintenance
            banner) automatically when a scheduled window ends. Not dismissible
            by design; it clears when the admin clicks Refresh, saves again, or
            it ages out server-side. */}
        {showEndedNotice && (
          <Alert
            type="success"
            showIcon
            message="Maintenance has ended — the platform is back to normal"
            description="Maintenance mode is now OFF. Just refresh the page to go back to the normal state."
            style={{ marginBottom: 20 }}
          />
        )}

        {!showEndedNotice &&
          (maintenanceState === 'scheduled' || maintenanceState === 'active') && (
          <Alert
            type={maintenanceState === 'scheduled' ? 'info' : 'warning'}
            showIcon
            icon={maintenanceState === 'active' ? <WarningOutlined /> : undefined}
            message={
              maintenanceState === 'scheduled'
                ? 'Maintenance is scheduled (not active yet)'
                : 'Maintenance Mode is ACTIVE now'
            }
            description={
              <>
                {maintenanceState === 'scheduled'
                  ? 'The platform is running normally. Users will be signed out and shown the maintenance screen automatically at the scheduled start time.'
                  : 'All users except Master Admins are signed out and blocked right now — they see the maintenance screen and cannot use the platform.'}
                {(maintenanceStartAt || maintenanceEndAt) && (
                  <div style={{ marginTop: 6 }}>
                    <Text strong>Scheduled window: </Text>
                    {maintenanceStartAt
                      ? formatDateTime(maintenanceStartAt)
                      : 'now'}
                    {' → '}
                    {maintenanceEndAt
                      ? formatDateTime(maintenanceEndAt)
                      : 'until turned off manually'}
                  </div>
                )}
                {maintenanceState === 'active' && maintenanceEndAt && (
                  <div style={{ marginTop: 6 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Maintenance will turn itself off automatically when the
                      window ends — this page will update on its own.
                    </Text>
                  </div>
                )}
              </>
            }
            style={{ marginBottom: 20 }}
          />
        )}

          <Divider orientation="left">Platform Identity</Divider>

          <Form.Item
            name="platformName"
            label="Platform Name"
            rules={[
              { required: true, whitespace: true, message: 'Platform Name is required.' },
              { min: 2, message: 'Platform Name must be at least 2 characters.' },
              { max: 50, message: 'Platform Name must not exceed 50 characters.' },
            ]}
          >
            <Input
              placeholder="e.g., Dizola"
              maxLength={50}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item
            name="supportEmail"
            label="Support Email ID"
            rules={[
              { required: true, whitespace: true, message: 'Support Email ID is required.' },
              { type: 'email', message: 'Please enter a valid Support Email ID.' },
              { min: 5, message: 'Support Email ID must be at least 5 characters.' },
              { max: 100, message: 'Support Email ID must not exceed 100 characters.' },
            ]}
            normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
          >
            <Input placeholder="e.g., support@example.com" maxLength={100} />
          </Form.Item>

          <Divider orientation="left">Plan & Trial Settings</Divider>

          <Form.Item
            name="trialDays"
            label="Default Trial Duration (days)"
            rules={[
              { required: true, message: 'Default Trial Duration is required.' },
              { type: 'number', min: 1, max: 365, message: 'Trial Duration must be between 1 and 365 days.' },
            ]}
          >
            <InputNumber min={1} max={365} style={{ width: '100%' }} placeholder="Enter trial duration (1–365)" />
          </Form.Item>

          <Divider orientation="left">File Settings</Divider>

          <Form.Item
            name="maxFileSizeMb"
            label="Max File Upload Size (MB)"
            rules={[
              { required: true, message: 'Max File Upload Size is required.' },
              { type: 'number', min: 1, max: 500, message: 'Max File Upload Size must be between 1 and 500 MB.' },
            ]}
          >
            <InputNumber min={1} max={500} style={{ width: '100%' }} placeholder="Enter max file size in MB (1–500)" />
          </Form.Item>

          <Divider orientation="left">Visitor Logs</Divider>

          <Form.Item
            name="visitorLogRetentionDays"
            label="Visitor Log Retention (days)"
            tooltip="Visitor logs and sessions older than this are deleted daily. Use 0 to keep them forever."
            rules={[
              { required: true, message: 'Retention period is required.' },
              { type: 'number', min: 0, max: 3650, message: 'Retention must be between 0 and 3650 days.' },
            ]}
          >
            <InputNumber min={0} max={3650} style={{ width: '100%' }} placeholder="Days to keep visitor logs (0 = forever)" />
          </Form.Item>
      </Card>

      {/* RIGHT column — Security first, then Access Control + Maintenance + Save */}
      <div style={{ flex: '1 1 340px', display: 'flex', flexDirection: 'column', gap: 24 }}>

        <Card>
          <Divider orientation="left">
            <SafetyCertificateOutlined style={{ marginRight: 6 }} />
            Security
          </Divider>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
            <div style={{ flex: 1 }}>
              <Text strong>Require Two-Factor Authentication at login</Text>
              <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 0, marginTop: 4 }}>
                When enabled, every Super Admin account must complete authenticator-app
                verification at login (and is prompted to set it up if they haven&apos;t).
                Configure your own authenticator under <Text strong>My Profile</Text>.
              </Paragraph>
              <Text type="warning" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
                <WarningOutlined /> Set up your own authenticator in My Profile <Text strong>first</Text> —
                you can&apos;t enable this until you have, so you&apos;re never locked out.
              </Text>
            </div>
            <Switch
              checked={require2fa}
              disabled={!securityLoaded}
              loading={savingSecurity}
              onChange={handleToggle2fa}
              checkedChildren="ON"
              unCheckedChildren="OFF"
            />
          </div>
        </Card>

        <Card>
          <Divider orientation="left">Access Control</Divider>

          {/* Plain-text heading — NOT a Form.Item `label`, which AntD renders as
              <label htmlFor={switchId}> and would toggle the Switch when the text
              is clicked. Only the Switch itself changes the state now. */}
          <div style={{ marginBottom: 24 }}>
            <Text strong style={{ display: 'block', marginBottom: 8 }}>
              IP Blocker (geographic restriction)
            </Text>
            <Form.Item name="ipBlockerEnabled" valuePropName="checked" noStyle>
              <Switch checkedChildren="ON" unCheckedChildren="OFF" />
            </Form.Item>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                When enabled, a purchased plan only works from the country it was bought in —
                access from elsewhere is blocked. Admin-created organisations and super admins
                are always exempt. (Geolocation requires a CDN country header in production.)
              </Text>
            </div>
          </div>

          <Divider orientation="left">Maintenance</Divider>

          <div style={{ marginBottom: 24 }}>
            <Text strong style={{ display: 'block', marginBottom: 8 }}>
              Maintenance Mode
            </Text>
            <Form.Item name="maintenanceMode" valuePropName="checked" noStyle>
              <Switch checkedChildren="ON" unCheckedChildren="OFF" />
            </Form.Item>
            <div style={{ marginTop: 8 }}>
              <Text type="warning" style={{ fontSize: 12 }}>
                <WarningOutlined /> Enabling this <strong>signs out every user except Master Admins</strong> and
                shows them a maintenance screen — they cannot use the platform until you turn it off. Master
                Admins keep full access. Users are also emailed a heads-up when it&apos;s enabled.
              </Text>
            </div>
          </div>

          {/* Scheduled window — only relevant when maintenance is ON.
              Leaving either field blank means "no start" (active immediately) or
              "no end" (active until turned off manually). Both blank = legacy
              behaviour: active immediately and indefinitely. */}
          {maintenanceMode && (
            <>
              <Form.Item
                name="maintenanceStartAt"
                label="Scheduled Start (optional)"
                // Drop the value when the field unmounts (maintenance toggled
                // OFF) so re-enabling the toggle never resurrects a stale
                // window — works even without an intervening Save.
                preserve={false}
                extra={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Leave blank to start maintenance immediately on save.
                  </Text>
                }
              >
                {/* 12-hour clock with AM/PM is far easier to read than the
                    default 24-hour picker (two unlabeled columns). minuteStep:5
                    keeps the minute column short. */}
                <DatePicker
                  showTime={{
                    format: 'hh:mm A',
                    use12Hours: true,
                  }}
                  format="YYYY-MM-DD hh:mm A"
                  style={{ width: '100%' }}
                  placeholder="Pick a start date & time"
                />
              </Form.Item>

              <Form.Item
                name="maintenanceEndAt"
                label="Scheduled End (optional)"
                preserve={false}
                extra={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Maintenance will automatically lift at this time. Leave blank to keep
                    maintenance on until you turn it off manually.
                  </Text>
                }
                dependencies={['maintenanceStartAt']}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value) return Promise.resolve();
                      const start = getFieldValue('maintenanceStartAt');
                      if (start && !value.isAfter(start)) {
                        return Promise.reject(
                          new Error('Scheduled End must be after Scheduled Start.')
                        );
                      }
                      if (!start && !value.isAfter(dayjs())) {
                        return Promise.reject(
                          new Error('Scheduled End must be in the future.')
                        );
                      }
                      return Promise.resolve();
                    },
                  }),
                ]}
              >
                <DatePicker
                  showTime={{
                    format: 'hh:mm A',
                    use12Hours: true,
                  }}
                  format="YYYY-MM-DD hh:mm A"
                  style={{ width: '100%' }}
                  placeholder="Pick an end date & time"
                />
              </Form.Item>
            </>
          )}

          <Divider />

          <Form.Item>
            <Space>
              <Button
                type="primary"
                htmlType="submit"
                icon={<SaveOutlined />}
                loading={saving}
              >
                Save Settings
              </Button>
              <Button onClick={handleRefresh} loading={loading}>
                Reset
              </Button>
            </Space>
          </Form.Item>
        </Card>
      </div>
      </div>
      </Form>

      {/* SMTP (Email delivery) — master-admin managed, full width below */}
      <div style={{ marginTop: 24 }}>
        <SmtpSettings />
      </div>

      {/* Usage Report by Email — master-admin managed */}
      <div style={{ marginTop: 24 }}>
        <UsageReportSettings />
      </div>

      {/* Activity Reminders — master-admin managed */}
      <div style={{ marginTop: 24 }}>
        <ActivityReminderSettings />
      </div>

      {/* Inactivity Reminders — master-admin managed */}
      <div style={{ marginTop: 24 }}>
        <InactivityReminderSettings />
      </div>
    </div>
  );
};

export default SystemSettings;
