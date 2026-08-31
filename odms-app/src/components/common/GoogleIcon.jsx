// Google's multi-colour "G" mark, inlined so the login page has no external
// asset dependency (and renders under the artifact/CSP restrictions).
const GoogleIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z" />
    <path fill="#34A853" d="M24 46c6 0 11-2 14.6-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.5 2.1-5.8 0-10.7-3.9-12.4-9.2H4.3v5.7C7.9 41.1 15.4 46 24 46z" />
    <path fill="#FBBC05" d="M11.6 27.9c-.4-1.3-.7-2.7-.7-4.1s.3-2.8.7-4.1v-5.7H4.3C2.9 16.8 2 20.3 2 23.8s.9 7 2.3 9.8l7.3-5.7z" />
    <path fill="#EA4335" d="M24 9.9c3.3 0 6.2 1.1 8.5 3.3l6.3-6.3C34.9 3.4 30 1 24 1 15.4 1 7.9 5.9 4.3 13l7.3 5.7C13.3 13.8 18.2 9.9 24 9.9z" />
  </svg>
);

export default GoogleIcon;
