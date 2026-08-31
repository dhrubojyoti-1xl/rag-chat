import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { uploadTicketAttachments } from '../middleware/upload.middleware.js';
import {
  createTicket,
  listOrgTickets,
  getOrgTicket,
  addOrgReply,
} from '../controllers/supportTicket.controller.js';

const router = Router();

// Submissions (support tickets + feature requests) may be raised by ANY
// authenticated user. The controller scopes reads per role: org/super admins
// see the whole organisation; every other role sees only their own submissions
// (ownership enforced in the query — see supportTicket.service).
router.use(authenticate);

router.get('/', listOrgTickets);
router.post('/', uploadTicketAttachments, createTicket);
router.get('/:id', getOrgTicket);
router.post('/:id/replies', uploadTicketAttachments, addOrgReply);

export default router;
