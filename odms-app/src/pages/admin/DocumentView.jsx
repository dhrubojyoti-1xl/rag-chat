import { useEffect, useState } from 'react';
import { Card, Typography, Button, Space, Spin, message } from 'antd';
import { ArrowLeftOutlined, EditOutlined } from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import documentService from '../../services/document.service';
import { Table, Tag } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import orgSettingsService from '../../services/orgSettings.service';
import { Modal, Form, Input } from 'antd';
import PageHeader from '../../components/common/PageHeader.jsx';
import { formatDateTime } from '../../utils/helpers.js';

const { Title, Text } = Typography;

const DocumentView = () => {
    const { id } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [doc, setDoc] = useState(null);

    const [activeLinks, setActiveLinks] = useState([]);
    const [loadingLinks, setLoadingLinks] = useState(false);
   
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [form] = Form.useForm();

    useEffect(() => {
        fetchDoc();
    }, [id]);

    useEffect(() => {
    fetchDoc();
    fetchActiveLinks();
}, [id]);

    const fetchActiveLinks = async () => {
    setLoadingLinks(true);
    try {
        const res = await orgSettingsService.getSecureLinks();
        const links = res.data?.data?.links || [];

        // Filter links for this document only
        const filtered = links.filter(l => l.documentId === id);

        setActiveLinks(filtered);
    } catch {
        setActiveLinks([]);
    } finally {
        setLoadingLinks(false);
    }
};

const openEditModal = () => {
    form.setFieldsValue({
        title: doc.title,
        department: doc.department,
        description: doc.description,
    });
    setIsModalOpen(true);
};

const handleUpdate = async () => {
    try {
        const values = await form.validateFields();

        await documentService.update(id, values); // your API

        message.success('Document updated successfully.');
        setIsModalOpen(false);
        fetchDoc(); // refresh data
    } catch (err) {
        message.error('Unable to update. Please try again.');
    }
};

    const fetchDoc = async () => {
        setLoading(true);
        try {
            //   const res = await documentService.getById(id);
            //   setDoc(res.data?.data);
            // const res = await documentService.getByIdAdmin(id);
            // setDoc(res.data?.data);     
            // console.log('res.data:', res.data);  
            // setDoc(res.data?.data ?? res.data ?? null);
            const res = await documentService.getByIdAdmin(id);
            const docData = res.data?.data ?? res.data ?? null;
            console.log('API Response:', docData);
            setDoc(docData);
        } catch {
            message.error('Unable to load document. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return <Spin style={{ display: 'block', margin: '100px auto' }} />;
    }

    if (!doc) {
        return <Text>Document not found</Text>;
    }

    const linkColumns = [
         {
      title: 'Document Name',
      dataIndex: ['document', 'title'],
      key: 'doc',
      ellipsis: true,
    },
    {
        title: 'Access',
        dataIndex: 'permissions',
        key: 'access',
        render: (v, record) => (
            <Space size={4}>
                <Tag color={v === 'download' ? 'blue' : 'green'}>
                    {v === 'download' ? 'View & Download' : 'View'}
                </Tag>
                {record.passwordHash && (
                    <LockOutlined style={{ color: '#faad14' }} />
                )}
            </Space>
        ),
    },
    {
        title: 'Expiry',
        dataIndex: 'expiresAt',
        render: (d) => d ? formatDateTime(d) : '-',
    },
    {
        title: 'Views',
        dataIndex: 'accessCount',
    },
];

    return (
        
        <div>
             <PageHeader
        title="Security Settings"
        subtitle="Configure organisation security policies and preferences"
        breadcrumbs={[{ label: 'Administration' }, { label: 'Security Settings' }]}
      />

            <Space style={{ marginBottom: 16 }}>
                <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
                    Back
                </Button>

                {/* <Button
                    type="primary"
                    icon={<EditOutlined />}
                    // onClick={() => navigate(`/documents/edit/${id}`)}
                    onClick={openEditModal}
                >
                    Edit
                </Button> */}
            </Space>

            {activeLinks.length > 0 && (
    <Card
        title="Active Secure Links"
        style={{ marginTop: 20 }}
    >
        <Table
            columns={linkColumns}
            dataSource={activeLinks}
            rowKey="id"
            loading={loadingLinks}
            size="small"
            showSorterTooltip={{ target: 'sorter-icon' }}
            pagination={false}
        />
    </Card>
)}

 <Modal
            title="Edit Document"
            open={isModalOpen}
            onCancel={() => setIsModalOpen(false)}
            onOk={handleUpdate}
            okText="Update"
            destroyOnClose
        >
            <Form form={form} layout="vertical">
                <Form.Item
                    name="title"
                    label="Document Name"
                    rules={[{ required: true }]}
                >
                    <Input />
                </Form.Item>

                <Form.Item name="department" label="Department">
                    <Input />
                </Form.Item>

                <Form.Item name="description" label="Discription">
                    <Input.TextArea rows={3} />
                </Form.Item>
            </Form>
        </Modal>

        </div>
    );
};

export default DocumentView;