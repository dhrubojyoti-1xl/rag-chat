import { useAuth } from '../hooks/useAuth.js';

// Shared products feed (hosted externally). The feed itself decides what each
// viewer sees (public vs in-house) from the email DOMAIN we pass, so the page is
// safe to expose to every role. The embed key is intended to be embedded.
const FEED_BASE = 'https://themasterdashboard.com/embed/products';
const EMBED_KEY = 'ph_live_8a2ad56d365ef480610761682b243ce2e5fd';

/**
 * "Our Other Products" — renders the external products feed inside the app shell.
 * The logged-in user's email is read from the live session on every render (never
 * hardcoded) and passed to the feed so privileged companies also see in-house
 * products; the active organisation id is sent as a secondary signal when known.
 */
const OurOtherProducts = () => {
  const { user, activeOrgId } = useAuth();

  const params = new URLSearchParams({ key: EMBED_KEY, variant: 'page' });
  if (user?.email) params.set('email', user.email);
  if (activeOrgId) params.set('company', activeOrgId);

  const src = `${FEED_BASE}?${params.toString()}`;

  return (
    <iframe
      src={src}
      title="Our products"
      loading="lazy"
      // Fill the shell's content area exactly: viewport minus the 64px header and
      // the Content's 24px top+bottom margins (48px). Using 100vh here would
      // overflow the shell and create a double scrollbar.
      style={{ width: '100%', height: 'calc(100vh - 112px)', border: 0, display: 'block' }}
    />
  );
};

export default OurOtherProducts;
