import supportTicketService from '../services/supportTicket.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ROLES } from '../utils/constants.js';

// Org admins & super admins see the whole organisation's submissions; every
// other role (hr/manager/employee/support-as-member) is scoped to their own.
// Returning undefined = "see all in org"; a user id = "own only".
const orgScopeUserId = (u) =>
  u?.role?.name === ROLES.ORG_ADMIN || u?.role?.name === ROLES.SUPER_ADMIN ? undefined : u.id;

// ─── ORG SIDE (any authenticated user; admins see all, others see own) ─────────

export const createTicket = catchAsync(async (req, res) => {
  const { subject, description, category, priority } = req.body;
  const ticket = await supportTicketService.createTicket({
    orgId: req.user.orgId,
    userId: req.user.id,
    subject,
    description,
    category,
    priority,
    files: req.files,
  });
  res.status(201).json(new ApiResponse(201, { ticket }, 'Support ticket created.'));
});

export const listOrgTickets = catchAsync(async (req, res) => {
  const { page, limit, status, search } = req.query;
  const result = await supportTicketService.listOrgTickets({
    orgId: req.user.orgId,
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    status,
    search,
    scopeUserId: orgScopeUserId(req.user),
  });
  res.json(new ApiResponse(200, result, 'Support tickets retrieved.'));
});

export const getOrgTicket = catchAsync(async (req, res) => {
  const ticket = await supportTicketService.getOrgTicket({
    orgId: req.user.orgId,
    ticketId: req.params.id,
    scopeUserId: orgScopeUserId(req.user),
  });
  res.json(new ApiResponse(200, { ticket }, 'Support ticket retrieved.'));
});

export const addOrgReply = catchAsync(async (req, res) => {
  const ticket = await supportTicketService.addOrgReply({
    orgId: req.user.orgId,
    ticketId: req.params.id,
    userId: req.user.id,
    message: req.body.message,
    scopeUserId: orgScopeUserId(req.user),
    files: req.files,
  });
  res.status(201).json(new ApiResponse(201, { ticket }, 'Reply added.'));
});

// ─── MASTER ADMIN SIDE (super admin) ──────────────────────────────────────────

export const listAllTickets = catchAsync(async (req, res) => {
  const { page, limit, status, priority, search } = req.query;
  const result = await supportTicketService.listAllTickets({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    status,
    priority,
    search,
  });
  res.json(new ApiResponse(200, result, 'Support tickets retrieved.'));
});

export const getTicket = catchAsync(async (req, res) => {
  const ticket = await supportTicketService.getTicket({ ticketId: req.params.id });
  res.json(new ApiResponse(200, { ticket }, 'Support ticket retrieved.'));
});

export const addMasterReply = catchAsync(async (req, res) => {
  const ticket = await supportTicketService.addMasterReply({
    ticketId: req.params.id,
    userId: req.user.id,
    message: req.body.message,
    files: req.files,
  });
  res.status(201).json(new ApiResponse(201, { ticket }, 'Reply added.'));
});

export const updateTicketStatus = catchAsync(async (req, res) => {
  const ticket = await supportTicketService.updateStatus({
    ticketId: req.params.id,
    status: req.body.status,
  });
  res.json(new ApiResponse(200, { ticket }, 'Support ticket updated.'));
});

export const deleteTicket = catchAsync(async (req, res) => {
  const result = await supportTicketService.deleteTicket({ ticketId: req.params.id });
  res.json(new ApiResponse(200, result, result.message));
});
