import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import notificationService from './notification.service.js';

class CommentService {
  async createComment({ orgId, userId, documentId, content, parentId }) {
    const document = await prisma.document.findFirst({
      where: { id: documentId, orgId },
      select: { id: true, orgId: true, title: true, uploadedBy: true },
    });
    if (!document) throw new ApiError(404, 'Document not found');

    let parentAuthorId = null;
    if (parentId) {
      const parent = await prisma.comment.findFirst({
        where: { id: parentId, documentId },
        select: { id: true, userId: true },
      });
      if (!parent) throw new ApiError(404, 'Parent comment not found');
      parentAuthorId = parent.userId;
    }

    const comment = await prisma.comment.create({
      data: {
        orgId,
        userId,
        documentId,
        content,
        parentId: parentId || null,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
        replies: {
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
          },
        },
      },
    });

    // Notify everyone involved with the document about the new comment, not just
    // the uploader. Recipients:
    //   • the document uploader
    //   • the parent comment's author (when this is a reply)
    //   • everyone who previously commented on the document (thread participants)
    //   • the signature-request signer(s) and requester(s) for the document
    // The commenter is always excluded so they aren't notified about themselves.
    try {
      const recipientIds = new Set();
      if (document.uploadedBy) recipientIds.add(document.uploadedBy);
      if (parentAuthorId) recipientIds.add(parentAuthorId);

      const priorComments = await prisma.comment.findMany({
        where: { documentId },
        select: { userId: true },
      });
      priorComments.forEach((c) => c.userId && recipientIds.add(c.userId));

      const sigReqs = await prisma.signatureRequest.findMany({
        where: { documentId },
        select: { signerUserId: true, requestedBy: true },
      });
      sigReqs.forEach((s) => {
        if (s.signerUserId) recipientIds.add(s.signerUserId);
        if (s.requestedBy) recipientIds.add(s.requestedBy);
      });

      // Never notify the commenter about their own comment.
      recipientIds.delete(userId);

      const commenterName = `${comment.user.firstName} ${comment.user.lastName}`;
      const isReply = !!parentId;
      await Promise.all(
        Array.from(recipientIds).map((rid) =>
          notificationService.createNotification({
            orgId,
            userId: rid,
            type: 'comment',
            title: isReply ? 'New Reply' : 'New Comment',
            message: `${commenterName} ${isReply ? 'replied on' : 'commented on'} "${document.title}"`,
            link: `/documents/${documentId}`,
          }),
        ),
      );
    } catch {
      // Don't fail the main operation if notification fails
    }

    return comment;
  }

  async getComments(documentId, orgId) {
    const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    const comments = await prisma.comment.findMany({
      where: { documentId, orgId, parentId: null },
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
        replies: {
          orderBy: { createdAt: 'asc' },
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
          },
        },
      },
    });

    return comments;
  }

  async updateComment(id, orgId, userId, content) {
    const comment = await prisma.comment.findFirst({ where: { id, orgId } });
    if (!comment) throw new ApiError(404, 'Comment not found');
    if (comment.userId !== userId) throw new ApiError(403, 'You can only edit your own comments');

    const updated = await prisma.comment.update({
      where: { id },
      data: { content },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
      },
    });

    return updated;
  }

  async deleteComment(id, orgId, userId) {
    const comment = await prisma.comment.findFirst({
      where: { id, orgId },
      include: { _count: { select: { replies: true } } },
    });
    if (!comment) throw new ApiError(404, 'Comment not found');
    if (comment.userId !== userId) throw new ApiError(403, 'You can only delete your own comments');

    // Delete replies first if any
    if (comment._count.replies > 0) {
      await prisma.comment.deleteMany({ where: { parentId: id } });
    }

    await prisma.comment.delete({ where: { id } });
    return { message: 'Comment deleted successfully' };
  }
}

export default new CommentService();
