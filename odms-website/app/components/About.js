"use client";

import ScrollReveal from "./ScrollReveal";

const audiences = [
  {
    label: "Organisations",
    description: "Enterprises & SMBs managing high volumes of documents",
    icon: (
      <svg className="w-5 h-5 text-primary-light" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
      </svg>
    ),
  },
  {
    label: "HR Teams",
    description: "Employee records, contracts, and compliance documents",
    icon: (
      <svg className="w-5 h-5 text-primary-light" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
  },
  {
    label: "Managers",
    description: "Approvals, reporting, and team document oversight",
    icon: (
      <svg className="w-5 h-5 text-primary-light" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15a2.25 2.25 0 012.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" />
      </svg>
    ),
  },
  {
    label: "Legal & Compliance",
    description: "Regulatory documents, NDAs, and audit trails",
    icon: (
      <svg className="w-5 h-5 text-primary-light" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0012 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 01-2.031.352 5.988 5.988 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 01-2.031.352 5.989 5.989 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971z" />
      </svg>
    ),
  },
];

const stats = [
  { value: "500+", label: "Organisations" },
  { value: "1M+", label: "Documents Managed" },
  { value: "99.9%", label: "Uptime" },
  { value: "24/7", label: "Support" },
];

export default function About() {
  return (
    <section id="about" className="relative py-16 sm:py-20 lg:py-24 overflow-hidden">
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B0F19] via-[#0E1225] to-[#0B0F19]" />
        <div className="absolute bottom-0 left-1/4 w-96 h-96 bg-secondary/[0.04] rounded-full blur-[120px]" />
        <div className="absolute top-1/4 right-0 w-72 h-72 bg-accent/[0.03] rounded-full blur-[100px]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-start">
          <ScrollReveal className="text-center lg:text-left">
            <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">About Dizola</span>
            <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight max-w-md mx-auto lg:mx-0">
              A smarter way to handle{" "}
              <span className="gradient-text">your documents</span>
            </h2>
            <p className="mt-6 text-base sm:text-[17px] text-body leading-relaxed max-w-lg mx-auto lg:mx-0">
              Dizola (Office Document Management System) is a comprehensive platform designed to help organisations digitise, organise, and automate their document workflows.
            </p>
            <p className="mt-4 text-sm sm:text-base text-body leading-relaxed max-w-lg mx-auto lg:mx-0">
              Built for teams that value efficiency and security, Dizola eliminates the chaos of scattered files and manual tracking. Whether you&apos;re a small business or a large enterprise, Dizola scales with your needs.
            </p>

            <div className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 max-w-lg mx-auto lg:mx-0">
              {stats.map((s) => (
                <div
                  key={s.label}
                  className="text-center p-4 sm:p-5 dark-card rounded-2xl cursor-default"
                >
                  <p className="text-2xl sm:text-3xl font-extrabold gradient-text">{s.value}</p>
                  <p className="text-[12px] sm:text-[13px] text-muted mt-1 font-medium">{s.label}</p>
                </div>
              ))}
            </div>
          </ScrollReveal>

          <ScrollReveal delay={120} className="text-center lg:text-left">
            <h3 className="text-lg sm:text-xl font-bold text-heading mb-6 lg:ml-0">Built for teams like yours</h3>
            <div className="space-y-3 sm:space-y-4">
              {audiences.map((item) => (
                <div
                  key={item.label}
                  className="flex items-start gap-3 sm:gap-4 p-4 sm:p-5 dark-card rounded-2xl cursor-default group"
                >
                  <div className="flex-shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-primary/[0.08] border border-primary/[0.1] flex items-center justify-center text-base sm:text-lg group-hover:scale-110 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]">
                    {item.icon}
                  </div>
                  <div>
                    <h4 className="font-bold text-heading text-[14px] sm:text-[15px]">{item.label}</h4>
                    <p className="text-[12px] sm:text-[13px] text-body mt-0.5 leading-relaxed">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}
