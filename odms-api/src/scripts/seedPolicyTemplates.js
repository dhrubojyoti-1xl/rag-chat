/**
 * Seed Default Policy Templates
 * Run:            node src/scripts/seedPolicyTemplates.js
 * Force re-seed:  node src/scripts/seedPolicyTemplates.js --force
 *
 * Creates 5 standard policy document templates with {placeholder} variables
 * (including {%logo}) and uploads them to S3 + inserts records in MongoDB.
 * --force: deletes existing seeded templates and recreates them.
 */

import 'dotenv/config';
import {
  Document, Packer, Paragraph, TextRun,
  HeadingLevel, AlignmentType, BorderStyle,
  UnderlineType, ShadingType,
} from 'docx';
import { uploadToS3 } from '../config/s3.js';
import prisma from '../config/database.js';
import { randomBytes } from 'crypto';

const SUPER_ADMIN_SEED_ID = '000000000000000000000001'; // placeholder userId

const genKey = (slug) =>
  `policy-templates/${Date.now()}-${randomBytes(4).toString('hex')}-${slug}.docx`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Logo placeholder — docxtemplater-image-module replaces {%logo} with the real image
const logoPlaceholder = () =>
  new Paragraph({ children: [new TextRun('{%logo}')], alignment: AlignmentType.CENTER });

const heading1 = (text) =>
  new Paragraph({ text, heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER });

const heading2 = (text) =>
  new Paragraph({ text, heading: HeadingLevel.HEADING_2 });

const body = (...runs) =>
  new Paragraph({ children: runs.map((r) => (typeof r === 'string' ? new TextRun(r) : r)) });

const ph = (variable) => new TextRun({ text: variable, bold: true });

const blank = () => new Paragraph({ text: '' });

const bullet = (text) =>
  new Paragraph({
    text,
    bullet: { level: 0 },
  });

const divider = () =>
  new Paragraph({
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 4 } },
    text: '',
  });

// ─── Template Builders ────────────────────────────────────────────────────────

function buildLeavePolicy() {
  return [
    logoPlaceholder(),
    blank(),
    heading1('LEAVE POLICY'),
    divider(),
    blank(),
    body('Organisation: ', ph('{company_name}')),
    body('Contact: ', ph('{mobile_number}'), '  |  ', ph('{email_id}')),
    body('Address: ', ph('{address}')),
    body('Effective Date: ', ph('{date}')),
    blank(),
    heading2('1. Purpose'),
    body(
      'This Leave Policy outlines the types of leave available to employees of ',
      ph('{company_name}'),
      ' and the procedures for applying for leave.'
    ),
    blank(),
    heading2('2. Scope'),
    body('This policy applies to all full-time and part-time employees of ', ph('{company_name}'), '.'),
    blank(),
    heading2('3. Types of Leave'),
    heading2('3.1 Annual Leave (Earned Leave)'),
    bullet('Employees are entitled to 18 days of Annual Leave per calendar year.'),
    bullet('Leave must be applied at least 3 days in advance except in emergencies.'),
    bullet('Unused Annual Leave can be carried forward up to a maximum of 30 days.'),
    blank(),
    heading2('3.2 Sick Leave'),
    bullet('Employees are entitled to 12 days of Sick Leave per calendar year.'),
    bullet('A medical certificate is required for absence exceeding 2 consecutive days.'),
    bullet('Sick leave cannot be carried forward to the next year.'),
    blank(),
    heading2('3.3 Casual Leave'),
    bullet('Employees are entitled to 8 days of Casual Leave per calendar year.'),
    bullet('Casual leave is for urgent personal work and cannot be combined with other leaves without approval.'),
    blank(),
    heading2('3.4 Maternity / Paternity Leave'),
    bullet('Female employees are entitled to 26 weeks of paid maternity leave.'),
    bullet('Male employees are entitled to 5 days of paid paternity leave.'),
    blank(),
    heading2('4. Leave Application Process'),
    bullet('All leave requests must be submitted through the HR portal or via email to your reporting manager.'),
    bullet('Approval is subject to business requirements and managerial discretion.'),
    bullet('Emergency leaves must be informed via phone immediately, followed by a formal application.'),
    blank(),
    heading2('5. Contact'),
    body('For any queries regarding this policy, please contact HR at ', ph('{email_id}'), ' or call ', ph('{mobile_number}'), '.'),
    blank(),
    divider(),
    body(new TextRun({ text: `© {year} {company_name}. All Rights Reserved.`, italics: true })),
  ];
}

