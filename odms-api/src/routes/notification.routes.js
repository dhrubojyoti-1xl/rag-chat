import { Router } from 'express';
import { getUserNotifications, getUnreadCount, markAsRead, markAllAsRead, deleteNotification } from '../controllers/notification.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

router.get('/', getUserNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/read-all', markAllAsRead);       // Must be before /:id/read
router.put('/:id/read', markAsRead);
router.delete('/:id', deleteNotification);

export default router;
