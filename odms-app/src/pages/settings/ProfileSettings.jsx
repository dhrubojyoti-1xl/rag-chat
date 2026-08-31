import { useState, useEffect, useCallback } from 'react';
import {
  Card, Form, Input, Button, Row, Col, Typography, Space,
  message, Badge, Divider, Select,
} from 'antd';
import {
  UserOutlined, LockOutlined, SafetyCertificateOutlined,
  SaveOutlined, PhoneOutlined, MailOutlined, DownOutlined, TeamOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import { useAuthStore } from '../../store/authStore.js';
import api from '../../services/api.js';
import { rules, getErrorMessage, toastMessages } from '../../utils/validation.js';
import { splitPhone, countryCodeOptions } from '../../utils/countryCodes.jsx';

const { Text, Title } = Typography;

const ProfileSettings = () => {
  const { user, setUser, logout } = useAuthStore();
  const navigate = useNavigate();
  const [profileForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const [profileLoading, setProfileLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  // Seed from the cached user phone so the dropdown reflects their existing
  // country immediately on first render (before the /auth/me fetch resolves).
  const [countryCode, setCountryCode] = useState(() => splitPhone(user?.phone).code);

  // Reset the password form when the page unmounts. If the user typed in
  // the password fields but never successfully changed the password (e.g.
  // wrong current password, mismatched confirm), Chrome/Edge would otherwise
  // grab those values on navigation and pop up "Update password?" — a false
  // alert since nothing actually changed. Clearing on unmount removes the
  // values before the browser's password manager can capture them.
  useEffect(() => {
    return () => {
      passwordForm.resetFields();
    };
    // passwordForm is stable across renders (AntD useForm returns the same
    // instance), so this only fires on unmount as intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch fresh user data on mount to ensure 2FA status is up-to-date
  const fetchCurrentUser = useCallback(async () => {
    try {
      const res = await api.get('/auth/me');
      const freshUser = res.data?.data?.user || res.data?.data || {};
      if (freshUser && Object.keys(freshUser).length > 0) {
        setUser({ ...user, ...freshUser });
        // Parse the stored phone so the country code dropdown reflects what
        // the user had set and the input shows only the local digits.
        const { code, local } = splitPhone(freshUser.phone || user?.phone || '');
        setCountryCode(code);
        // Update form fields with fresh data
        profileForm.setFieldsValue({
          firstName: freshUser.firstName || user?.firstName || '',
          lastName: freshUser.lastName || user?.lastName || '',
          email: freshUser.email || user?.email || '',
          phone: local,
        });
      }
    } catch {
      // Silently fail — use cached store data
    }
  }, []);

  useEffect(() => {
    fetchCurrentUser();
  }, [fetchCurrentUser]);

  const handleProfileUpdate = async (values) => {
    setProfileLoading(true);
    try {
      // Combine country code + local digits before sending so backend
      // stores the full international number (e.g. "+91 9876543210").
      const local = (values.phone || '').trim();
      const fullPhone = local ? `${countryCode} ${local}` : '';
      const res = await api.put('/auth/profile', {
        firstName: values.firstName,
        lastName: values.lastName,
        phone: fullPhone,
      });
      const updatedUser = res.data?.data?.user || res.data?.data || {};
      setUser({ ...user, ...updatedUser });
      message.success(toastMessages.profileUpdated);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update profile'));
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePasswordChange = async (values) => {
    setPasswordLoading(true);
    try {
      await api.put('/auth/change-password', {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      passwordForm.resetFields();
      // For security, end the current session after a password change and send
      // the user back to the Sign In page to re-authenticate with the new one.
      message.success('Password changed successfully. Please sign in again with your new password.');
      setTimeout(() => {
        logout();
        navigate('/login', { replace: true });
      }, 1200);
      return;
    } catch (error) {
      const errMsg = getErrorMessage(error, 'Failed to change password');
      const lowerMsg = errMsg.toLowerCase();
      if (lowerMsg.includes('current password') || lowerMsg.includes('incorrect') || lowerMsg.includes('wrong password')) {
        passwordForm.setFields([
          { name: 'currentPassword', errors: [errMsg] },
        ]);
      } else if (lowerMsg.includes('new password') || lowerMsg.includes('same as')) {
        passwordForm.setFields([
          { name: 'newPassword', errors: [errMsg] },
        ]);
      } else {
        message.error(errMsg);
      }
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="My Profile"
        subtitle="Manage your account details and preferences"
        breadcrumbs={[{ label: 'My Profile' }]}
      />

      <Row gutter={[24, 24]}>
        {/* Profile Information */}
        <Col xs={24} lg={12}>
          <Card
            title={
              <Space>
                <UserOutlined />
                <span>Personal Information</span>
              </Space>
            }
          >
            <Form
              form={profileForm}
              layout="vertical"
              onFinish={handleProfileUpdate}
              initialValues={{
                firstName: user?.firstName || '',
                lastName: user?.lastName || '',
                email: user?.email || '',
                // Show only the local digits in the input; the country code
                // lives in the addonBefore Select (countryCode state).
                phone: splitPhone(user?.phone).local,
              }}
            >
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item
                    name="firstName"
                    label="First Name"
                    rules={rules.firstName()} validateFirst
                    required
                  >
                    <Input prefix={<UserOutlined />} placeholder="First Name" maxLength={50} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    name="lastName"
                    label="Last Name"
                    rules={rules.lastName()} validateFirst
                    required
                  >
                    <Input prefix={<UserOutlined />} placeholder="Last Name" maxLength={50} />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="email"
                label="Email ID"
              >
                <Input
                  prefix={<MailOutlined />}
                  disabled
                  style={{ backgroundColor: '#f5f5f5' }}
                />
              </Form.Item>

              {/* Department is assigned by an administrator, so it's shown here
                  read-only (no `name` → not part of the editable form) purely so
                  the user can see which department they belong to. Sourced from
                  user.department.name, which /auth/me now returns. */}
              <Form.Item label="Department">
                <Input
                  prefix={<TeamOutlined />}
                  value={user?.department?.name || 'Not assigned'}
                  disabled
                  style={{ backgroundColor: '#f5f5f5' }}
                />
              </Form.Item>

              <Form.Item
                name="phone"
                label="Contact Number"
                rules={rules.phone()}
              >
                <Input
                  prefix={<PhoneOutlined style={{ transform: 'rotate(90deg)' }} />}
                  placeholder="Contact Number"
                  maxLength={15}
                  inputMode="numeric"
                  addonBefore={
                    <Select
                      value={countryCode}
                      onChange={setCountryCode}
                      style={{ width: 110 }}
                      showSearch
                      suffixIcon={<DownOutlined style={{ fontSize: 11, color: '#bfbfbf' }} />}
                      optionFilterProp="searchLabel"
                      options={countryCodeOptions}
                      // Render the dropdown next to its trigger instead of at
                      // document root — that prevents the popup being clipped
                      // by parent overflow or landing behind an overlapping
                      // element, which was the "not working" behaviour the
                      // tester reported.
                      getPopupContainer={(trigger) => trigger.parentElement}
                    />
                  }
                  onKeyDown={(e) => {
                    // Allow control keys (Backspace, Delete, Tab, arrows, etc.)
                    const allowedKeys = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
                    if (allowedKeys.includes(e.key)) return;
                    // Allow Ctrl/Cmd shortcuts (copy, paste, select all)
                    if (e.ctrlKey || e.metaKey) return;
                    // Only allow digits, +, -, (, ), and space
                    if (!/[\d+\-() ]/.test(e.key)) {
                      e.preventDefault();
                    }
                  }}
                />
              </Form.Item>

              <Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<SaveOutlined />}
                  loading={profileLoading}
                >
                  Save Changes
                </Button>
              </Form.Item>
            </Form>
          </Card>
        </Col>

        {/* Change Password */}
        <Col xs={24} lg={12}>
          <Card
            title={
              <Space>
                <LockOutlined />
                <span>Change Password</span>
              </Space>
            }
            style={{ marginBottom: 24 }}
          >
            <Form
              form={passwordForm}
              layout="vertical"
              onFinish={handlePasswordChange}
            >
              <Form.Item
                name="currentPassword"
                label="Current Password"
                validateTrigger={['onChange', 'onBlur']}
                rules={[
                  ...rules.currentPassword(),
                  {
                    // Verify the current password against the server as a REAL
                    // rule (on blur, and again on submit — AntD runs every rule
                    // on submit regardless of trigger). Doing it as a rule rather
                    // than a manual setFields means the "incorrect" error can't be
                    // wiped by the form's submit re-validation (the earlier bug:
                    // with a valid New Password, submit cleared this error before
                    // the API re-set it, so it flickered/hid). It also blocks the
                    // change-password call while the current password is wrong.
                    validateTrigger: 'onBlur',
                    validator: async (_, value) => {
                      const val = (value || '').trim();
                      if (!val || val.length < 8) return; // format rules handle these
                      try {
                        await api.post('/auth/verify-current-password', { currentPassword: val });
                      } catch (err) {
                        throw new Error(getErrorMessage(err, 'Current password is incorrect.'));
                      }
                    },
                  },
                ]}
              >
                <Input.Password
                  prefix={<LockOutlined />}
                  placeholder="Enter Current Password"
                  maxLength={16}
                  // Tell the browser this is the CURRENT password, not a new
                  // one. Combined with autoComplete="new-password" on the two
                  // fields below, this stops Chrome/Edge/etc. from asking
                  // "update password?" on navigation when the user typed but
                  // never successfully changed the password.
                  autoComplete="current-password"
                />
              </Form.Item>

              <Form.Item
                name="newPassword"
                label="New Password"
                dependencies={['currentPassword']}
                rules={[
                  ...rules.password('New Password'),
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue('currentPassword') !== value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error('New Password must be different from the Current Password.'),
                      );
                    },
                  }),
                ]}
              >
                <Input.Password
                  prefix={<LockOutlined />}
                  placeholder="Enter New Password"
                  maxLength={16}
                  autoComplete="new-password"
                />
              </Form.Item>

              <Form.Item
                name="confirmPassword"
                label="Confirm New Password"
                dependencies={['newPassword']}
                rules={rules.confirmPassword('newPassword')}
              >
                <Input.Password
                  prefix={<LockOutlined />}
                  placeholder="Re-enter New Password"
                  maxLength={16}
                  autoComplete="new-password"
                />
              </Form.Item>

              <Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<LockOutlined />}
                  loading={passwordLoading}
                >
                  Change Password
                </Button>
              </Form.Item>
            </Form>
          </Card>

          {/* 2FA Section */}
          <Card
            title={
              <Space>
                <SafetyCertificateOutlined />
                <span>Two-Factor Authentication</span>
              </Space>
            }
          >
            <div style={{ marginBottom: 16 }}>
              <Space size="middle">
                <Text strong>Authenticator App:</Text>
                {user?.is2faEnabled ? (
                  <Badge status="success" text={<Text style={{ color: '#52c41a' }}>Configured</Text>} />
                ) : (
                  <Badge status="error" text={<Text style={{ color: '#ff4d4f' }}>Not Configured</Text>} />
                )}
              </Space>
            </div>

            <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
              {user?.is2faEnabled
                ? 'Your authenticator app is configured. Whether 2FA is required at log in depends on your organisation\'s security settings.'
                : 'Two-factor authentication adds an extra layer of security to your account. Set up an authenticator app to enable it.'}
            </Text>

            <Link to="/2fa/setup">
              <Button type="default" icon={<SafetyCertificateOutlined />}>
                {user?.is2faEnabled ? 'Reconfigure 2FA' : 'Set Up 2FA'}
              </Button>
            </Link>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default ProfileSettings;
