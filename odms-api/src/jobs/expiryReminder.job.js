import prisma from "../config/database.js";
import emailService from "../services/email.service.js";
import notificationService from "../services/notification.service.js";

/**
 * Collects all unique recipients who should be notified about a document's expiry:
 *   1. The user who uploaded the document
 *   2. Org admin(s) of that document's organization
 *
 * Super admins are intentionally NOT notified: they belong to the platform-admin
 * org and cannot open another org's document (getDocument is org-scoped), so the
 * notification would only lead to a "Document not found" error when clicked.
 *
 * Returns a de-duplicated array of { id, email, firstName, lastName, role }.
 */
const getExpiryRecipients = async (doc) => {
  const recipientMap = new Map();

  // 1. Uploader (already included in doc via relation).
  // Skip a super-admin uploader: they belong to the platform-admin org and,
  // in "Platform Overview" mode, the org-scoped document fetch can't resolve a
  // doc that lives in another org — the notification would only lead to a
  // "Document not found" error when clicked (bug 0013683). This enforces the
  // module's stated intent that super admins are never notified.
  if (doc.uploader && doc.uploader.role?.name !== "super_admin") {
    recipientMap.set(doc.uploader.id, {
      id: doc.uploader.id,
      email: doc.uploader.email,
      firstName: doc.uploader.firstName,
      lastName: doc.uploader.lastName,
      orgId: doc.uploader.orgId,
      recipientType: "uploader",
    });
  }

  // 2. Org admins — users in the same org with role name 'org_admin'
  // (NOT "admin" — the actual role identifier in the system is "org_admin",
  // see utils/constants.js ROLES.ORG_ADMIN). The wrong name silently matched
  // zero rows so org admins were never notified about expiring documents.
  const orgAdmins = await prisma.user.findMany({
    where: {
      orgId: doc.orgId,
      status: "active",
      role: { name: "org_admin" },
    },
    include: { role: true },
  });

  for (const admin of orgAdmins) {
    if (!recipientMap.has(admin.id)) {
      recipientMap.set(admin.id, {
        id: admin.id,
        email: admin.email,
        firstName: admin.firstName,
        lastName: admin.lastName,
        orgId: admin.orgId,
        recipientType: "admin",
      });
    }
  }

  return Array.from(recipientMap.values());
};

/**
 * Sends email + in-app notification to a recipient about an expiring/expired document.
 */
const notifyRecipient = async (recipient, doc, { isExpired, daysLeft }) => {
  const orgName = doc.organization?.name || "your organization";
  const uploaderName = doc.uploader
    ? `${doc.uploader.firstName} ${doc.uploader.lastName}`
    : "Unknown";
  // Greet the recipient by their full name (first + last) when available.
  const recipientName =
    [recipient.firstName, recipient.lastName].filter(Boolean).join(" ") ||
    recipient.firstName ||
    "there";
  // Department falls back to uploader's department if the document itself has none
  const departmentName =
    doc.department?.name ||
    doc.uploader?.department?.name ||
    "Not Assigned";

  // --- Email ---
  if (isExpired) {
    await emailService.sendDocumentExpiredNotification({
      to: recipient.email,
      recipientName,
      documentTitle: doc.title,
      expiryDate: doc.expiryDate,
      orgName,
      uploaderName,
      departmentName,
      documentUrl: `/documents/${doc.id}`,
    });
  } else {
    await emailService.sendExpiryReminder({
      to: recipient.email,
      recipientName,
      documentTitle: doc.title,
      expiryDate: doc.expiryDate,
      daysLeft,
      orgName,
      uploaderName,
      departmentName,
      documentUrl: `/documents/${doc.id}`,
      department: doc.department,
    });
  }

  // --- In-app notification ---
  // Recipients are the document's own org members — its uploader and that org's
  // admins; super admins are excluded upstream in getExpiryRecipients. We route
  // through notificationService.createNotification (rather than a direct insert)
  // so this path also passes through the single 0005801 chokepoint: a document
  // deep-link notification is never created for a super-admin recipient, which
  // would only dead-end in "Document not found" when clicked. It also delivers
  // the notification in real time via Socket.io. createNotification returns null
  // if the guard blocks it — the caller doesn't depend on the return value.
  await notificationService.createNotification({
    orgId: doc.orgId,
    userId: recipient.id,
    type: "expiry",
    title: isExpired ? "Document Expired" : "Document Expiring Soon",
    message: isExpired
      ? `"${doc.title}" in ${orgName} has expired.`
      : daysLeft === 0
        ? `"${doc.title}" in ${orgName} expires today.`
        : `"${doc.title}" in ${orgName} expires in ${daysLeft} day${daysLeft > 1 ? "s" : ""}.`,
    link: `/documents/${doc.id}`,
  });

  // --- Renewal reminder record (prevents duplicate reminders) ---
  await prisma.renewalReminder.create({
    data: {
      orgId: doc.orgId,
      documentId: doc.id,
      reminderDate: new Date(),
      reminderType: isExpired ? "expired" : "reminder",
      isSent: true,
      sentAt: new Date(),
      recipientId: recipient.id,
    },
  });
};

/**
 * Process expiry/reminder logic for ONE document.
 * Idempotent: uses RenewalReminder dedup records so calling this multiple times
 * in the same day for the same doc won't produce duplicate notifications.
 * Returns { expired: boolean, reminded: boolean } indicating what happened.
 */
