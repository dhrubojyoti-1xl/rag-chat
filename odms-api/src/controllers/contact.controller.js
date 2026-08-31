import contactService from '../services/contact.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

// Resolve the originating client IP (behind proxies).
const getClientIp = (req) =>
  (req.headers['x-forwarded-for']?.split(',')[0]?.trim()) ||
  req.headers['x-real-ip'] ||
  req.ip ||
  null;

// ─── Public ───────────────────────────────────────────────────────────────

export const submitContact = catchAsync(async (req, res) => {
  const { name, email, phone, subject, message } = req.body;
  const record = await contactService.createMessage({
    name, email, phone, subject, message,
    ipAddress: getClientIp(req),
  });
  res.status(201).json(
    new ApiResponse(201, { id: record.id }, "Thank you! Your message has been received. We'll get back to you soon.")
  );
});

// ─── Super admin ────────────────────────────────────────────────────────────

export const listContactMessages = catchAsync(async (req, res) => {
  const { page, limit, status, search } = req.query;
  const result = await contactService.listMessages({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    status,
    search,
  });
  res.json(new ApiResponse(200, result, 'Contact messages retrieved.'));
});

export const markContactRead = catchAsync(async (req, res) => {
  const msg = await contactService.markRead(req.params.id);
  res.json(new ApiResponse(200, msg, 'Message marked as read.'));
});

export const deleteContactMessage = catchAsync(async (req, res) => {
  await contactService.deleteMessage(req.params.id);
  res.json(new ApiResponse(200, null, 'Message deleted.'));
});
