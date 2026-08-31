"use client";

import Link from "next/link";
import ScrollToTop from "./ScrollToTop";

const sideLinks = [
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Terms of Service", href: "/terms-of-service" },
  { label: "Refund Policy", href: "/refund-policy" },
  { label: "Cookie Policy", href: "/cookie-policy" },
];

export default function LegalLayout({
  title,
  lastUpdated,
  children,
  currentPath,
}) {
  return (
    <div className="min-h-screen bg-[#0B0F19]">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-surface-elevated/80 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex items-center justify-between">
          <Link href="/" className="flex items-center group">
            <img
              src="/logo.png"
              alt="Dizola"
              className="h-18 w-auto group-hover:scale-105 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[14px] font-medium text-body hover:text-primary-light transition-colors"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M10 19l-7-7m0 0l7-7m-7 7h18"
              />
            </svg>
            Back to Home
          </Link>
        </div>
      </header>

      {/* Hero banner */}
      <div className="relative bg-gradient-to-br from-primary-dark via-primary to-secondary overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-20 relative z-10">
          <h1 className="text-2xl sm:text-3xl lg:text-5xl font-extrabold text-white tracking-tight">
            {title}
          </h1>
          <p className="mt-3 text-indigo-200/80 text-[14px] sm:text-[15px]">
            Last updated: {lastUpdated}
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 lg:py-16">
        <div className="grid lg:grid-cols-[260px_1fr] gap-8 lg:gap-16">
          {/* Sidebar */}
          <aside className="hidden lg:block">
            <nav className="sticky top-24 space-y-1">
              <p className="text-[11px] font-bold text-muted uppercase tracking-[0.15em] mb-4">
                Legal Pages
              </p>
              {sideLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`block px-4 py-2.5 rounded-lg text-[14px] font-medium transition-all duration-200 ${
                    currentPath === link.href
                      ? "bg-primary/[0.08] text-primary-light border-l-2 border-primary"
                      : "text-body hover:text-heading hover:bg-white/[0.04]"
                  }`}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </aside>

          {/* Main content */}
          <main className="min-w-0">
            <div className="dark-card rounded-2xl p-6 sm:p-8 lg:p-12">
              <article className="legal-content">{children}</article>
            </div>

            {/* Mobile nav */}
            <div className="lg:hidden mt-8 p-5 dark-card rounded-2xl">
              <p className="text-[12px] font-bold text-muted uppercase tracking-[0.12em] mb-3">
                Other Legal Pages
              </p>
              <div className="flex flex-wrap gap-2">
                {sideLinks
                  .filter((l) => l.href !== currentPath)
                  .map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="px-4 py-2 rounded-lg bg-white/[0.04] text-[13px] font-medium text-body hover:text-primary-light hover:bg-primary/[0.08] transition-all"
                    >
                      {link.label}
                    </Link>
                  ))}
              </div>
            </div>
          </main>
        </div>
      </div>

      {/* Footer */}
      <footer className="border-t border-white/[0.04] bg-surface-elevated/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-[13px] text-muted">
            &copy; {new Date().getFullYear()} Dizola. All rights reserved.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[13px] text-primary-light font-medium hover:underline"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M10 19l-7-7m0 0l7-7m-7 7h18"
              />
            </svg>
            Back to Home
          </Link>
        </div>
      </footer>

      <ScrollToTop />
    </div>
  );
}
