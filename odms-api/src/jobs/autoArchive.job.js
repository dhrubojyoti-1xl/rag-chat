import prisma from '../config/database.js';

export const runAutoArchive = async () => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    // Auto-archive documents that expired more than 30 days ago
    const result = await prisma.document.updateMany({
      where: {
        status: 'expired',
        expiryDate: { lt: thirtyDaysAgo },
        isRenewable: false,
      },
      data: { status: 'archived' },
    });

    console.log(`Auto-archive job completed. Archived ${result.count} documents.`);
  } catch (error) {
    console.error('Auto-archive job error:', error);
  }
};
