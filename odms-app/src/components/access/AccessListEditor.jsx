import React from 'react';
import { Select, Checkbox, DatePicker, Button, Space, Tag, Typography, Alert, Switch } from 'antd';
import { UserOutlined, TeamOutlined, DeleteOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';

const { Text } = Typography;

// Quick "access until" presets. Each computes a concrete end-of-day deadline
// from now, so the backend only ever stores a fixed instant (see setDocumentAccess).
const PRESETS = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
  { label: '1y', days: 365 },
];

/**
 * Shared editor for a Secure Folder / Document access list.
 *
 * Controlled: the parent owns `restricted` + `entries`. Each entry is
 * { subjectType, subjectId, label, canView, canDownload, canEdit, canDelete, expiresAt }.
 * `expiresAt` is an ISO string or null (permanent). View is always implied.
 *
 * Reused by DocumentDetail, FolderManagement and DocumentUpload so the four
 * capabilities + the time limit behave identically everywhere.
 */
export default function AccessListEditor({
  restricted,
  onRestrictedChange,
  entries = [],
  onEntriesChange,
  subjectOptions = [],
  showRestrictSwitch = true,
  restrictLabel = 'Restrict access',
  restrictHint,
}) {
  const [addValue, setAddValue] = React.useState(undefined);

  // Group the flat options into "Roles" and "Users" sections so the dropdown
  // shows titled headers (roles and users otherwise look identical in one list).
  const groupedOptions = React.useMemo(() => {
    const roles = subjectOptions.filter((o) => String(o.value).startsWith('role:'));
    const users = subjectOptions.filter((o) => String(o.value).startsWith('user:'));
    const groups = [];
    if (roles.length) groups.push({ label: 'Roles', title: 'Roles', options: roles });
    if (users.length) groups.push({ label: 'Users', title: 'Users', options: users });
    // Fallback: if a caller ever passes ungrouped values, show them flat.
    return groups.length ? groups : subjectOptions;
  }, [subjectOptions]);

  const addSubject = (value) => {
    if (!value) return;
    const [subjectType, subjectId] = value.split(':');
    if (entries.some((e) => e.subjectType === subjectType && e.subjectId === subjectId)) {
      setAddValue(undefined);
      return;
    }
    const label = subjectOptions.find((o) => o.value === value)?.label || subjectId;
    onEntriesChange([
      ...entries,
      { subjectType, subjectId, label, canView: true, canDownload: false, canEdit: false, canDelete: false, expiresAt: null },
    ]);
    setAddValue(undefined);
  };

  const removeEntry = (t, id) =>
    onEntriesChange(entries.filter((e) => !(e.subjectType === t && e.subjectId === id)));
  const toggleCap = (t, id, cap, checked) =>
    onEntriesChange(entries.map((e) => (e.subjectType === t && e.subjectId === id ? { ...e, [cap]: checked } : e)));
  const setExpiry = (t, id, iso) =>
    onEntriesChange(entries.map((e) => (e.subjectType === t && e.subjectId === id ? { ...e, expiresAt: iso } : e)));

  const showList = !showRestrictSwitch || restricted;

  return (
    <>
      {showRestrictSwitch && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ marginRight: 12 }}>
            <Text strong>{restrictLabel}</Text>
            {restrictHint && (
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>{restrictHint}</Text>
              </div>
            )}
          </div>
          <Switch checked={restricted} onChange={onRestrictedChange} checkedChildren="On" unCheckedChildren="Off" />
        </div>
      )}

      {showList ? (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="The uploader and Org Admins / HR always keep full access. Add the users or roles who should also have access below."
          />
          <Select
            style={{ width: '100%', marginBottom: 12 }}
            placeholder="Add a user or role…"
            showSearch
            value={addValue}
            optionFilterProp="label"
            onChange={addSubject}
            options={groupedOptions}
          />

          {entries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 16, color: '#999' }}>No users or roles added yet.</div>
          ) : (
            <div style={{ border: '1px solid #f0f0f0', borderRadius: 8, overflow: 'hidden' }}>
              {entries.map((e) => (
                <div key={`${e.subjectType}:${e.subjectId}`} style={{ padding: '10px 12px', borderBottom: '1px solid #f5f5f5' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Space size={6}>
                        {e.subjectType === 'role'
                          ? <TeamOutlined style={{ color: '#722ed1' }} />
                          : <UserOutlined style={{ color: '#1677ff' }} />}
                        <Text ellipsis={{ tooltip: e.label }} style={{ maxWidth: 180 }}>{e.label}</Text>
                        <Tag color={e.subjectType === 'role' ? 'purple' : 'blue'} style={{ fontSize: 10 }}>
                          {e.subjectType === 'role' ? 'Role' : 'User'}
                        </Tag>
                      </Space>
                    </div>
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => removeEntry(e.subjectType, e.subjectId)} />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 8, flexWrap: 'wrap' }}>
                    <Checkbox checked disabled>View</Checkbox>
                    <Checkbox checked={!!e.canDownload} onChange={(ev) => toggleCap(e.subjectType, e.subjectId, 'canDownload', ev.target.checked)}>Download</Checkbox>
                    <Checkbox checked={!!e.canEdit} onChange={(ev) => toggleCap(e.subjectType, e.subjectId, 'canEdit', ev.target.checked)}>Edit</Checkbox>
                    <Checkbox checked={!!e.canDelete} onChange={(ev) => toggleCap(e.subjectType, e.subjectId, 'canDelete', ev.target.checked)}>Delete</Checkbox>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>Access until</Text>
                    <DatePicker
                      size="small"
                      value={e.expiresAt ? dayjs(e.expiresAt) : null}
                      onChange={(d) => setExpiry(e.subjectType, e.subjectId, d ? d.endOf('day').toISOString() : null)}
                      disabledDate={(d) => d && d < dayjs().startOf('day')}
                      placeholder="No limit"
                    />
                    <Space size={0}>
                      {PRESETS.map((p) => (
                        <Button
                          key={p.days}
                          size="small"
                          type="link"
                          style={{ padding: '0 5px', fontSize: 12 }}
                          onClick={() => setExpiry(e.subjectType, e.subjectId, dayjs().add(p.days, 'day').endOf('day').toISOString())}
                        >
                          +{p.label}
                        </Button>
                      ))}
                      {e.expiresAt && (
                        <Button size="small" type="link" danger style={{ padding: '0 5px', fontSize: 12 }} onClick={() => setExpiry(e.subjectType, e.subjectId, null)}>
                          Clear
                        </Button>
                      )}
                    </Space>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
            View opens the document · Download saves a copy · Edit changes it · Delete removes it.
            &nbsp;“Access until” revokes the person’s access after that date (blank = no limit).
          </Text>
        </>
      ) : (
        <Alert
          type="warning"
          showIcon
          message="Not restricted — it follows normal visibility and folder settings. Turn on the switch above to limit it to specific users or roles."
        />
      )}
    </>
  );
}
