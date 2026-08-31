"use client";

import ScrollReveal from "./ScrollReveal";
import Tilt3D from "./Tilt3D";

const benefits = [
  { title: "Secure & Reliable", description: "Enterprise-grade encryption and daily backups keep your documents safe. Role-based access ensures only authorised users see what they should.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />, highlight: "99.9% uptime", gradient: "from-emerald-500 to-teal-500", shadow: "shadow-emerald-500/20", highlightBg: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
  { title: "Saves Time", description: "Automate repetitive tasks like reminders, approvals, and filing. Spend less time on paperwork and more on what matters.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />, highlight: "70% faster workflows", gradient: "from-amber-500 to-orange-500", shadow: "shadow-amber-500/20", highlightBg: "bg-amber-500/10 text-amber-400 border-amber-500/20" },
  { title: "Easy Collaboration", description: "Share documents with team members, collect feedback, and track approvals in real-time. Everyone stays on the same page.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />, highlight: "Real-time sync", gradient: "from-sky-500 to-blue-500", shadow: "shadow-sky-500/20", highlightBg: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
  { title: "Centralised System", description: "No more scattered files across emails, drives, and desks. One platform for every document your organisation needs.", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" />, highlight: "Single source of truth", gradient: "from-violet-500 to-purple-500", shadow: "shadow-violet-500/20", highlightBg: "bg-violet-500/10 text-violet-400 border-violet-500/20" },
];

export default function Benefits() {
  return (
    <section className="relative py-16 sm:py-28 lg:py-36">
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0B0F19] via-[#0E1225] to-[#0B0F19]" />
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-accent/[0.03] rounded-full blur-[100px] -z-10" />
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <ScrollReveal className="text-center max-w-2xl mx-auto mb-12 sm:mb-20">
          <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">Benefits</span>
          <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
            Why teams <span className="gradient-text">choose Dizola</span>
          </h2>
          <p className="mt-5 text-base sm:text-lg text-body leading-relaxed">Built for modern organisations that need reliability, speed, and simplicity.</p>
        </ScrollReveal>

        <div className="grid sm:grid-cols-2 gap-4 sm:gap-5 items-stretch">
          {benefits.map((b, i) => (
            <ScrollReveal key={b.title} delay={i * 90} className="h-full">
              <Tilt3D intensity={4} glare className="h-full">
                <div className="group h-full dark-card rounded-2xl p-6 sm:p-8 cursor-default">
                  <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5">
                    <div className={`flex-shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br ${b.gradient} flex items-center justify-center shadow-lg ${b.shadow} group-hover:scale-110 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]`}>
                      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>{b.icon}</svg>
                    </div>
                    <div className="min-w-0 text-center sm:text-left">
                      <h3 className="text-lg sm:text-xl font-bold text-heading mb-1.5">{b.title}</h3>
                      <span className={`inline-block text-[10px] font-bold uppercase tracking-[0.1em] px-2.5 py-1 rounded-md border mb-3 ${b.highlightBg}`}>{b.highlight}</span>
                      <p className="text-[13px] sm:text-[14px] text-body leading-relaxed">{b.description}</p>
                    </div>
                  </div>
                </div>
              </Tilt3D>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}
