import { useState } from 'react';
import {
  Modal, Button, Upload, Table, Tag, Tooltip, Alert, Space, Typography, message,
} from 'antd';
import {
  InboxOutlined, DownloadOutlined, CheckCircleOutlined, CloseCircleOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import userService from '../../services/user.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Text, Paragraph } = Typography;
const { Dragger } = Upload;

// Header → row-key mapping. Keys are normalised (lowercase, letters only) so
// "First Name", "first_name", "FirstName" all map to the same field.
const HEADER_MAP = {
  firstname: 'firstName',
  lastname: 'lastName',
  email: 'email', emailid: 'email', emailaddress: 'email',
  role: 'role',
  department: 'department', dept: 'department',
  phone: 'phone', phonenumber: 'phone', mobile: 'phone', contactnumber: 'phone',
};
const normKey = (k) => String(k).trim().toLowerCase().replace(/[^a-z]/g, '');
const mapRow = (obj) => {
  const out = {};
  Object.entries(obj).forEach(([k, v]) => {
    const mapped = HEADER_MAP[normKey(k)];
    if (mapped) out[mapped] = typeof v === 'string' ? v.trim() : v;
  });
  return out;
};

export default function BulkUserImport({ open, onClose, onImported }) {
  const [parsedRows, setParsedRows] = useState([]);       // mapped rows from the file
  const [preview, setPreview] = useState(null);           // { rows, summary } from backend
  const [previewing, setPreviewing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState(null);             // { created, failed, summary }
  const [fileName, setFileName] = useState('');

  const reset = () => {
    setParsedRows([]); setPreview(null); setResult(null); setFileName('');
    setPreviewing(false); setCreating(false);
  };
  const handleClose = () => { reset(); onClose(); };

  const downloadTemplate = () => {
    const headers = ['First Name', 'Last Name', 'Email', 'Role', 'Department', 'Phone'];
    const example = ['Asha', 'Rao', 'asha.rao@company.com', 'employee', 'Finance', '9876543210'];
    const ws = XLSX.utils.aoa_to_sheet([headers, example]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Users');
    XLSX.writeFile(wb, 'user-import-template.xlsx');
  };

  // Export problem rows in the SAME template format + an Error column, so the
  // client can fix them and re-upload just those.
  const toExportRow = (r, err) => ({
    'First Name': r.firstName, 'Last Name': r.lastName, Email: r.email,
    Role: r.role, Department: r.department, Phone: r.phone, Error: err,
  });
  const exportRows = (rows, filename) => {
    if (!rows.length) return;
    const ws = XLSX.utils.json_to_sheet(rows, {
      header: ['First Name', 'Last Name', 'Email', 'Role', 'Department', 'Phone', 'Error'],
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rows');
    XLSX.writeFile(wb, filename);
  };
  const downloadPreviewIssues = () => exportRows(
    (preview?.rows || []).filter((r) => !r.valid).map((r) => toExportRow(r, r.errors.join(' '))),
    'user-import-issues.xlsx',
  );
  // After a create attempt: everything that ISN'T now a user = preview-invalid
  // rows (skipped) + create-time failures.
  const downloadFailed = () => {
    const failedByEmail = new Map((result?.failed || []).map((f) => [f.email, f.error]));
    const rows = (preview?.rows || [])
      .map((r) => {
        const err = !r.valid ? r.errors.join(' ') : (failedByEmail.get(r.email) || null);
        return err ? toExportRow(r, err) : null;
      })
      .filter(Boolean);
    exportRows(rows, 'user-import-failed.xlsx');
  };
  const hasUncreated = (preview?.rows || []).some(
    (r) => !r.valid || (result?.failed || []).some((f) => f.email === r.email),
  );

  // Parse the chosen CSV/XLSX with SheetJS, map headers, then ask the backend to
  // validate (dry-run). `beforeUpload` returns false so nothing is auto-uploaded.
  const handleFile = async (file) => {
    setResult(null);
    setFileName(file.name);
    setPreviewing(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(ws, { defval: '' });
      const rows = json.map(mapRow).filter((r) => Object.values(r).some((v) => String(v ?? '').trim()));
      if (rows.length === 0) {
        message.error('No rows found. Use the template and fill in at least one user.');
        setPreviewing(false);
        return false;
      }
      setParsedRows(rows);
      const res = await userService.bulkPreview(rows);
      setPreview(res.data?.data || res.data);
    } catch (err) {
      message.error(getErrorMessage(err, 'Could not read this file. Please use the template (CSV or XLSX).'));
    } finally {
      setPreviewing(false);
    }
    return false; // prevent AntD auto-upload
  };

  const handleCreate = async () => {
    const valid = (preview?.rows || []).filter((r) => r.valid);
    if (valid.length === 0) return;
    setCreating(true);
    try {
      // Send only the valid rows (stripped of preview-only fields).
      const rows = valid.map(({ firstName, lastName, email, role, department, phone }) =>
        ({ firstName, lastName, email, role, department, phone }));
      const res = await userService.bulkCreate(rows);
      const data = res.data?.data || res.data;
      setResult(data);
      if (data.summary.created > 0) {
        message.success(`${data.summary.created} user${data.summary.created > 1 ? 's' : ''} created — credentials emailed.`);
        onImported?.();
      }
    } catch (err) {
      message.error(getErrorMessage(err, 'Bulk import failed.'));
    } finally {
      setCreating(false);
    }
  };

  const previewColumns = [
    { title: '#', dataIndex: 'index', width: 50 },
    {
      title: 'Name', key: 'name', render: (_, r) => `${r.firstName} ${r.lastName}`.trim() || <Text type="secondary">—</Text>,
    },
    { title: 'Email', dataIndex: 'email', ellipsis: true },
    { title: 'Role', dataIndex: 'role', width: 110 },
    { title: 'Department', dataIndex: 'department', width: 130, render: (d) => d || <Text type="secondary">—</Text> },
    {
      title: 'Status', key: 'status', width: 240,
      render: (_, r) => (r.valid
        ? (
          <Space size={4} wrap>
            <Tag color="success" icon={<CheckCircleOutlined />}>Valid</Tag>
            {r.notes?.length > 0 && (
              <Tooltip title={r.notes.join(' ')}>
                <Tag color="processing">Will create</Tag>
              </Tooltip>
            )}
          </Space>
        )
        : (
          <Tooltip title={r.errors.join(' ')}>
            <Tag color="error" icon={<CloseCircleOutlined />}>{r.errors[0]}{r.errors.length > 1 ? ` (+${r.errors.length - 1})` : ''}</Tag>
          </Tooltip>
        )),
    },
  ];

  const validCount = preview?.summary?.valid || 0;
  const invalidCount = preview?.summary?.invalid || 0;

  return (
    <Modal
      title={<Space><UsergroupAddOutlined />Bulk Import Users</Space>}
      open={open}
      onCancel={handleClose}
      width={860}
      destroyOnClose
      footer={[
        <Button key="cancel" onClick={handleClose}>Close</Button>,
        !result && (
          <Button
            key="create"
            type="primary"
            loading={creating}
            disabled={!preview || validCount === 0}
            onClick={handleCreate}
          >
            {validCount > 0 ? `Create ${validCount} User${validCount > 1 ? 's' : ''}` : 'Create Users'}
          </Button>
        ),
      ].filter(Boolean)}
    >
      {/* Result view (after creating) */}
      {result ? (
        <>
          <Alert
            type={result.summary.failed === 0 ? 'success' : 'warning'}
            showIcon
            style={{ marginBottom: 12 }}
            message={`${result.summary.created} created, ${result.summary.failed} failed`}
            description={`Each new user was emailed their login credentials.${result.summary.rolesCreated ? ` ${result.summary.rolesCreated} new role${result.summary.rolesCreated > 1 ? 's' : ''} created.` : ''}${result.summary.departmentsCreated ? ` ${result.summary.departmentsCreated} new department${result.summary.departmentsCreated > 1 ? 's' : ''} created.` : ''}`}
          />
          {hasUncreated && (
            <Button
              icon={<DownloadOutlined />}
              onClick={downloadFailed}
              style={{ marginBottom: 12 }}
            >
              Download rows to fix &amp; re-import
            </Button>
          )}
          {result.failed.length > 0 && (
            <Table
              size="small"
              rowKey={(r) => r.email}
              pagination={false}
              columns={[
                { title: 'Email', dataIndex: 'email' },
                { title: 'Reason', dataIndex: 'error' },
              ]}
              dataSource={result.failed}
            />
          )}
        </>
      ) : (
        <>
          <Paragraph type="secondary" style={{ marginBottom: 12 }}>
            Upload a CSV or Excel file with columns <Text code>First Name, Last Name, Email, Role, Department, Phone</Text>.
            Each new user is emailed their login credentials, and any role or department that doesn&apos;t exist yet is created automatically (new roles get a default permission set you can refine later). <Button type="link" style={{ padding: 0 }} icon={<DownloadOutlined />} onClick={downloadTemplate}>Download template</Button>
          </Paragraph>

          <Dragger
            accept=".csv,.xlsx,.xls"
            multiple={false}
            showUploadList={false}
            beforeUpload={handleFile}
            disabled={previewing}
          >
            <p className="ant-upload-drag-icon"><InboxOutlined /></p>
            <p className="ant-upload-text">{previewing ? 'Reading file…' : 'Click or drag a CSV / Excel file here'}</p>
            <p className="ant-upload-hint">{fileName ? `Selected: ${fileName}` : 'Supports .csv, .xlsx'}</p>
          </Dragger>

          {preview && (
            <div style={{ marginTop: 16 }}>
              <Alert
                type={invalidCount === 0 ? 'success' : 'info'}
                showIcon
                style={{ marginBottom: 12 }}
                message={`${preview.summary.total} rows — ${validCount} valid, ${invalidCount} with issues`}
                description={invalidCount > 0 ? 'Rows with issues are skipped. Fix them in your file and re-upload, or create the valid ones now.' : 'All rows look good. Click Create to add them.'}
              />
              {invalidCount > 0 && (
                <Button
                  icon={<DownloadOutlined />}
                  onClick={downloadPreviewIssues}
                  style={{ marginBottom: 12 }}
                >
                  Download rows with issues
                </Button>
              )}
              <Table
                size="small"
                rowKey="index"
                columns={previewColumns}
                dataSource={preview.rows}
                pagination={preview.rows.length > 10 ? { pageSize: 10 } : false}
                scroll={{ x: 720 }}
                rowClassName={(r) => (r.valid ? '' : 'bulk-import-invalid-row')}
              />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