export const processDocumentExpiry = async (docId) => {
  const now = new Date();
  const todayStr = now.toISOString().split("T")[0];

  const doc = await prisma.document.findUnique({
    where: { id: docId },
    include: {
      // Include the uploader's department so the expiry email can fall back
      // to it when the document itself has no department assigned.
      uploader: { include: { department: { select: { name: true } }, role: { select: { name: true } } } },
      organization: true,
      department: { select: { name: true } },
    },
  });

  if (!doc || !doc.expiryDate || doc.status === "archived") {
    return { expired: false, reminded: false };
  }

  const expiryDate = new Date(doc.expiryDate);
  // expiryDate is the LAST millisecond of the user's local expiry day (see
  // toEndOfDay in document.service.js). `daysLeft` counts whole days until
  // that instant: 0 = expires today (still valid through today), <0 =
  // already past expiry. Timezone-safe (no server-local getters), matches
  // the frontend getExpiryStatus() exactly.
  const MS_DAY = 1000 * 60 * 60 * 24;
  const daysLeft = Math.ceil((expiryDate.getTime() - now.getTime()) / MS_DAY) - 1;

  // Helper — has THIS recipient already been notified about THIS doc today
  // for this reminder type? Scoping by `recipientId` is critical: previously
  // the check was per-doc, so the first recipient's record blocked everyone
  // else from being notified that same day.
  const alreadyNotifiedToday = async (recipientId, reminderType) => {
    const r = await prisma.renewalReminder.findFirst({
      where: {
        documentId: doc.id,
        reminderType,
        recipientId,
        reminderDate: { gte: new Date(todayStr) },
        isSent: true,
      },
    });
    return !!r;
  };

  // ─── Document has expired — STRICTLY past its expiry day ───
  // daysLeft === 0 means "expires today" → still valid today, so NOT expired
  // yet. Only daysLeft < 0 (the day after expiry onward) flips it to expired.
  // This matches the frontend getExpiryStatus() rule, so the status tag and the
  // expiry section always agree.
  if (daysLeft < 0) {
    if (doc.status !== "expired") {
      await prisma.document.update({
        where: { id: doc.id },
        data: {
          status: "expired",
          renewalStatus: doc.isRenewable ? "overdue" : null,
        },
      });
    }

    const recipients = await getExpiryRecipients(doc);
    let notifiedAny = false;
    for (const recipient of recipients) {
      if (await alreadyNotifiedToday(recipient.id, "expired")) continue;
      await notifyRecipient(recipient, doc, { isExpired: true, daysLeft });
      notifiedAny = true;
    }
    return { expired: notifiedAny, reminded: false };
  }

  // Not expired yet (expires today or in the future). Self-heal a document that
  // was previously flagged "expired" too early so its status reflects reality.
  if (doc.status === "expired") {
    await prisma.document.update({
      where: { id: doc.id },
      data: { status: "active", renewalStatus: null },
    });
  }

  // ─── Document is expiring soon — within the doc's own reminder window ───
  // Each document carries its own `reminderDaysBefore` (default 30, schema
  // field on Document). If the user set "Remind 30 days before expiry" and
  // the doc has 32 days left, no reminder yet — they're 2 days outside the
  // window. To get notified sooner, increase the doc's Reminder Days value.
  const reminderWindow = doc.reminderDaysBefore || 30;
  if (daysLeft <= reminderWindow) {
    const recipients = await getExpiryRecipients(doc);
    let notifiedAny = false;
    for (const recipient of recipients) {
      if (await alreadyNotifiedToday(recipient.id, "reminder")) continue;
      await notifyRecipient(recipient, doc, { isExpired: false, daysLeft });
      notifiedAny = true;
    }
    return { expired: false, reminded: notifiedAny };
  }

  return { expired: false, reminded: false };
};

/**
 * Main cron job: runs daily at 8 AM (and on server startup).
 * Scans all documents with expiry dates and:
 *   - Marks expired documents (status → 'expired')
 *   - Sends reminder notifications for any doc in the warning window
 *   - Notifies: uploader, org admin(s), super admin(s)
 */
export const runExpiryReminders = async () => {
  try {
    // Find all documents with an expiry date that haven't been archived.
    // (Per-doc fields/relations are fetched again inside processDocumentExpiry.)
    // Only IDs are needed here — processDocumentExpiry(doc.id) re-fetches the
    // full document with its relations internally, so loading them here would
    // be wasted work (and mixing select + include is a Prisma error).
    const documents = await prisma.document.findMany({
      where: {
        expiryDate: { not: null },
        status: { notIn: ["archived"] },
      },
      select: { id: true },
    });

    let processedCount = 0;
    let expiredCount = 0;
    let reminderCount = 0;

    // Delegate per-doc work to processDocumentExpiry so the bulk cron and the
    // on-create/on-update triggers share identical logic (including the
    // per-recipient dedup fix).
    for (const doc of documents) {
      try {
        const result = await processDocumentExpiry(doc.id);
        if (result.expired) expiredCount++;
        if (result.reminded) reminderCount++;
        processedCount++;
      } catch (err) {
        console.error(`Expiry processing failed for doc ${doc.id}:`, err.message);
      }
    }

    console.log(
      `Expiry reminder job completed. Processed: ${processedCount} docs, ` +
        `Expired: ${expiredCount}, Reminders sent: ${reminderCount}`,
    );
  } catch (error) {
    console.error("Expiry reminder job error:", error);
  }
};
