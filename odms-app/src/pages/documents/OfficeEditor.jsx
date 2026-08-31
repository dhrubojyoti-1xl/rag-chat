import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Spin, Result, Button } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import documentService from '../../services/document.service.js';
import { getOrgPolicyOfficeConfig } from '../../services/policyTemplate.service.js';
import { getErrorMessage } from '../../utils/validation.js';

/**
 * Full-page OnlyOffice editor. Fetches the signed editor config from the API,
 * loads the Document Server's api.js, and mounts the editor. Saving is handled
 * entirely server-side (the Document Server posts back to our save callback,
 * which stores a new version) — this page just hosts the editor.
 *
 * `entity` selects what is being edited: a document (default) or an uploaded
 * policy — each has its own config endpoint and "back" destination.
 */
const OfficeEditor = ({ entity = 'document' }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const viewOnly = searchParams.get('mode') === 'view';
  const version = searchParams.get('version') || undefined;
  const isPolicy = entity === 'policy';
  const backPath = isPolicy ? '/admin/policy-documents' : `/documents/${id}`;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const editorRef = useRef(null);
  const instanceRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let scriptEl = null;

    const mountEditor = (documentServerUrl, config) => {
      // Load the Document Server's API script once, then instantiate the editor.
      const apiSrc = `${documentServerUrl.replace(/\/$/, '')}/web-apps/apps/api/documents/api.js`;
      const start = () => {
        if (cancelled) return;
        if (!window.DocsAPI) {
          setError('The Office editor failed to load. Check that the Document Server is reachable.');
          setLoading(false);
          return;
        }
        try {
          // eslint-disable-next-line new-cap
          instanceRef.current = new window.DocsAPI.DocEditor('office-editor-placeholder', {
            ...config,
            width: '100%',
            height: '100%',
            events: {
              onError: () => {},
              onDocumentReady: () => setLoading(false),
            },
          });
        } catch (e) {
          setError(e?.message || 'Could not start the Office editor.');
          setLoading(false);
        }
      };

      const existing = document.querySelector(`script[src="${apiSrc}"]`);
      if (existing && window.DocsAPI) {
        start();
      } else if (existing) {
        existing.addEventListener('load', start, { once: true });
      } else {
        scriptEl = document.createElement('script');
        scriptEl.src = apiSrc;
        scriptEl.async = true;
        scriptEl.onload = start;
        scriptEl.onerror = () => {
          if (cancelled) return;
          setError('Could not load the Office editor from the Document Server.');
          setLoading(false);
        };
        document.body.appendChild(scriptEl);
      }
    };

    (isPolicy ? getOrgPolicyOfficeConfig(id, { view: viewOnly }) : documentService.getOfficeConfig(id, { view: viewOnly, version }))
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data || res.data || {};
        if (!data.documentServerUrl || !data.config) {
          setError('Office editing is not configured on this server.');
          setLoading(false);
          return;
        }
        mountEditor(data.documentServerUrl, data.config);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getErrorMessage(err, `Unable to open this ${isPolicy ? 'policy' : 'document'} for editing.`));
        setLoading(false);
      });

    return () => {
      cancelled = true;
      // Tear down the editor so it doesn't keep a lock / socket open.
      try { instanceRef.current?.destroyEditor?.(); } catch { /* noop */ }
    };
  }, [id, isPolicy, viewOnly, version]);

  if (error) {
    return (
      <Result
        status="warning"
        title="Can't open the Office editor"
        subTitle={error}
        extra={
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate(backPath)}>
            {isPolicy ? 'Back to policies' : 'Back to document'}
          </Button>
        }
      />
    );
  }

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: '#fff', zIndex: 1000 }}>
      <div style={{ padding: '8px 12px', borderBottom: '1px solid #f0f0f0', flexShrink: 0 }}>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(backPath)}>
          {isPolicy ? 'Back to policies' : 'Back to document'}
        </Button>
      </div>
      <div style={{ flex: 1, position: 'relative' }}>
        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Spin size="large" tip="Opening editor…" />
          </div>
        )}
        <div id="office-editor-placeholder" ref={editorRef} style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  );
};

export default OfficeEditor;
