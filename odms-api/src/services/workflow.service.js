import prisma from '../config/database.js';
import { paginate, formatPaginationResponse } from '../utils/helpers.js';
import ApiError from '../utils/ApiError.js';

class WorkflowService {
  /**
   * Create an approval workflow for a document
   * workflowType: "sequential" (one approver after another) or "parallel" (all at once)
   */
  async createWorkflow(orgId, userId, data) {
    const { documentId, workflowType = 'sequential', approverIds } = data;

    if (!approverIds || approverIds.length === 0) {
      throw new ApiError(400, 'At least one approver is required');
    }

    // Verify document exists and belongs to the org
    const document = await prisma.document.findFirst({
      where: { id: documentId, orgId },
    });
    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Check for an existing active workflow on this document
    const existingWorkflow = await prisma.approvalWorkflow.findFirst({
      where: {
        documentId,
        orgId,
        status: { in: ['pending', 'in_progress'] },
      },
    });
    if (existingWorkflow) {
      throw new ApiError(400, 'An active workflow already exists for this document');
    }

    // Validate all approvers exist in the same org
    const approvers = await prisma.user.findMany({
      where: { id: { in: approverIds }, orgId, status: 'active' },
      select: { id: true },
    });
    if (approvers.length !== approverIds.length) {
      throw new ApiError(400, 'One or more approvers not found or inactive');
    }

    // Create workflow + steps in a transaction
    const workflow = await prisma.approvalWorkflow.create({
      data: {
        orgId,
        documentId,
        workflowType,
        status: 'pending',
        createdBy: userId,
        steps: {
          create: approverIds.map((approverId, index) => ({
            approverId,
            stepOrder: index + 1,
            status: 'pending',
          })),
        },
      },
      include: {
        steps: {
          include: {
            approver: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
          orderBy: { stepOrder: 'asc' },
        },
        document: {
          select: { id: true, title: true, status: true },
        },
        creator: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    // Keep document status as active (approval workflow tracks its own status)
    // No document status change needed

    return workflow;
  }

  /**
   * Get all workflows for the org with pagination
   */
  async getWorkflows(orgId, query = {}) {
    const { page = 1, limit = 20, status, documentId } = query;
    const { skip, take } = paginate(page, limit);

    const where = { orgId };
    if (status) where.status = status;
    if (documentId) where.documentId = documentId;

    const [workflows, total] = await Promise.all([
      prisma.approvalWorkflow.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          document: {
            select: { id: true, title: true, status: true },
          },
          creator: {
            select: { id: true, firstName: true, lastName: true },
          },
          steps: {
            include: {
              approver: {
                select: { id: true, firstName: true, lastName: true },
              },
            },
            orderBy: { stepOrder: 'asc' },
          },
        },
      }),
      prisma.approvalWorkflow.count({ where }),
    ]);

    return formatPaginationResponse(workflows, total, page, limit);
  }

  /**
   * Get a single workflow by ID
   */
  async getWorkflowById(orgId, workflowId) {
    const workflow = await prisma.approvalWorkflow.findFirst({
      where: { id: workflowId, orgId },
      include: {
        document: {
          select: { id: true, title: true, status: true, fileType: true },
        },
        creator: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        steps: {
          include: {
            approver: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
          orderBy: { stepOrder: 'asc' },
        },
      },
    });

    if (!workflow) {
      throw new ApiError(404, 'Workflow not found');
    }
    return workflow;
  }

  /**
   * Approve a step — the current user approves their pending step
   */
  async approveStep(orgId, userId, workflowId, data = {}) {
    const { comments } = data;

    const workflow = await prisma.approvalWorkflow.findFirst({
      where: { id: workflowId, orgId, status: { in: ['pending', 'in_progress'] } },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });

    if (!workflow) {
      throw new ApiError(404, 'Active workflow not found');
    }

    // Find the step assigned to this user that is still pending
    const step = workflow.steps.find(
      (s) => s.approverId === userId && s.status === 'pending'
    );
    if (!step) {
      throw new ApiError(400, 'No pending approval step found for this user');
    }

    // For sequential workflows, ensure it's the current user's turn
    if (workflow.workflowType === 'sequential') {
      const firstPending = workflow.steps.find((s) => s.status === 'pending');
      if (firstPending && firstPending.id !== step.id) {
        throw new ApiError(400, 'It is not your turn to approve yet');
      }
    }

    // Mark step as approved
    await prisma.approvalStep.update({
      where: { id: step.id },
      data: {
        status: 'approved',
        comments: comments || null,
        actedAt: new Date(),
      },
    });

    // Check if all steps are now approved
    const remainingPending = workflow.steps.filter(
      (s) => s.id !== step.id && s.status === 'pending'
    );

    if (remainingPending.length === 0) {
      // All approved — complete the workflow and approve the document
      await prisma.approvalWorkflow.update({
        where: { id: workflowId },
        data: { status: 'completed' },
      });
      await prisma.document.update({
        where: { id: workflow.documentId },
        data: { status: 'active' },
      });
    } else {
      // Still has pending steps — mark workflow as in_progress
      await prisma.approvalWorkflow.update({
        where: { id: workflowId },
        data: { status: 'in_progress' },
      });
    }

    return this.getWorkflowById(orgId, workflowId);
  }

  /**
   * Reject a step — the current user rejects their pending step
   */
  async rejectStep(orgId, userId, workflowId, data = {}) {
    const { comments } = data;

    const workflow = await prisma.approvalWorkflow.findFirst({
      where: { id: workflowId, orgId, status: { in: ['pending', 'in_progress'] } },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });

    if (!workflow) {
      throw new ApiError(404, 'Active workflow not found');
    }

    const step = workflow.steps.find(
      (s) => s.approverId === userId && s.status === 'pending'
    );
    if (!step) {
      throw new ApiError(400, 'No pending approval step found for this user');
    }

    // For sequential workflows, ensure it's the current user's turn
    if (workflow.workflowType === 'sequential') {
      const firstPending = workflow.steps.find((s) => s.status === 'pending');
      if (firstPending && firstPending.id !== step.id) {
        throw new ApiError(400, 'It is not your turn to review yet');
      }
    }

    // Mark step as rejected
    await prisma.approvalStep.update({
      where: { id: step.id },
      data: {
        status: 'rejected',
        comments: comments || null,
        actedAt: new Date(),
      },
    });

    // Reject the entire workflow
    await prisma.approvalWorkflow.update({
      where: { id: workflowId },
      data: { status: 'rejected' },
    });

    // Revert document status back to active
    await prisma.document.update({
      where: { id: workflow.documentId },
      data: { status: 'active' },
    });

    return this.getWorkflowById(orgId, workflowId);
  }

  /**
   * Cancel a workflow (only creator or admin can cancel)
   */
  async cancelWorkflow(orgId, userId, workflowId) {
    const workflow = await prisma.approvalWorkflow.findFirst({
      where: { id: workflowId, orgId, status: { in: ['pending', 'in_progress'] } },
    });

    if (!workflow) {
      throw new ApiError(404, 'Active workflow not found');
    }

    if (workflow.createdBy !== userId) {
      throw new ApiError(403, 'Only the workflow creator can cancel it');
    }

    await prisma.approvalWorkflow.update({
      where: { id: workflowId },
      data: { status: 'cancelled' },
    });

    // Revert document status to active
    await prisma.document.update({
      where: { id: workflow.documentId },
      data: { status: 'active' },
    });

    return this.getWorkflowById(orgId, workflowId);
  }

  /**
   * Get pending approvals for a specific user
   */
  async getMyPendingApprovals(orgId, userId, query = {}) {
    const { page = 1, limit = 20 } = query;
    const { skip, take } = paginate(page, limit);

    const where = {
      approverId: userId,
      status: 'pending',
      workflow: {
        orgId,
        status: { in: ['pending', 'in_progress'] },
      },
    };

    const [steps, total] = await Promise.all([
      prisma.approvalStep.findMany({
        where,
        skip,
        take,
        orderBy: { workflow: { createdAt: 'desc' } },
        include: {
          workflow: {
            include: {
              document: {
                select: { id: true, title: true, status: true, fileType: true },
              },
              creator: {
                select: { id: true, firstName: true, lastName: true },
              },
              steps: {
                include: {
                  approver: {
                    select: { id: true, firstName: true, lastName: true },
                  },
                },
                orderBy: { stepOrder: 'asc' },
              },
            },
          },
        },
      }),
      prisma.approvalStep.count({ where }),
    ]);

    return formatPaginationResponse(steps, total, page, limit);
  }
}

export default new WorkflowService();
