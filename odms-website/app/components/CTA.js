"use client";

import ScrollReveal from "./ScrollReveal";
import MagneticButton from "./MagneticButton";
import LivingBlob from "./LivingBlob";
import config from "../config.js";

export default function CTA() {
  return (
    <section className="py-16 sm:py-24 lg:py-32">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="relative rounded-[1.5rem] sm:rounded-[2rem] bg-gradient-to-br from-primary-darker via-primary-dark to-secondary px-5 py-12 sm:px-16 sm:py-24 text-center">
            {/* Decorative layer — overflow hidden to clip blobs */}
            <div className="absolute inset-0 overflow-hidden rounded-[inherit] pointer-events-none">
              <LivingBlob
                className="-top-20 -right-20"
                size={350}
                color="rgba(255, 255, 255, 0.04)"
                speed="slow"
                followCursor
              />
              <LivingBlob
                className="-bottom-20 -left-20"
                size={300}
                color="rgba(139, 92, 246, 0.08)"
                speed="medium"
                followCursor={false}
              />
              <div
                className="absolute inset-0 opacity-[0.06]"
                style={{
                  backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
                  backgroundSize: "24px 24px",
                }}
              />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full border border-white/[0.06] animate-blob-morph" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] rounded-full border border-white/[0.04] animate-blob-morph" style={{ animationDelay: "3s" }} />
            </div>

            <div className="relative z-10 max-w-2xl mx-auto">
              <h2 className="text-[1.5rem] sm:text-[2.5rem] lg:text-[3rem] font-extrabold text-white tracking-tight leading-tight">
                Start managing documents today
              </h2>
              <p className="mt-5 text-base sm:text-lg text-indigo-200/80 leading-relaxed max-w-lg mx-auto">
                Join hundreds of organisations that trust Dizola to simplify their document workflows. Get started in minutes.
              </p>
              <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row justify-center gap-4">
                <MagneticButton
                  href={config.registerUrl}
                  className="group inline-flex items-center justify-center w-full sm:w-auto px-8 py-4 rounded-full bg-white text-primary-dark font-bold text-[15px] shadow-2xl hover:shadow-[0_0_40px_rgba(255,255,255,0.3)] transition-shadow duration-300"
                  intensity={0.3}
                >
                  Get Started Free
                  <svg className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </MagneticButton>
                <MagneticButton
                  href="#features"
                  className="group inline-flex items-center justify-center w-full sm:w-auto px-8 py-4 rounded-full border border-white/20 text-white font-semibold text-[15px] hover:bg-white/10 hover:border-white/30 hover:shadow-[0_0_30px_rgba(255,255,255,0.08)] transition-all duration-300"
                  intensity={0.2}
                >
                  Explore Features
                  <svg className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </MagneticButton>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
