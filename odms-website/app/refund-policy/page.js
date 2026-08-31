import LegalLayout from "../components/LegalLayout";

export const metadata = {
  title: "Refund Policy - Dizola",
  description: "Understand Dizola refund and cancellation policies for subscriptions.",
};

export default function RefundPolicy() {
  return (
    <LegalLayout title="Refund Policy" lastUpdated="March 23, 2026" currentPath="/refund-policy">
      <p>
        At Dizola, we want you to be completely satisfied with our service. This Refund Policy outlines the terms and conditions under which refunds are provided for our subscription plans.
      </p>

      <h2>1. Free Trial</h2>
      <p>Dizola offers a 14-day free trial for all new accounts. During the trial period:</p>
      <ul>
        <li>You have access to all features of your selected plan</li>
        <li>No payment information is required to start the trial</li>
        <li>Your trial will automatically expire after 14 days unless you upgrade</li>
        <li>No charges are incurred during the trial period</li>
      </ul>
      <p>We encourage you to thoroughly evaluate the platform during your trial to ensure it meets your needs.</p>

      <h2>2. Subscription Cancellation</h2>
      <h3>2.1 Monthly Plans</h3>
      <p>For monthly subscription plans:</p>
      <ul>
        <li>You may cancel at any time through your account settings</li>
        <li>Cancellation takes effect at the end of your current billing cycle</li>
        <li>You will continue to have access until your paid period ends</li>
        <li>No prorated refunds are provided for partial months of service</li>
      </ul>

      <h3>2.2 Annual Plans</h3>
      <p>For annual subscription plans:</p>
      <ul>
        <li>You may cancel at any time through your account settings</li>
        <li>If cancelled within the first 30 days, you are eligible for a full refund</li>
        <li>After 30 days, no refunds are provided for the remaining term</li>
        <li>Your access continues until the end of the annual billing period</li>
      </ul>

      <h2>3. Refund Eligibility</h2>
      <p>Refunds may be granted in the following circumstances:</p>
      <ul>
        <li><strong>Annual Plan — 30-Day Guarantee:</strong> Full refund if you cancel an annual subscription within the first 30 days of purchase or renewal</li>
        <li><strong>Service Outage:</strong> Prorated credit if Dizola experiences extended downtime (more than 24 consecutive hours) that materially impacts your use of the Service</li>
        <li><strong>Billing Errors:</strong> Full refund for any unauthorised or erroneous charges</li>
        <li><strong>Duplicate Charges:</strong> Full refund for any accidental duplicate payments</li>
      </ul>

      <h2>4. Non-Refundable Items</h2>
      <p>The following are not eligible for refunds:</p>
      <ul>
        <li>Monthly subscription fees after the billing cycle has begun</li>
        <li>Annual subscriptions after the 30-day refund window</li>
        <li>Add-on features or one-time purchases once activated</li>
        <li>Setup fees or professional services already rendered</li>
        <li>Accounts terminated for violation of our Terms of Service</li>
      </ul>

      <h2>5. How to Request a Refund</h2>
      <p>To request a refund, please follow these steps:</p>
      <ol>
        <li><strong>Contact Support:</strong> Reach out through the <a href="/#contact">contact form</a> on our website with the subject &quot;Refund Request&quot;</li>
        <li><strong>Provide Details:</strong> Include your account email, subscription plan, and reason for the refund request</li>
        <li><strong>Processing Time:</strong> We will review your request within 3-5 business days</li>
        <li><strong>Notification:</strong> You will receive an email confirming the approval or denial of your request</li>
      </ol>

      <h2>6. Refund Processing</h2>
      <p>Once a refund is approved:</p>
      <ul>
        <li>Refunds are processed to the original payment method</li>
        <li>Credit card refunds typically appear within 5-10 business days</li>
        <li>Bank transfer refunds may take up to 15 business days</li>
        <li>You will receive a confirmation email with refund details</li>
      </ul>

      <h2>7. Downgrades</h2>
      <p>If you wish to downgrade your subscription instead of cancelling:</p>
      <ul>
        <li>You can downgrade to a lower-tier plan at any time</li>
        <li>The change takes effect at the start of your next billing cycle</li>
        <li>No refunds are provided for the difference in plan pricing during the current cycle</li>
        <li>Any features exclusive to the higher-tier plan will be disabled upon downgrade</li>
      </ul>

      <h2>8. Currency and Pricing</h2>
      <p>All prices and refunds are processed in US Dollars (USD). Currency conversion fees charged by your bank or payment provider are not refundable by Dizola.</p>

      <h2>9. Changes to This Policy</h2>
      <p>We reserve the right to modify this Refund Policy at any time. Changes will be posted on this page with an updated &quot;Last updated&quot; date. Your continued use of the Service after changes take effect constitutes acceptance.</p>

      <h2>10. Contact Us</h2>
      <p>For questions about refunds or billing, please reach out through the <a href="/#contact">contact form</a> on our website.</p>
    </LegalLayout>
  );
}
