import { Switch, Button, Input, InputNumber, Row, Col, Typography, Space, Tooltip, Divider, Select } from 'antd';
import { PlusOutlined, DeleteOutlined, CheckOutlined } from '@ant-design/icons';

const { Text } = Typography;

// Country → currency lookup. Picking a country from the dropdown auto-fills
// the matching ISO 4217 currency code, so an admin can't accidentally pair
// "India" with "USD" (or worse, leave the currency blank). Match the brand-
// canonical list in the 1XLSoftHub admin so both products stay aligned —
// adding a new country here is the one place to edit.
const COUNTRIES = [
  { code: 'IN', name: 'India',           currency: 'INR' },
  { code: 'GB', name: 'United Kingdom',  currency: 'GBP' },
  { code: 'CA', name: 'Canada',          currency: 'CAD' },
  { code: 'AU', name: 'Australia',       currency: 'AUD' },
  { code: 'AE', name: 'UAE',             currency: 'AED' },
  { code: 'SG', name: 'Singapore',       currency: 'SGD' },
  { code: 'JP', name: 'Japan',           currency: 'JPY' },
  { code: 'EU', name: 'Europe (EUR)',    currency: 'EUR' },
  { code: 'BR', name: 'Brazil',          currency: 'BRL' },
  { code: 'MX', name: 'Mexico',          currency: 'MXN' },
  { code: 'ZA', name: 'South Africa',    currency: 'ZAR' },
];

