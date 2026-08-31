import commentService from '../services/comment.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createComment = catchAsync(async (req, res) => {
  const comment = await commentService.createComment({
    orgId: req.user.orgId, userId: req.user.id,
    documentId: req.params.documentId,
    content: req.body.content, parentId: req.body.parentId || null,
  });
  res.status(201).json(new ApiResponse(201, { comment }, 'Comment created'));
});

export const getComments = catchAsync(async (req, res) => {
  const comments = await commentService.getComments(req.params.documentId, req.user.orgId);
  res.json(new ApiResponse(200, { comments }, 'Comments retrieved'));
});

export const updateComment = catchAsync(async (req, res) => {
  const comment = await commentService.updateComment(req.params.id, req.user.orgId, req.user.id, req.body.content);
  res.json(new ApiResponse(200, { comment }, 'Comment updated'));
});

export const deleteComment = catchAsync(async (req, res) => {
  await commentService.deleteComment(req.params.id, req.user.orgId, req.user.id);
  res.json(new ApiResponse(200, null, 'Comment deleted'));
});
