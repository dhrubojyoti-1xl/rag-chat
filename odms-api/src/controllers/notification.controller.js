import notificationService from '../services/notification.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const getUserNotifications = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, unreadOnly, search } = req.query;
  const result = await notificationService.getUserNotifications({
    orgId: req.user.orgId, userId: req.user.id,
    page: parseInt(page, 10), limit: parseInt(limit, 10),
    unreadOnly: unreadOnly === 'true',
    search,
  });
  res.json(new ApiResponse(200, result, 'Notifications retrieved'));
});

export const markAsRead = catchAsync(async (req, res) => {
  const notification = await notificationService.markAsRead(req.params.id, req.user.orgId, req.user.id);
  res.json(new ApiResponse(200, { notification }, 'Marked as read'));
});

export const markAllAsRead = catchAsync(async (req, res) => {
  const result = await notificationService.markAllAsRead(req.user.orgId, req.user.id);
  res.json(new ApiResponse(200, result, 'All notifications marked as read'));
});

export const getUnreadCount = catchAsync(async (req, res) => {
  const count = await notificationService.getUnreadCount(req.user.orgId, req.user.id);
  res.json(new ApiResponse(200, { unreadCount: count }, 'Unread count retrieved'));
});

export const deleteNotification = catchAsync(async (req, res) => {
  await notificationService.deleteNotification(req.params.id, req.user.orgId, req.user.id);
  res.json(new ApiResponse(200, null, 'Notification deleted'));
});