// "Pricing per Country" section embedded in the Create/Edit Plan modal.
// Same features everywhere — only price + currency change per country. The
// Default (USD) price above is the universal fallback for any country without
// its own entry.
//
// Controlled:
//   enabled         boolean
//   onEnabledChange (bool) => void
//   rows            array of { countryCode, countryName, currency, monthly, yearly }
//   onRowsChange    (rows) => void
const PlanCountryPricing = ({ enabled, onEnabledChange, rows = [], onRowsChange, defaultMonthly = 0, defaultYearly = 0, onDefaultMonthlyChange, onDefaultYearlyChange }) => {
  const update = (idx, patch) =>
    onRowsChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  const addRow = () =>
    onRowsChange([...rows, { countryCode: '', countryName: '', currency: '', monthly: 0, yearly: 0 }]);
  const removeRow = (idx) => onRowsChange(rows.filter((_, i) => i !== idx));

  return (
    <>
      <Divider orientation="left" orientationMargin={0} style={{ fontSize: 13, color: '#888' }}>
        Pricing per Country
      </Divider>
      <div style={{ border: '1px solid var(--app-stat-border)', borderRadius: 8, padding: 16, marginBottom: 8, background: 'var(--app-panel-subtle-bg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <Text type="secondary" style={{ fontSize: 12, maxWidth: 520 }}>
            Optional. Same features everywhere — only the price/currency changes per country. The
            Default (USD) row is the universal fallback for any country without its own entry.
          </Text>
          <Space style={{ flexShrink: 0 }}>
            <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>Enable</Text>
            <Switch checked={enabled} onChange={onEnabledChange} />
          </Space>
        </div>

        {!enabled && (
          <Text type="secondary" italic style={{ fontSize: 12, display: 'block', marginTop: 10 }}>
            Disabled — using the Monthly / Yearly Price + Currency above for every country.
          </Text>
        )}

        {enabled && (
          <div style={{ marginTop: 14 }}>
            <Row gutter={8} style={{ marginBottom: 4 }}>
              <Col span={6}><Text type="secondary" style={{ fontSize: 11 }}>COUNTRY</Text></Col>
              <Col span={4}><Text type="secondary" style={{ fontSize: 11 }}>CURRENCY</Text></Col>
              <Col span={5}><Text type="secondary" style={{ fontSize: 11 }}>MONTHLY</Text></Col>
              <Col span={5}><Text type="secondary" style={{ fontSize: 11 }}>YEARLY</Text></Col>
              <Col span={4} style={{ textAlign: 'right' }}><Text type="secondary" style={{ fontSize: 11 }}>DEFAULT</Text></Col>
            </Row>

            {/* Pinned Default (USD) row — the universal fallback. Its values are
                the Monthly/Yearly Price ($) entered above; shown read-only here. */}
            <Row gutter={8} style={{ marginBottom: 8 }} align="middle">
              <Col span={6}>
                <Input value="Default (any country)" disabled
                  style={{ color: '#1890ff', fontWeight: 600, background: '#e6f4ff' }} />
              </Col>
              <Col span={4}><Input value="USD" disabled /></Col>
              <Col span={5}>
                <InputNumber min={0} value={defaultMonthly} style={{ width: '100%' }} prefix="$"
                  onChange={(v) => onDefaultMonthlyChange?.(v ?? 0)} />
              </Col>
              <Col span={5}>
                <InputNumber min={0} value={defaultYearly} style={{ width: '100%' }} prefix="$"
                  onChange={(v) => onDefaultYearlyChange?.(v ?? 0)} />
              </Col>
              <Col span={4} style={{ textAlign: 'right' }}>
                <Tooltip title="Universal USD fallback — kept in sync with the Pricing (USD) fields above">
                  <CheckOutlined style={{ color: '#1890ff' }} />
                </Tooltip>
              </Col>
            </Row>

            {rows.map((r, idx) => {
              // Disable any country already picked in another row so the
              // admin can't accidentally create duplicate rows for the
              // same country (the server would reject it anyway, but
              // failing fast in the form is friendlier UX).
              const takenElsewhere = new Set(
                rows.map((other, i) => (i === idx ? null : other.countryCode)).filter(Boolean)
              );
              return (
                <Row gutter={8} key={idx} style={{ marginBottom: 8 }} align="middle">
                  <Col span={6}>
                    {/* Country dropdown — picking a country also auto-fills
                        countryName and currency in the same setState call so
                        the row's three derived fields stay consistent without
                        the admin touching them. */}
                    <Select
                      style={{ width: '100%' }}
                      placeholder="— Pick country —"
                      value={r.countryCode || undefined}
                      onChange={(code) => {
                        const found = COUNTRIES.find((c) => c.code === code);
                        update(idx, {
                          countryCode: code,
                          countryName: found?.name || '',
                          currency: found?.currency || '',
                        });
                      }}
                      options={COUNTRIES.map((c) => ({
                        value: c.code,
                        label: `${c.name} (${c.code})`,
                        disabled: takenElsewhere.has(c.code),
                      }))}
                      showSearch
                      optionFilterProp="label"
                    />
                  </Col>
                  <Col span={4}>
                    {/* Currency — locked once a country is picked. Reads from
                        the COUNTRIES lookup so an admin can't accidentally
                        save "India" priced in USD. */}
                    <Input
                      value={r.currency}
                      disabled
                      placeholder="—"
                      style={{ textTransform: 'uppercase', color: '#595959', background: '#f5f5f5' }}
                    />
                  </Col>
                  <Col span={5}>
                    <InputNumber min={0} style={{ width: '100%' }} value={r.monthly}
                      onChange={(v) => update(idx, { monthly: v ?? 0 })} />
                  </Col>
                  <Col span={5}>
                    <InputNumber min={0} style={{ width: '100%' }} value={r.yearly}
                      onChange={(v) => update(idx, { yearly: v ?? 0 })} />
                  </Col>
                  <Col span={4} style={{ textAlign: 'right' }}>
                    <Tooltip title="Remove">
                      <Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => removeRow(idx)} />
                    </Tooltip>
                  </Col>
                </Row>
              );
            })}

            <Button size="small" icon={<PlusOutlined />} onClick={addRow} style={{ marginTop: 4 }}>
              Add country
            </Button>
          </div>
        )}
      </div>
    </>
  );
};

export default PlanCountryPricing;
