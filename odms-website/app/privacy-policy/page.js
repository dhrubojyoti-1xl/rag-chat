import LegalLayout from "../components/LegalLayout";

export const metadata = {
  title: "Privacy Policy - Dizola",
  description: "Learn how Dizola collects, uses, and protects your personal information.",
};

export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy" lastUpdated="March 23, 2026" currentPath="/privacy-policy">
      <p>
        At Dizola (Office Document Management System), we take your privacy seriously. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our platform and services.
      </p>
      <p>
        By accessing or using Dizola, you agree to the terms of this Privacy Policy. If you do not agree with the terms, please do not access the platform.
      </p>

      <h2>1. Information We Collect</h2>

      <h3>1.1 Personal Information</h3>
      <p>We may collect personally identifiable information that you voluntarily provide when you:</p>
      <ul>
        <li>Register for an account (name, email ID, contact number, organisation name)</li>
        <li>Subscribe to a plan (billing address, payment method details)</li>
        <li>Contact our support team (communication records)</li>
        <li>Fill out forms or surveys on our platform</li>
      </ul>

      <h3>1.2 Document Data</h3>
      <p>When you upload documents to Dizola, we store and process the files you provide. This may include:</p>
      <ul>
        <li>Document contents and metadata (file name, type, size, upload date)</li>
        <li>Tags, folders, and organisational data you assign</li>
        <li>Expiry dates, reminders, and workflow configurations</li>
        <li>E-signature records and approval histories</li>
      </ul>

      <h3>1.3 Automatically Collected Information</h3>
      <p>When you access Dizola, we automatically collect certain information including:</p>
      <ul>
        <li>IP address and geographic location (approximate)</li>
        <li>Browser type, operating system, and device information</li>
        <li>Pages visited, time spent, and navigation patterns</li>
        <li>Referring URLs and search terms</li>
        <li>Cookies and similar tracking technologies</li>
      </ul>

      <h2>2. How We Use Your Information</h2>
      <p>We use the information we collect for the following purposes:</p>
      <ul>
        <li><strong>Service Delivery:</strong> To provide, maintain, and improve the Dizola platform and its features</li>
        <li><strong>Account Management:</strong> To create and manage your account, process transactions, and send administrative communications</li>
        <li><strong>Communication:</strong> To respond to your inquiries, send notifications about document expiry, approvals, and system updates</li>
        <li><strong>Security:</strong> To detect, prevent, and address fraud, unauthorised access, and other security issues</li>
        <li><strong>Analytics:</strong> To analyse usage patterns and improve our services, user experience, and platform performance</li>
        <li><strong>Legal Compliance:</strong> To comply with applicable laws, regulations, and legal processes</li>
      </ul>

      <h2>3. Data Sharing and Disclosure</h2>
      <p>We do not sell your personal information. We may share your information in the following circumstances:</p>
      <ul>
        <li><strong>Service Providers:</strong> With trusted third-party vendors who assist in operating our platform (cloud hosting, payment processing, email delivery, analytics)</li>
        <li><strong>Within Your Organisation:</strong> With other members of your organisation as determined by your administrator&apos;s role-based access settings</li>
        <li><strong>Legal Requirements:</strong> When required by law, subpoena, or other legal process, or to protect the rights, property, or safety of Dizola, our users, or others</li>
        <li><strong>Business Transfers:</strong> In connection with a merger, acquisition, or sale of assets, your information may be transferred to the acquiring entity</li>
      </ul>

      <h2>4. Data Security</h2>
      <p>We implement robust security measures to protect your information:</p>
      <ul>
        <li>256-bit AES encryption for data at rest and TLS 1.3 for data in transit</li>
        <li>Regular security audits and penetration testing</li>
        <li>Role-based access controls and multi-factor authentication</li>
        <li>Automated daily backups with disaster recovery procedures</li>
        <li>SOC 2 Type II compliance and industry-standard security practices</li>
      </ul>
      <p>While we strive to protect your information, no method of transmission or storage is 100% secure. We cannot guarantee absolute security.</p>

      <h2>5. Data Retention</h2>
      <p>We retain your personal information for as long as your account is active or as needed to provide our services. Upon account termination:</p>
      <ul>
        <li>Your documents and data will be retained for 30 days to allow recovery</li>
        <li>After 30 days, documents are permanently deleted from our servers</li>
        <li>Certain records may be retained longer for legal, tax, or regulatory compliance</li>
        <li>Anonymised and aggregated data may be retained indefinitely for analytics</li>
      </ul>

      <h2>6. Your Rights and Choices</h2>
      <p>Depending on your location, you may have the following rights:</p>
      <ul>
        <li><strong>Access:</strong> Request a copy of the personal information we hold about you</li>
        <li><strong>Correction:</strong> Request correction of inaccurate or incomplete information</li>
        <li><strong>Deletion:</strong> Request deletion of your personal information (subject to legal exceptions)</li>
        <li><strong>Portability:</strong> Request your data in a structured, machine-readable format</li>
        <li><strong>Objection:</strong> Object to processing of your data for certain purposes</li>
        <li><strong>Withdrawal of Consent:</strong> Withdraw consent where processing is based on consent</li>
      </ul>
      <p>To exercise these rights, please reach out through the <a href="/#contact">contact form</a> on our website.</p>

      <h2>7. International Data Transfers</h2>
      <p>Dizola operates globally. Your information may be transferred to and processed in countries other than your country of residence. We ensure appropriate safeguards are in place, including Standard Contractual Clauses and other legally approved transfer mechanisms.</p>

      <h2>8. Children&apos;s Privacy</h2>
      <p>Dizola is not intended for use by individuals under the age of 16. We do not knowingly collect personal information from children. If we become aware that we have collected information from a child, we will take steps to delete it promptly.</p>

      <h2>9. Changes to This Policy</h2>
      <p>We may update this Privacy Policy from time to time. We will notify you of significant changes by posting the updated policy on our platform and updating the &quot;Last updated&quot; date. Your continued use of Dizola after such changes constitutes acceptance of the revised policy.</p>

      <h2>10. Contact Us</h2>
      <p>If you have questions or concerns about this Privacy Policy or our data practices, please reach out through the <a href="/#contact">contact form</a> on our website.</p>
    </LegalLayout>
  );
}
