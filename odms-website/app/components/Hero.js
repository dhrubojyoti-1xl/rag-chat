"use client";

import LivingBlob from "./LivingBlob";
import MagneticButton from "./MagneticButton";
import Tilt3D from "./Tilt3D";
import config from "../config.js";

export default function Hero() {
  return (
    <section
      id="home"
      className="relative min-h-screen flex items-center pt-[72px] overflow-hidden"
    >
      {/* ── Background ── */}
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0F19] via-[#0E1225] to-[#0B0F19]" />

        {/* Living blobs */}
        <LivingBlob
          className="-top-20 -right-20"
          size={600}
          color="rgba(99, 102, 241, 0.08)"
          speed="slow"
          followCursor
        />
        <LivingBlob
          className="top-1/3 -left-40"
          size={450}
          color="rgba(139, 92, 246, 0.06)"
          speed="medium"
          followCursor
        />
        <LivingBlob
          className="bottom-20 right-1/4"
          size={300}
          color="rgba(6, 182, 212, 0.04)"
          speed="slow"
          followCursor={false}
        />

        {/* Dot grid */}
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, #6366f1 1px, transparent 0)",
            backgroundSize: "40px 40px",
          }}
        />

        {/* Radial glow at center-top */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[500px] bg-gradient-to-b from-primary/[0.08] to-transparent rounded-full blur-[100px]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 lg:py-28">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          {/* ── Left Content ── */}
          <div className="animate-fade-in-up text-center lg:text-left">
            {/* Badge */}
            <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-white/[0.05] border border-white/[0.08] text-primary-light text-[13px] font-semibold mb-8 shadow-soft backdrop-blur-sm hover-lift cursor-default">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary/60"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
              </span>
              Trusted by 500+ Organisations
            </div>

            {/* Heading */}
            <h1 className="text-[2.25rem] sm:text-[3.25rem] lg:text-[3.75rem] xl:text-[4rem] font-extrabold leading-[1.08] tracking-tight text-heading">
              Document{" "}
              <br className="hidden sm:block" />
              Management{" "}
              <span className="gradient-text">Simplified</span>
            </h1>

            {/* Description */}
            <p className="mt-6 sm:mt-7 text-base sm:text-lg text-body leading-relaxed max-w-lg mx-auto lg:mx-0">
              Upload, organise, track, and sign your documents — all from one
              centralised platform. Stay on top of deadlines and collaborate
              effortlessly.
            </p>

            {/* Buttons */}
            <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row gap-4 items-center lg:items-start sm:justify-center lg:justify-start">
              <a
                href={config.registerUrl}
                className="group inline-flex items-center justify-center w-full sm:w-auto px-8 py-4 rounded-full bg-gradient-to-r from-primary-dark via-primary to-secondary text-white font-semibold text-[15px] shadow-xl shadow-primary/25 hover:shadow-2xl hover:shadow-primary/35 transition-shadow duration-300"
              >
                Get Started Free
                <svg className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </a>
              <a
                href="#how-it-works"
                className="group inline-flex items-center justify-center w-full sm:w-auto px-8 py-4 rounded-full bg-white/[0.05] border border-white/[0.1] text-heading font-semibold text-[15px] hover:bg-white/[0.08] hover:border-white/[0.15] transition-all duration-300"
              >
                <svg className="mr-2.5 w-5 h-5 text-primary-light" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 13.5L12 21m0 0l-7.5-7.5M12 21V3" />
                </svg>
                See How It Works
              </a>
            </div>

            {/* Trust indicators */}
            <div className="mt-8 sm:mt-10 flex flex-wrap items-center justify-center lg:justify-start gap-6 sm:gap-8 text-[13px] text-muted font-medium">
              {["No credit card required"].map((t) => (
                <div key={t} className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-emerald-400" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                  </svg>
                  {t}
                </div>
              ))}
            </div>
          </div>

          {/* ── Right — 3D Tilt Dashboard ── */}
          <Tilt3D className="animate-fade-in-up animate-delay-200" intensity={6} glare scale={1.01}>
            <div className="relative bg-surface-elevated rounded-2xl border border-white/[0.06] p-4 sm:p-6 shadow-lifted">
              {/* Browser chrome */}
              <div className="flex items-center gap-2 mb-4 sm:mb-5 pb-3 sm:pb-4 border-b border-white/[0.06]">
                <div className="flex gap-1.5">
                  <div className="w-3 h-3 rounded-full bg-[#ff5f57]" />
                  <div className="w-3 h-3 rounded-full bg-[#febc2e]" />
                  <div className="w-3 h-3 rounded-full bg-[#28c840]" />
                </div>
                <div className="ml-3 flex-1 h-7 bg-surface-cool rounded-lg flex items-center px-3">
                  <span className="text-[11px] text-muted font-medium tracking-wide">dizola.com/dashboard</span>
                </div>
              </div>

              {/* Document rows */}
              <div className="space-y-2 sm:space-y-2.5">
                {[
                  { name: "Employment Contract.pdf", status: "Signed", color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
                  { name: "NDA Agreement.pdf", status: "Pending", color: "bg-amber-500/10 text-amber-400 border-amber-500/20" },
                  { name: "Insurance Policy.pdf", status: "Expiring", color: "bg-rose-500/10 text-rose-400 border-rose-500/20" },
                  { name: "Vendor Invoice.pdf", status: "Approved", color: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
                ].map((doc, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-3 sm:p-3.5 bg-surface-alt/50 rounded-xl border border-white/[0.04] hover:bg-surface-card-hover hover:border-white/[0.08] transition-all duration-300 group cursor-default"
                    style={{ animationDelay: `${300 + i * 100}ms` }}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <div className="flex-shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-surface-card border border-white/[0.06] flex items-center justify-center group-hover:border-primary/20 transition-colors duration-300">
                        <svg className="w-4 h-4 text-primary/70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                        </svg>
                      </div>
                      <span className="text-[12px] sm:text-[13px] font-medium text-heading truncate">{doc.name}</span>
                    </div>
                    <span className={`flex-shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 sm:px-2.5 py-1 rounded-md border ${doc.color}`}>
                      {doc.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Floating badges */}
            <div className="absolute -top-4 right-0 sm:-right-5 bg-surface-elevated rounded-xl shadow-elevated border border-white/[0.06] px-3 sm:px-4 py-2.5 sm:py-3 animate-float-rotate">
              <div className="flex items-center gap-2 sm:gap-2.5">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                  <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                  </svg>
                </div>
                <div>
                  <p className="text-[10px] sm:text-[11px] font-bold text-heading">256-bit Encrypted</p>
                  <p className="text-[9px] sm:text-[10px] text-muted">Secure Storage</p>
                </div>
              </div>
            </div>

            <div className="absolute -bottom-6 left-0 sm:-left-5 bg-surface-elevated rounded-xl shadow-elevated border border-white/[0.06] px-3 sm:px-4 py-2.5 sm:py-3 animate-float-rotate z-10" style={{ animationDelay: "3.5s" }}>
              <div className="flex items-center gap-2 sm:gap-2.5">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary-light" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z" />
                    <path fillRule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clipRule="evenodd" />
                  </svg>
                </div>
                <div>
                  <p className="text-[10px] sm:text-[11px] font-bold text-heading">1,200+ Docs</p>
                  <p className="text-[9px] sm:text-[10px] text-muted">Managed Today</p>
                </div>
              </div>
            </div>
          </Tilt3D>
        </div>
      </div>
    </section>
  );
}
