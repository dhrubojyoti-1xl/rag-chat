"use client";

import ScrollReveal from "./ScrollReveal";

const steps = [
  { num: "01", title: "Upload Documents", description: "Drag and drop your documents or upload directly. All major file formats supported.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" /> },
  { num: "02", title: "Organise with Folders & Tags", description: "Create structured filing with custom folders, tags, and categories.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" /> },
  { num: "03", title: "Set Expiry & Reminders", description: "Assign expiry dates and automated reminders so nothing slips through.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /> },
  { num: "04", title: "Share, Approve & Sign", description: "Route documents for review, collect approvals, and gather e-signatures.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" /> },
  { num: "05", title: "Track Lifecycle", description: "Monitor every document from creation to completion with a full audit trail.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" /> },
];

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="relative py-16 sm:py-28 lg:py-36 overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B0F19] via-[#0F1424] to-[#0B0F19]" />
        <div className="absolute top-1/3 right-0 w-96 h-96 bg-secondary/[0.04] rounded-full blur-[120px]" />
        <div className="absolute bottom-0 left-1/4 w-72 h-72 bg-primary/[0.03] rounded-full blur-[100px]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <ScrollReveal className="text-center max-w-2xl mx-auto mb-12 sm:mb-20">
          <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">How It Works</span>
          <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
            Five simple steps to{" "}
            <span className="gradient-text">streamlined documents</span>
          </h2>
          <p className="mt-5 text-base sm:text-lg text-body leading-relaxed">
            Get started in minutes. Dizola guides you through a seamless workflow from upload to completion.
          </p>
        </ScrollReveal>

        <div className="relative">
          {/* Connector line with shimmer */}
          <div className="hidden lg:block absolute top-[56px] left-[10%] right-[10%] h-[2px]">
            <div className="w-full h-full bg-gradient-to-r from-primary/5 via-primary/20 to-primary/5 rounded-full" />
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-primary/30 to-transparent rounded-full animate-gradient" style={{ backgroundSize: "200% 100%" }} />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-6 sm:gap-8 lg:gap-5">
            {steps.map((step, i) => (
              <ScrollReveal key={step.num} delay={i * 90} className={`text-center ${i === steps.length - 1 ? "col-span-2 lg:col-span-1 max-w-[280px] mx-auto lg:max-w-none" : ""}`}>
                {/* Icon box */}
                <div className="relative z-10 mx-auto w-20 h-20 sm:w-[88px] sm:h-[88px] rounded-2xl bg-surface-elevated shadow-elevated border border-white/[0.06] flex items-center justify-center mb-6 sm:mb-7 hover-lift hover-glow cursor-default group">
                  <svg className="w-7 h-7 sm:w-8 sm:h-8 text-primary-light group-hover:scale-110 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    {step.icon}
                  </svg>
                  {/* Number badge */}
                  <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-gradient-to-br from-primary to-secondary text-white text-[10px] font-bold flex items-center justify-center shadow-lg shadow-primary/30 group-hover:scale-110 transition-transform duration-300">
                    {step.num}
                  </div>
                </div>

                <h3 className="text-[14px] sm:text-[15px] font-bold text-heading mb-2">{step.title}</h3>
                <p className="text-[12px] sm:text-[13px] text-body leading-relaxed max-w-[200px] mx-auto">{step.description}</p>
              </ScrollReveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
