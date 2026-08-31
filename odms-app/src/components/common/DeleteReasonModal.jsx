import { useState, useEffect } from 'react';
import { Modal, Input, Typography, Alert } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';

const { Text } = Typography;

/**
 * Controlled Delete — a confirmation dialog that REQUIRES a reason before the
 * deletion proceeds. The reason is passed to onConfirm and recorded server-side
 * (document field + audit log) for accountability.
 *
 * Props: open, title, itemName, loading, onCancel, onConfirm(reason).
 */
const DeleteReasonModal = ({
  open,
  title = 'Delete',
  itemName,
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');

  // Clear the field whenever the dialog opens, so a previous reason never leaks
  // into the next deletion.
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const trimmed = reason.trim();

  return (
    <Modal
      open={open}
      title={<span><ExclamationCircleOutlined style={{ color: '#faad14', marginRight: 8 }} />{title}</span>}
      onCancel={onCancel}
      onOk={() => onConfirm(trimmed)}
      okText="Delete"
      okButtonProps={{ danger: true, disabled: !trimmed, loading }}
      cancelButtonProps={{ disabled: loading }}
      destroyOnClose
      maskClosable={!loading}
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message={itemName ? `You are about to delete "${itemName}".` : 'You are about to delete this item.'}
      />
      <Text strong>Reason for deletion <Text type="danger">*</Text></Text>
      <Input.TextArea
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        showCount
        placeholder="Why is this being deleted? This is recorded for accountability."
        style={{ marginTop: 6 }}
        autoFocus
      />
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
        A reason is required. It is saved to the audit log.
      </Text>
    </Modal>
  );
};

export default DeleteReasonModal;