function buildCodeOfConduct() {
  return [
    logoPlaceholder(),
    blank(),
    heading1('CODE OF CONDUCT'),
    divider(),
    blank(),
    body('Organisation: ', ph('{company_name}')),
    body('Contact: ', ph('{mobile_number}'), '  |  ', ph('{email_id}')),
    body('Effective Date: ', ph('{date}')),
    blank(),
    heading2('1. Introduction'),
    body(
      ph('{company_name}'),
      ' is committed to maintaining the highest standards of integrity, professionalism, and ethical behaviour. This Code of Conduct applies to all employees, contractors, and associates.'
    ),
    blank(),
    heading2('2. Professional Behaviour'),
    bullet('Treat all colleagues, clients, and stakeholders with respect and dignity.'),
    bullet('Maintain a harassment-free workplace at all times.'),
    bullet('Arrive on time and fulfil your professional responsibilities diligently.'),
    bullet('Dress appropriately as per the company dress code.'),
    blank(),
    heading2('3. Confidentiality'),
    bullet('Do not share confidential business information, client data, or trade secrets with unauthorised persons.'),
    bullet('Confidentiality obligations continue even after leaving ', ph('{company_name}'), '.'),
    blank(),
    heading2('4. Conflict of Interest'),
    bullet('Disclose any personal interests that may conflict with your professional duties.'),
    bullet('Do not accept gifts or benefits that could influence business decisions.'),
    blank(),
    heading2('5. Use of Company Resources'),
    bullet('Use company assets, systems, and data only for legitimate business purposes.'),
    bullet('Do not access or modify data without proper authorisation.'),
    blank(),
    heading2('6. Social Media'),
    bullet('Do not post confidential company information or defamatory content on social media.'),
    bullet('Clearly state that any personal opinions are your own and not those of ', ph('{company_name}'), '.'),
    blank(),
    heading2('7. Reporting Violations'),
    body('Report any breaches of this Code of Conduct to HR at ', ph('{email_id}'), ' or call ', ph('{mobile_number}'), '. All reports will be treated confidentially.'),
    blank(),
    heading2('8. Consequences'),
    body('Violation of this Code may result in disciplinary action, up to and including termination.'),
    blank(),
    divider(),
    body(new TextRun({ text: '© {year} {company_name}. All Rights Reserved.', italics: true })),
  ];
}

function buildPrivacyPolicy() {
  return [
    logoPlaceholder(),
    blank(),
    heading1('PRIVACY POLICY'),
    divider(),
    blank(),
    body('Organisation: ', ph('{company_name}')),
    body('Email: ', ph('{email_id}'), '  |  Phone: ', ph('{mobile_number}')),
    body('Address: ', ph('{address}')),
    body('Last Updated: ', ph('{date}')),
    blank(),
    heading2('1. Introduction'),
    body(
      ph('{company_name}'),
      ' ("we", "us", or "our") respects your privacy and is committed to protecting your personal data. This Privacy Policy explains how we collect, use, and safeguard your information.'
    ),
    blank(),
    heading2('2. Information We Collect'),
    bullet('Personal identification information (Name, email, phone number, address).'),
    bullet('Employment-related information (job title, department, salary details).'),
    bullet('Usage data from internal systems and platforms.'),
    blank(),
    heading2('3. How We Use Your Information'),
    bullet('To manage employment contracts and HR processes.'),
    bullet('To communicate official notices, policies, and updates.'),
    bullet('To comply with legal and regulatory requirements.'),
    blank(),
    heading2('4. Data Sharing'),
    body('We do not sell or rent personal data. We may share data with government bodies or auditors only when required by law.'),
    blank(),
    heading2('5. Data Security'),
    body(ph('{company_name}'), ' implements appropriate technical and organisational measures to protect personal data from unauthorised access, loss, or disclosure.'),
    blank(),
    heading2('6. Data Retention'),
    body('Personal data is retained for as long as necessary for the purposes described in this policy or as required by applicable law.'),
    blank(),
    heading2('7. Your Rights'),
    bullet('Right to access your personal data.'),
    bullet('Right to request correction of inaccurate data.'),
    bullet('Right to request deletion of data (subject to legal requirements).'),
    blank(),
    heading2('8. Contact Us'),
    body('For privacy-related queries, contact us at ', ph('{email_id}'), ' or ', ph('{mobile_number}'), '.'),
    body('Address: ', ph('{address}')),
    blank(),
    divider(),
    body(new TextRun({ text: '© {year} {company_name}. All Rights Reserved.', italics: true })),
  ];
}

