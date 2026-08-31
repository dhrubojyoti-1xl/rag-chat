import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card, Input, Button, Space, Typography, Tag, Alert, Spin, Empty, Tooltip, message,
} from 'antd';
import {
  SendOutlined, RobotOutlined, UserOutlined, FileTextOutlined, FileProtectOutlined,
  ReloadOutlined, ClearOutlined, WarningOutlined, InfoCircleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import AssistantSources from '../../components/assistant/AssistantSources.jsx';
import AssistantAnswer from '../../components/assistant/AssistantAnswer.jsx';
import AssistantIndexPanel from '../../components/assistant/AssistantIndexPanel.jsx';
import assistantService from '../../services/assistant.service.js';
import { useAuthStore } from '../../store/authStore.js';
import { isOrgAdmin } from '../../utils/permissions.js';
import { inputCharCount } from '../../utils/helpers.js';

const { Text, Paragraph } = Typography;

// Shown on the empty state. Deliberately mirrors the questions management
// asked for — company FAQs, policies, processes and document search.
const EXAMPLE_QUESTIONS = [
  'What is the work-from-home policy?',
  'How do I apply for leave?',
  'What is the reimbursement process?',
  'Who do I contact for IT support?',
  'Find information about maternity leave',
];

const DEFAULT_MAX_QUESTION_CHARS = 1000;

export default function CompanyAssistant() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const canManageIndex = isOrgAdmin(user);

  const [status, setStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [turns, setTurns] = useState([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(null);

  const listEndRef = useRef(null);
  const inputRef = useRef(null);
  // The question that failed, so Retry re-sends exactly what was asked.
  const lastQuestionRef = useRef('');

  const maxChars = status?.maxQuestionChars || DEFAULT_MAX_QUESTION_CHARS;

  useEffect(() => {
    let cancelled = false;
    assistantService
      .getStatus()
      .then((res) => {
        if (!cancelled) setStatus(res.data?.data || { enabled: false });
      })
      .catch(() => {
        if (!cancelled) setStatus({ enabled: false, unavailable: true });
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the newest turn in view as the conversation grows.
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, asking]);

  const submit = useCallback(
    async (rawQuestion) => {
      const text = String(rawQuestion || '').trim();
      if (!text || asking) return;

      lastQuestionRef.current = text;
      setError(null);
      setQuestion('');
      setAsking(true);

      // Only completed exchanges are replayed as history, so a failed turn
      // never leaves a dangling question in the context sent to the server.
      const history = turns
        .filter((turn) => turn.answer)
        .flatMap((turn) => [
          { role: 'user', content: turn.question },
          { role: 'assistant', content: turn.answer },
        ]);

      setTurns((prev) => [...prev, { question: text, answer: null, sources: [], pending: true }]);

      try {
        const res = await assistantService.ask(text, history);
        const data = res.data?.data || {};
        setTurns((prev) =>
          prev.map((turn, i) =>
            i === prev.length - 1
              ? {
                  question: text,
                  answer: data.answer || '',
                  sources: data.sources || [],
                  grounded: Boolean(data.grounded),
                  meta: data.meta || {},
                  pending: false,
                }
              : turn,
          ),
        );
      } catch (err) {
        // The backend already returns a safe, user-facing message; it never
        // contains provider or prompt detail.
        const detail =
          err?.response?.data?.message ||
          'Sorry, the Company Assistant is temporarily unavailable. Please try again.';
        setError(detail);
        // Drop the pending turn so the transcript never shows a half exchange.
        setTurns((prev) => prev.slice(0, -1));
      } finally {
        setAsking(false);
        inputRef.current?.focus();
      }
    },
    [asking, turns],
  );

  const clearChat = () => {
    setTurns([]);
    setError(null);
    lastQuestionRef.current = '';
    inputRef.current?.focus();
  };

  const openSource = (source) => {
    if (source.sourceType === 'policy') navigate('/admin/policy-documents');
    else navigate(`/documents/${source.sourceId}`);
  };

  // ── Feature not configured ────────────────────────────────────────────────
  if (!statusLoading && status && !status.enabled) {
    return (
      <div>
        <PageHeader
          title="Company Assistant"
          subtitle="Ask questions about your company's approved documents and policies."
          breadcrumbs={[{ label: 'Company Assistant' }]}
        />
        <Alert
          type="info"
          showIcon
          message="The Company Assistant is not enabled yet"
          description={
            canManageIndex
              ? 'This feature needs an Anthropic API key configured on the server (ANTHROPIC_API_KEY). Once it is set, the assistant becomes available to your team automatically.'
              : 'This feature has not been switched on for your organisation yet. Please contact your administrator.'
          }
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Company Assistant"
        subtitle="Answers come only from the approved company documents you already have access to."
        breadcrumbs={[{ label: 'Company Assistant' }]}
        extra={
          turns.length > 0 ? (
            <Button icon={<ClearOutlined />} onClick={clearChat} disabled={asking}>
              New chat
            </Button>
          ) : null
        }
      />

      {canManageIndex && <AssistantIndexPanel />}

      <Card
        styles={{ body: { padding: 0 } }}
        style={{ display: 'flex', flexDirection: 'column' }}
      >
        {/* Conversation. aria-live so a screen reader announces each answer as
            it arrives rather than leaving the user to discover it. */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Company Assistant conversation"
          style={{
            padding: 16,
            // Tall enough to be usable, capped so the composer stays on screen.
            minHeight: 320,
            maxHeight: 'calc(100vh - 420px)',
            overflowY: 'auto',
          }}
        >
          {statusLoading ? (
            <div style={{ textAlign: 'center', padding: 48 }}>
              <Spin tip="Loading the Company Assistant..." />
            </div>
          ) : turns.length === 0 ? (
            <Empty
              image={<RobotOutlined style={{ fontSize: 48, opacity: 0.45 }} />}
              styles={{ image: { height: 'auto', marginBottom: 12 } }}
              description={
                <div style={{ maxWidth: 560, margin: '0 auto' }}>
                  <Paragraph style={{ marginBottom: 4 }}>
                    Ask about company policies, processes, documents, benefits, or other approved
                    company information.
                  </Paragraph>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    The assistant only searches documents you are already allowed to open.
                  </Text>
                  <div style={{ marginTop: 20 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>Try asking:</Text>
                    <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                      {EXAMPLE_QUESTIONS.map((example) => (
                        <Button
                          key={example}
                          size="small"
                          onClick={() => submit(example)}
                          disabled={asking}
                        >
                          {example}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              }
            />
          ) : (
            <Space direction="vertical" size={20} style={{ width: '100%' }}>
              {turns.map((turn, index) => (
                <div key={`${index}-${turn.question.slice(0, 24)}`}>
                  {/* Question */}
                  <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                    <UserOutlined style={{ marginTop: 4, opacity: 0.55 }} aria-hidden="true" />
                    <Text strong style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {turn.question}
                    </Text>
                  </div>

                  {/* Answer */}
                  <div style={{ display: 'flex', gap: 10, paddingLeft: 2 }}>
                    <RobotOutlined style={{ marginTop: 4, opacity: 0.55 }} aria-hidden="true" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      {turn.pending ? (
                        <Space>
                          <Spin size="small" />
                          <Text type="secondary">Searching your company documents…</Text>
                        </Space>
                      ) : (
                        <>
                          <AssistantAnswer text={turn.answer} />

                          {turn.grounded && turn.sources.length > 0 && (
                            <AssistantSources sources={turn.sources} onOpen={openSource} />
                          )}

                          {!turn.grounded && (
                            <div style={{ marginTop: 8 }}>
                              <Tag icon={<InfoCircleOutlined />} color="default">
                                No supporting company document found
                              </Tag>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </Space>
          )}
          <div ref={listEndRef} />
        </div>

        {/* Error + retry */}
        {error && (
          <div style={{ padding: '0 16px 12px' }}>
            <Alert
              type="error"
              showIcon
              message={error}
              action={
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  onClick={() => submit(lastQuestionRef.current)}
                  disabled={asking || !lastQuestionRef.current}
                >
                  Retry
                </Button>
              }
              closable
              onClose={() => setError(null)}
            />
          </div>
        )}

        {/* Composer */}
        <div style={{ borderTop: '1px solid rgba(128,128,128,0.2)', padding: 12 }}>
          <Space.Compact style={{ width: '100%' }}>
            <Input.TextArea
              ref={inputRef}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              // Enter sends, Shift+Enter adds a line — the convention users
              // expect from a chat box.
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  submit(question);
                }
              }}
              placeholder="Ask about a company policy, process or document…"
              aria-label="Your question for the Company Assistant"
              autoSize={{ minRows: 1, maxRows: 5 }}
              maxLength={maxChars}
              count={inputCharCount}
              disabled={asking || statusLoading}
            />
            <Tooltip title="Send (Enter)">
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={() => submit(question)}
                loading={asking}
                disabled={statusLoading || !question.trim()}
                aria-label="Send question"
                style={{ height: 'auto' }}
              >
                Ask
              </Button>
            </Tooltip>
          </Space.Compact>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <WarningOutlined /> Answers are generated from your company&apos;s approved documents.
              Check the linked source before acting on anything important.
            </Text>
          </div>
        </div>
      </Card>
    </div>
  );
}
