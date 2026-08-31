import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { track } from '../controllers/track.controller.js';

const router = Router();

// Any authenticated user may emit tracking events for their own session.
router.post('/', authenticate, track);

export default router;