function buildWFHPolicy() {
  return [
    logoPlaceholder(),
    blank(),
    heading1('WORK FROM HOME POLICY'),
    divider(),
    blank(),
    body('Organisation: ', ph('{company_name}')),
    body('Contact: ', ph('{email_id}'), '  |  ', ph('{mobile_number}')),
    body('Effective Date: ', ph('{date}')),
    blank(),
    heading2('1. Purpose'),
    body(
      'This Work From Home (WFH) Policy establishes guidelines for employees of ',
      ph('{company_name}'),
      ' who work remotely, ensuring productivity and accountability.'
    ),
    blank(),
    heading2('2. Eligibility'),
    bullet('Employees must complete their probation period (3 months) before being eligible for WFH.'),
    bullet('WFH is subject to the nature of the job role and manager approval.'),
    blank(),
    heading2('3. Working Hours'),
    bullet('Employees are expected to maintain regular working hours (9:00 AM – 6:00 PM) while working from home.'),
    bullet('Employees must be reachable on phone, email, and messaging platforms during work hours.'),
    bullet('Attendance must be marked through the official HR portal.'),
    blank(),
    heading2('4. Equipment & Security'),
    bullet('Employees are responsible for having a secure, stable internet connection.'),
    bullet('Company data must not be accessed on public Wi-Fi networks without a VPN.'),
    bullet('Company laptops/devices must be locked when not in use.'),
    blank(),
    heading2('5. Productivity & Reporting'),
    bullet('Daily work reports must be submitted to the reporting manager by 6:30 PM.'),
    bullet('KPIs and deliverables remain the same as in-office work.'),
    blank(),
    heading2('6. Approval Process'),
    bullet('WFH requests must be submitted at least 24 hours in advance via the HR portal or email.'),
    bullet('Emergency WFH must be communicated to the manager immediately.'),
    blank(),
    heading2('7. Contact'),
    body('For queries, contact HR at ', ph('{email_id}'), ' or call ', ph('{mobile_number}'), '.'),
    blank(),
    divider(),
    body(new TextRun({ text: '© {year} {company_name}. All Rights Reserved.', italics: true })),
  ];
}

