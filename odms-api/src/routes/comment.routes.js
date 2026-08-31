import { Router } from 'express';
import { createComment, getComments, updateComment, deleteComment } from '../controllers/comment.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createCommentSchema, updateCommentSchema } from '../validations/comment.validation.js';

const router = Router();
router.use(authenticate);

router.get('/document/:documentId', hasPermission('comments:read'), getComments);
router.post('/document/:documentId', hasPermission('comments:create'), validate(createCommentSchema), createComment);
router.put('/:id', hasPermission('comments:update'), validate(updateCommentSchema), updateComment);
router.delete('/:id', hasPermission('comments:delete'), deleteComment);

export default router;
