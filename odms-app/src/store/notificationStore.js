import { create } from 'zustand';

export const useNotificationStore = create((set, get) => ({
  notifications: [],
  unreadCount: 0,

  // Only updates the list. The header badge's unreadCount is sourced from
  // GET /notifications/unread-count (see setUnreadCount) because the list is
  // paginated — deriving the badge from the first page would under-count when
  // the user has more unread notifications than fit on page 1.
  setNotifications: (notifications) => set({ notifications }),

  setUnreadCount: (unreadCount) =>
    set({ unreadCount: Math.max(0, Number(unreadCount) || 0) }),

  addNotification: (notification) =>
    set((state) => ({
      notifications: [notification, ...state.notifications],
      unreadCount: state.unreadCount + 1,
    })),

  markAsRead: (id) =>
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, isRead: true } : n
      ),
      unreadCount: Math.max(0, state.unreadCount - 1),
    })),

  markAllAsRead: () =>
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
      unreadCount: 0,
    })),

  clearNotifications: () => set({ notifications: [], unreadCount: 0 }),
}));
