"use client";

import ScrollReveal from "./ScrollReveal";
import Tilt3D from "./Tilt3D";

const features = [
  {
    title: "Document Management",
    description: "Upload, store, and organise all your documents in one secure, centralised location with intuitive folder structures.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 00-1.883 2.542l.857 6a2.25 2.25 0 002.227 1.932H19.05a2.25 2.25 0 002.227-1.932l.857-6a2.25 2.25 0 00-1.883-2.542m-16.5 0V6A2.25 2.25 0 016 3.75h3.879a1.5 1.5 0 011.06.44l2.122 2.12a1.5 1.5 0 001.06.44H18A2.25 2.25 0 0120.25 9v.776" />,
    gradient: "from-indigo-500 to-violet-500",
    iconBg: "bg-indigo-500/10",
    iconColor: "text-indigo-400",
    glowColor: "group-hover:shadow-indigo-500/10",
  },
  {
    title: "Expiry Tracking",
    description: "Never miss a deadline. Get automatic alerts when documents are about to expire and renew, archive, or escalate them before they lapse.",
    icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5m-9-6h.008v.008H12v-.008zM12 15h.008v.008H12V15zm0 2.25h.008v.008H12v-.008zM9.75 15h.008v.008H9.75V15zm0 2.25h.008v.008H9.75v-.008zM7.5 15h.008v.008H7.5V15zm0 2.25h.008v.008H7.5v-.008zm6.75-4.5h.008v.008h-.008v-.008zm0 2.25h.008v.008h-.008V15zm0 2.25h.008v.008h-.008v-.008zm2.25-4.5h.008v.008H16.5v-.008zm0 2.25h.008v.008H16.5V15z" /></>,
    gradient: "from-amber-500 to-orange-500",
    iconBg: "bg-amber-500/10",
    iconColor: "text-amber-400",
    glowColor: "group-hover:shadow-amber-500/10",
  },
  {
    title: "E-Signatures",
    description: "Collect legally binding electronic signatures from anywhere. Streamline approval workflows with built-in signing.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />,
    gradient: "from-emerald-500 to-teal-500",
    iconBg: "bg-emerald-500/10",
    iconColor: "text-emerald-400",
    glowColor: "group-hover:shadow-emerald-500/10",
  },
  {
    title: "Role-Based Access",
    description: "Control who can view, edit, or manage documents with granular role-based permissions and secure access levels.",
    icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" /></>,
    gradient: "from-violet-500 to-purple-500",
    iconBg: "bg-violet-500/10",
    iconColor: "text-violet-400",
    glowColor: "group-hover:shadow-violet-500/10",
  },
  {
    title: "Smart Notifications",
    description: "Stay informed with real-time notifications for document updates, approvals, expirations, and team activities.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />,
    gradient: "from-pink-500 to-rose-500",
    iconBg: "bg-pink-500/10",
    iconColor: "text-pink-400",
    glowColor: "group-hover:shadow-pink-500/10",
  },
  {
    title: "Reports & Analytics",
    description: "Gain insights into document activity, compliance status, and team productivity with detailed dashboards.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />,
    gradient: "from-cyan-500 to-sky-500",
    iconBg: "bg-cyan-500/10",
    iconColor: "text-cyan-400",
    glowColor: "group-hover:shadow-cyan-500/10",
  },
];

export default function Features() {
  return (
    <section id="features" className="relative py-16 sm:py-28 lg:py-36">
      {/* Background */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0B0F19] via-[#0E1225] to-[#0B0F19]" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[600px] bg-primary/[0.03] rounded-full blur-[120px] -z-10" />
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <ScrollReveal className="text-center max-w-2xl mx-auto mb-12 sm:mb-20">
          <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">
            Features
          </span>
          <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
            Everything you need to{" "}
            <span className="gradient-text">manage documents</span>
          </h2>
          <p className="mt-5 text-base sm:text-lg text-body leading-relaxed">
            From uploading to signing, Dizola gives your team the tools to handle
            every step of the document lifecycle.
          </p>
        </ScrollReveal>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {features.map((f, i) => (
            <ScrollReveal key={f.title} delay={i * 70}>
              <Tilt3D intensity={5} glare scale={1.01}>
                <div className={`group relative h-full glass-card rounded-2xl overflow-hidden p-6 sm:p-7 hover-lift cursor-default transition-all duration-500 hover:border-white/[0.12] ${f.glowColor} hover:shadow-lg flex flex-col`}>
                  {/* Top accent */}
                  <div className={`absolute top-0 inset-x-6 h-[2px] bg-gradient-to-r ${f.gradient} rounded-b-full opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />

                  <div className={`w-12 h-12 rounded-xl ${f.iconBg} flex items-center justify-center mb-5 sm:mb-6 group-hover:scale-110 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]`}>
                    <svg className={`w-6 h-6 ${f.iconColor}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      {f.icon}
                    </svg>
                  </div>
                  <h3 className="text-[16px] sm:text-[17px] font-bold text-heading mb-2">{f.title}</h3>
                  <p className="text-[13px] sm:text-[14px] text-body leading-relaxed flex-1">{f.description}</p>
                </div>
              </Tilt3D>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}
