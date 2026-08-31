import { useEffect } from 'react';
import { Select, Tooltip } from 'antd';
import { BankOutlined } from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import superadminService from '../../services/superadmin.service.js';

// Pages that require an org context — navigate away when clearing
const orgScopedPaths = ['/documents', '/signatures', '/admin', '/reports'];

const OrgSwitcher = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedOrg, orgList, setSelectedOrg, clearSelectedOrg, setOrgList } = useOrgContextStore();

  useEffect(() => {
    // Fetches ALL organisations (admin-created and self-registered).
    superadminService.getOrgList().then((res) => {
      const orgs = res.data?.data || res.data || [];
      setOrgList(Array.isArray(orgs) ? orgs : []);
    }).catch(() => {});
  }, [setOrgList]);

  const handleChange = (orgId) => {
    if (!orgId) {
      clearSelectedOrg();
      if (orgScopedPaths.some((p) => location.pathname.startsWith(p))) {
        navigate('/dashboard');
      }
    } else {
      const org = orgList.find((o) => o.id === orgId);
      setSelectedOrg(org);
    }
  };

  return (
    <Tooltip title="Switch to view a specific organisation" placement="bottom">
      <Select
        value={selectedOrg?.id || undefined}
        onChange={handleChange}
        placeholder={
          <span style={{ color: '#8c8c8c' }}>
            <BankOutlined style={{ marginRight: 6 }} />
            Platform Overview
          </span>
        }
        style={{ minWidth: 200, maxWidth: 280, cursor: 'pointer' }}
        allowClear
        onClear={() => handleChange(null)}
        showSearch
        optionFilterProp="label"
        size="small"
        options={orgList.map((org) => ({
          value: org.id,
          label: org.name,
        }))}
        dropdownRender={(menu) => (
          <div>
            <div style={{
              padding: '6px 12px 4px',
              fontSize: 11,
              color: '#8c8c8c',
              borderBottom: '1px solid #f0f0f0',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}>
              <BankOutlined />
              All organisations
            </div>
            {menu}
          </div>
        )}
        dropdownStyle={{ minWidth: 240 }}
      />
    </Tooltip>
  );
};

export default OrgSwitcher;
