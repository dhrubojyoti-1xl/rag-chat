import LegalLayout from "../components/LegalLayout";

export const metadata = {
  title: "Cookie Policy - Dizola",
  description: "Learn about how Dizola uses cookies and similar tracking technologies.",
};

export default function CookiePolicy() {
  return (
    <LegalLayout title="Cookie Policy" lastUpdated="March 23, 2026" currentPath="/cookie-policy">
      <p>
        This Cookie Policy explains how Dizola (Office Document Management System) uses cookies and similar technologies to recognise you when you visit our platform. It explains what these technologies are, why we use them, and your rights to control their use.
      </p>

      <h2>1. What Are Cookies?</h2>
      <p>Cookies are small text files that are stored on your device (computer, tablet, or mobile) when you visit a website. They are widely used to make websites work more efficiently and to provide information to website owners.</p>
      <p>Cookies can be &quot;persistent&quot; (remaining on your device until deleted or expired) or &quot;session&quot; (deleted when you close your browser). They can be set by the website you are visiting (&quot;first-party cookies&quot;) or by third parties (&quot;third-party cookies&quot;).</p>

      <h2>2. Types of Cookies We Use</h2>

      <h3>2.1 Essential Cookies</h3>
      <p>These cookies are strictly necessary for the operation of Dizola. They enable core functionality such as:</p>
      <ul>
        <li>User authentication and session management</li>
        <li>Security features and fraud prevention</li>
        <li>Load balancing and server routing</li>
        <li>Remembering your preferences (language, time zone)</li>
      </ul>
      <p><strong>These cookies cannot be disabled</strong> as the platform would not function properly without them.</p>

      <h3>2.2 Performance Cookies</h3>
      <p>These cookies help us understand how visitors interact with Dizola by collecting anonymous information about:</p>
      <ul>
        <li>Pages visited and time spent on each page</li>
        <li>Error messages and loading performance</li>
        <li>Navigation patterns and feature usage</li>
        <li>Platform performance metrics</li>
      </ul>
      <p>This data helps us improve the user experience and platform reliability.</p>

      <h3>2.3 Functional Cookies</h3>
      <p>These cookies allow Dizola to remember choices you make to provide enhanced functionality:</p>
      <ul>
        <li>Display preferences (sidebar state, view mode)</li>
        <li>Recently accessed documents and folders</li>
        <li>Custom dashboard configurations</li>
        <li>Notification preferences</li>
      </ul>

      <h3>2.4 Analytics Cookies</h3>
      <p>We use analytics cookies to gather insights about platform usage. These may include:</p>
      <ul>
        <li><strong>Google Analytics:</strong> Tracks user behaviour, demographics, and traffic sources</li>
        <li><strong>Mixpanel:</strong> Monitors feature adoption and user engagement metrics</li>
        <li><strong>Hotjar:</strong> Provides heatmaps and session recordings (anonymised)</li>
      </ul>

      <h2>3. Similar Technologies</h2>
      <p>In addition to cookies, we may use similar technologies including:</p>
      <ul>
        <li><strong>Local Storage:</strong> Stores data locally in your browser for offline access and performance optimisation</li>
        <li><strong>Pixel Tags:</strong> Small transparent images used to track email opens and user interactions</li>
        <li><strong>Web Beacons:</strong> Used to measure the effectiveness of our communications</li>
      </ul>

      <h2>4. Third-Party Cookies</h2>
      <p>Some cookies on Dizola are set by third-party services we use. These include:</p>
      <ul>
        <li><strong>Payment Processors:</strong> Stripe sets cookies for secure payment processing and fraud detection</li>
        <li><strong>Customer Support:</strong> Our help desk tool may set cookies to maintain support chat sessions</li>
        <li><strong>Analytics Providers:</strong> As listed in Section 2.4 above</li>
      </ul>
      <p>We do not control these third-party cookies. Please refer to the respective third party&apos;s privacy policies for more information.</p>

      <h2>5. Your Cookie Choices</h2>
      <p>You have several options to control cookies:</p>

      <h3>5.1 Browser Settings</h3>
      <p>Most browsers allow you to control cookies through their settings. You can typically:</p>
      <ul>
        <li>Block all cookies</li>
        <li>Accept only first-party cookies</li>
        <li>Delete cookies when you close your browser</li>
        <li>Receive a notification before a cookie is set</li>
      </ul>
      <p>Note that blocking cookies may impact the functionality of Dizola.</p>

      <h3>5.2 Opt-Out Links</h3>
      <ul>
        <li><strong>Google Analytics:</strong> Install the Google Analytics Opt-out Browser Add-on</li>
        <li><strong>General Advertising:</strong> Visit the Network Advertising Initiative opt-out page or the Digital Advertising Alliance opt-out page</li>
      </ul>

      <h3>5.3 Do Not Track</h3>
      <p>Dizola currently does not respond to &quot;Do Not Track&quot; browser signals. We will update this policy if our practices change in the future.</p>

      <h2>6. Cookie Retention</h2>
      <p>Different cookies have different lifespans:</p>
      <ul>
        <li><strong>Session Cookies:</strong> Deleted when you close your browser</li>
        <li><strong>Authentication Cookies:</strong> Up to 30 days (or until you log out)</li>
        <li><strong>Preference Cookies:</strong> Up to 12 months</li>
        <li><strong>Analytics Cookies:</strong> Up to 24 months</li>
      </ul>

      <h2>7. Updates to This Policy</h2>
      <p>We may update this Cookie Policy to reflect changes in our practices or for legal, operational, or regulatory reasons. Changes will be posted on this page with an updated date. This policy was last updated on March 23, 2026.</p>

      <h2>8. Contact Us</h2>
      <p>If you have questions about our use of cookies or this policy, please reach out through the <a href="/#contact">contact form</a> on our website.</p>
    </LegalLayout>
  );
}