function buildITPolicy() {
  return [
    logoPlaceholder(),
    blank(),
    heading1('IT & INFORMATION SECURITY POLICY'),
    divider(),
    blank(),
    body('Organisation: ', ph('{company_name}')),
    body('Contact: ', ph('{email_id}'), '  |  ', ph('{mobile_number}')),
    body('Effective Date: ', ph('{date}')),
    blank(),
    heading2('1. Purpose'),
    body(
      'This IT Policy governs the acceptable use of information technology resources at ',
      ph('{company_name}'),
      ' and ensures the security and integrity of company data.'
    ),
    blank(),
    heading2('2. Acceptable Use'),
    bullet('IT resources are provided for business purposes only.'),
    bullet('Limited personal use is permitted provided it does not interfere with work.'),
    bullet('Installing unauthorised software is strictly prohibited.'),
    blank(),
    heading2('3. Password Management'),
    bullet('All passwords must be at least 8 characters and include uppercase, lowercase, numbers, and symbols.'),
    bullet('Passwords must not be shared with anyone, including IT staff.'),
    bullet('Passwords must be changed every 90 days.'),
    blank(),
    heading2('4. Email Usage'),
    bullet('Do not open attachments or click links from unknown senders.'),
    bullet('Do not use company email for personal subscriptions or social media.'),
    bullet('All outgoing emails containing sensitive data must be encrypted.'),
    blank(),
    heading2('5. Data Handling'),
    bullet('Sensitive company data must be stored only on approved cloud or local drives.'),
    bullet('Do not transfer company data to personal devices without explicit IT approval.'),
    bullet('All data must be classified as Public, Internal, Confidential, or Restricted.'),
    blank(),
    heading2('6. Incident Reporting'),
    body('Report any IT security incidents, suspected breaches, or virus attacks immediately to IT support at ', ph('{email_id}'), ' or call ', ph('{mobile_number}'), '.'),
    blank(),
    heading2('7. Non-Compliance'),
    body('Breach of this policy may result in disciplinary action, suspension of access, or legal proceedings.'),
    blank(),
    divider(),
    body(new TextRun({ text: '© {year} {company_name}. All Rights Reserved.', italics: true })),
  ];
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const DEFAULT_TEMPLATES = [
  {
    slug: 'leave-policy',
    name: 'Leave Policy',
    description: 'Standard employee leave policy covering Annual, Sick, Casual, and Maternity/Paternity leave.',
    builder: buildLeavePolicy,
  },
  {
    slug: 'code-of-conduct',
    name: 'Code of Conduct',
    description: 'Employee code of conduct covering professional behaviour, confidentiality, and ethics.',
    builder: buildCodeOfConduct,
  },
  {
    slug: 'privacy-policy',
    name: 'Privacy Policy',
    description: 'Data privacy policy outlining how employee and client data is collected, used, and protected.',
    builder: buildPrivacyPolicy,
  },
  {
    slug: 'work-from-home-policy',
    name: 'Work From Home Policy',
    description: 'Remote work guidelines covering eligibility, working hours, equipment, and reporting.',
    builder: buildWFHPolicy,
  },
  {
    slug: 'it-security-policy',
    name: 'IT & Information Security Policy',
    description: 'IT usage and data security policy covering passwords, email, data handling, and incident reporting.',
    builder: buildITPolicy,
  },
];

async function seed() {
  const force = process.argv.includes('--force');
  console.log(`🌱  Seeding default policy templates${force ? ' (--force: will replace existing)' : ''}...\n`);

  for (const tpl of DEFAULT_TEMPLATES) {
    const existing = await prisma.policyTemplate.findFirst({ where: { name: tpl.name } });

    if (existing) {
      if (!force) {
        console.log(`  ⏭  Skipped (already exists): ${tpl.name}`);
        continue;
      }
      // --force: delete old S3 file + DB record, then re-create
      try {
        const { deleteFromS3 } = await import('../config/s3.js');
        if (existing.s3Key) await deleteFromS3(existing.s3Key).catch(() => {});
      } catch { /* s3 import may fail in some envs — continue */ }
      await prisma.policyTemplate.delete({ where: { id: existing.id } });
      console.log(`  🗑   Deleted old: ${tpl.name}`);
    }

    // Build the docx document
    const doc    = new Document({ sections: [{ children: tpl.builder() }] });
    const buffer = await Packer.toBuffer(doc);

    // Upload to S3
    const s3Key = genKey(tpl.slug);
    await uploadToS3(buffer, s3Key, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

    // Insert into DB
    await prisma.policyTemplate.create({
      data: {
        name:        tpl.name,
        description: tpl.description,
        fileName:    `${tpl.slug}.docx`,
        s3Key,
        fileSize:    buffer.length,
        isActive:    true,
        createdById: SUPER_ADMIN_SEED_ID,
      },
    });

    console.log(`  ✅  Created: ${tpl.name}  (${(buffer.length / 1024).toFixed(1)} KB)`);
  }

  console.log('\n✅  Seeding complete.\n');
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌  Seed failed:', err.message);
  process.exit(1);
});
