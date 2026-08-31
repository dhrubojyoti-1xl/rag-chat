import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import visitorLogService from '../services/visitorLog.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';

// Shared filter extraction from query string.
const filtersFromQuery = (q) => ({
  search: q.search,
  orgId: q.orgId,
  userId: q.userId,
  eventType: q.eventType,
  browser: q.browser,
  device: q.device,
  path: q.path,
  ipAddress: q.ipAddress,
  startDate: q.startDate,
  endDate: q.endDate,
  // Viewer's IANA timezone, used only by the export to render local timestamps.
  tz: q.tz,
});

export const getVisitorLogs = catchAsync(async (req, res) => {
  const result = await visitorLogService.getVisitorLogs({
    page: parseInt(req.query.page, 10) || 1,
    limit: parseInt(req.query.limit, 10) || 20,
    ...filtersFromQuery(req.query),
  });
  res.json(new ApiResponse(200, result, 'Visitor logs retrieved'));
});

export const getVisitorLogStats = catchAsync(async (req, res) => {
  const stats = await visitorLogService.getStats(filtersFromQuery(req.query));
  res.json(new ApiResponse(200, stats, 'Visitor log stats retrieved'));
});

export const getVisitorPageAnalytics = catchAsync(async (req, res) => {
  const data = await visitorLogService.getPageAnalytics({
    ...filtersFromQuery(req.query),
    limit: parseInt(req.query.limit, 10) || 50,
  });
  res.json(new ApiResponse(200, data, 'Page analytics retrieved'));
});

export const getVisitorSession = catchAsync(async (req, res) => {
  const result = await visitorLogService.getSession(req.params.sessionId);
  if (!result) throw new ApiError(404, 'Session not found');
  res.json(new ApiResponse(200, result, 'Session details retrieved'));
});

// ─── Export (CSV | Excel | PDF) ──────────────────────────────────────────
// Headers must match the on-screen table column labels in
// odms-website/src/pages/superadmin/VisitorLogs.jsx so exported reports read
// the same as the app (QA: "When" not "Date", "IP" not "IP Address"). The extra
// columns below (Email, Page Title, OS, Device, Duration) are added detail the
// compact table folds together and have no on-screen label to conflict with.
const EXPORT_COLUMNS = [
  { key: 'date', header: 'When' },
  { key: 'user', header: 'User' },
  { key: 'email', header: 'Email' },
  { key: 'organisation', header: 'Organisation' },
  { key: 'eventType', header: 'Event' },
  { key: 'path', header: 'Path' },
  { key: 'pageTitle', header: 'Page Title' },
  { key: 'browser', header: 'Browser' },
  { key: 'os', header: 'OS' },
  { key: 'device', header: 'Device' },
  { key: 'ipAddress', header: 'IP' },
  { key: 'durationMs', header: 'Duration (ms)' },
];

export const exportVisitorLogs = catchAsync(async (req, res) => {
  const format = (req.query.format || 'csv').toLowerCase();
  const rows = await visitorLogService.getExportRows(filtersFromQuery(req.query));

  if (format === 'csv') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      EXPORT_COLUMNS.map((c) => esc(c.header)).join(','),
      ...rows.map((r) => EXPORT_COLUMNS.map((c) => esc(r[c.key])).join(',')),
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="visitor-logs.csv"');
    return res.send(csv);
  }

  if (format === 'excel' || format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Visitor Logs');
    ws.columns = EXPORT_COLUMNS.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.key === 'path' || c.key === 'pageTitle' ? 32 : 18,
    }));
    ws.getRow(1).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="visitor-logs.xlsx"');
    const buffer = await wb.xlsx.writeBuffer();
    return res.send(Buffer.from(buffer));
  }

  if (format === 'pdf') {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const fontSize = 7;
    const margin = 24;
    // Landscape A4 gives more horizontal room for the columns.
    const pageWidth = 842;
    const pageHeight = 595;
    // A compact subset of columns keeps the PDF readable.
    const cols = [
      { key: 'date', header: 'When', w: 110 },
      { key: 'user', header: 'User', w: 95 },
      { key: 'organisation', header: 'Org', w: 90 },
      { key: 'eventType', header: 'Event', w: 55 },
      { key: 'path', header: 'Path', w: 160 },
      { key: 'browser', header: 'Browser', w: 80 },
      { key: 'device', header: 'Device', w: 50 },
      { key: 'ipAddress', header: 'IP', w: 90 },
    ];
    const rowHeight = 14;

    let page = pdf.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    const drawHeader = () => {
      page.drawText('Visitor Logs', { x: margin, y, size: 12, font: bold, color: rgb(0.1, 0.1, 0.1) });
      y -= 18;
      let x = margin;
      cols.forEach((c) => {
        page.drawText(c.header, { x, y, size: fontSize, font: bold });
        x += c.w;
      });
      y -= rowHeight;
    };

    const clip = (text, width) => {
      const max = Math.floor(width / (fontSize * 0.5));
      // Helvetica (WinAnsi) can't encode arbitrary Unicode (emoji, non-Latin
      // names/titles) and would throw. Strip to printable ASCII so the export
      // never crashes on real-world data.
      const s = String(text ?? '').replace(/[^\x20-\x7E]/g, '');
      return s.length > max ? `${s.slice(0, Math.max(0, max - 3))}...` : s;
    };

    drawHeader();
    for (const r of rows) {
      if (y < margin + rowHeight) {
        page = pdf.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
        drawHeader();
      }
      let x = margin;
      cols.forEach((c) => {
        page.drawText(clip(r[c.key], c.w), { x, y, size: fontSize, font });
        x += c.w;
      });
      y -= rowHeight;
    }

    const bytes = await pdf.save();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="visitor-logs.pdf"');
    return res.send(Buffer.from(bytes));
  }

  throw new ApiError(400, `Unsupported export format: ${format}`);
});
