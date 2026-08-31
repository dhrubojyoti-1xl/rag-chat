"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import ScrollReveal from "./ScrollReveal";

const testimonials = [
  {
    name: "Sarah Mitchell",
    role: "HR Director",
    company: "Nexora Technologies",
    avatar: "SM",
    avatarBg: "from-violet-500 to-purple-600",
    rating: 5,
    text: "Dizola completely transformed how we handle employee documents. Onboarding that used to take days now takes hours. The expiry tracking alone has saved us from dozens of compliance issues.",
  },
  {
    name: "James Rodriguez",
    role: "Operations Manager",
    company: "ClearPath Logistics",
    avatar: "JR",
    avatarBg: "from-sky-500 to-blue-600",
    rating: 5,
    text: "We manage over 3,000 vendor contracts and Dizola keeps everything organised perfectly. The e-signature workflow has eliminated the back-and-forth emails we used to deal with daily.",
  },
  {
    name: "Priya Sharma",
    role: "Legal Counsel",
    company: "Meridian Financial",
    avatar: "PS",
    avatarBg: "from-emerald-500 to-teal-600",
    rating: 5,
    text: "As a legal team, we need airtight document trails. Dizola gives us full audit history, version control, and role-based access — exactly what we need for regulatory compliance.",
  },
  {
    name: "David Chen",
    role: "CEO & Founder",
    company: "StackBridge Solutions",
    avatar: "DC",
    avatarBg: "from-amber-500 to-orange-600",
    rating: 5,
    text: "Moving from scattered Google Drive folders to Dizola was the best decision we made this year. Our team of 50 now has a single source of truth for every document.",
  },
  {
    name: "Emily Watson",
    role: "Compliance Officer",
    company: "TrueNorth Insurance",
    avatar: "EW",
    avatarBg: "from-pink-500 to-rose-600",
    rating: 5,
    text: "The automated expiry reminders are a game-changer. We never miss a renewal deadline anymore. Dizola has reduced our document-related risks by at least 80%.",
  },
];

function StarRating({ count }) {
  return (
    <div className="flex gap-0.5">
      {[...Array(5)].map((_, i) => (
        <svg
          key={i}
          className={`w-4 h-4 ${i < count ? "text-amber-400" : "text-white/[0.08]"}`}
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
        </svg>
      ))}
    </div>
  );
}

export default function Testimonials() {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, scrollLeft: 0 });

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 10);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 10);

    const cardWidth = el.querySelector("[data-card]")?.offsetWidth || 380;
    const gap = 20;
    const idx = Math.round(el.scrollLeft / (cardWidth + gap));
    setActiveIndex(Math.min(idx, testimonials.length - 1));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", checkScroll, { passive: true });
    checkScroll();
    return () => el.removeEventListener("scroll", checkScroll);
  }, [checkScroll]);

  const scroll = (dir) => {
    const el = scrollRef.current;
    if (!el) return;
    const card = el.querySelector("[data-card]");
    const distance = card ? card.offsetWidth + 20 : 400;
    el.scrollBy({ left: dir * distance, behavior: "smooth" });
  };

  const handleMouseDown = (e) => {
    setIsDragging(true);
    dragStart.current = { x: e.pageX, scrollLeft: scrollRef.current.scrollLeft };
  };
  const handleMouseMove = (e) => {
    if (!isDragging) return;
    e.preventDefault();
    const dx = e.pageX - dragStart.current.x;
    scrollRef.current.scrollLeft = dragStart.current.scrollLeft - dx;
  };
  const handleMouseUp = () => setIsDragging(false);

  return (
    <section className="relative py-16 sm:py-28 lg:py-36 overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0F19] via-[#0F1424] to-[#0B0F19]" />
        <div className="absolute top-1/2 left-0 w-[500px] h-[500px] bg-secondary/[0.04] rounded-full blur-[120px] -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-[400px] h-[400px] bg-primary/[0.03] rounded-full blur-[100px]" />
      </div>
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <ScrollReveal className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 mb-10 sm:mb-14">
          <div className="max-w-2xl text-center lg:text-left">
            <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">
              Testimonials
            </span>
            <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
              What our clients{" "}
              <span className="gradient-text">say about us</span>
            </h2>
            <p className="mt-4 text-base sm:text-lg text-body leading-relaxed">
              Join hundreds of organisations already using Dizola to streamline
              their document workflows.
            </p>
          </div>

          {/* Nav arrows */}
          <div className="hidden sm:flex items-center gap-3">
            <button
              onClick={() => scroll(-1)}
              disabled={!canScrollLeft}
              className="cursor-pointer w-11 h-11 rounded-full bg-surface-elevated border border-white/[0.06] flex items-center justify-center shadow-soft btn-spring disabled:opacity-30 disabled:cursor-not-allowed hover-glow"
              aria-label="Previous testimonial"
            >
              <svg className="w-5 h-5 text-heading" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              onClick={() => scroll(1)}
              disabled={!canScrollRight}
              className="cursor-pointer w-11 h-11 rounded-full bg-surface-elevated border border-white/[0.06] flex items-center justify-center shadow-soft btn-spring disabled:opacity-30 disabled:cursor-not-allowed hover-glow"
              aria-label="Next testimonial"
            >
              <svg className="w-5 h-5 text-heading" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </ScrollReveal>

        {/* Carousel */}
        <ScrollReveal delay={100}>
          <div className="relative">
<div
              ref={scrollRef}
              className="flex gap-4 sm:gap-5 overflow-x-auto pb-4 pr-4 scrollbar-hide snap-x snap-mandatory scroll-smooth"
              style={{
                cursor: isDragging ? "grabbing" : "grab",
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            >
              {testimonials.map((t, i) => (
                <div
                  key={i}
                  data-card
                  className="group flex-shrink-0 w-[280px] sm:w-[350px] lg:w-[calc((100%-2*1.25rem)/3)] snap-start"
                >
                  <div className="h-full dark-card rounded-2xl p-6 sm:p-7 transition-all duration-500 relative overflow-hidden select-none flex flex-col">
                    {/* Quote icon */}
                    <svg
                      className="absolute top-5 right-5 w-10 h-10 text-white/[0.03] group-hover:text-white/[0.06] transition-colors duration-500"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path d="M14.017 21v-7.391c0-5.704 3.731-9.57 8.983-10.609l.995 2.151c-2.432.917-3.995 3.638-3.995 5.849h4v10H14.017zM0 21v-7.391c0-5.704 3.731-9.57 8.983-10.609l.995 2.151C7.546 6.068 5.983 8.789 5.983 11H10v10H0z" />
                    </svg>

                    {/* Stars */}
                    <StarRating count={t.rating} />

                    {/* Feedback */}
                    <p className="mt-5 text-[13px] sm:text-[14.5px] text-body leading-relaxed flex-1">
                      &ldquo;{t.text}&rdquo;
                    </p>

                    {/* Divider */}
                    <div className="mt-6 pt-5 border-t border-white/[0.06]">
                      <div className="flex items-center gap-3.5">
                        <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br ${t.avatarBg} flex items-center justify-center text-white text-[12px] sm:text-[13px] font-bold tracking-wide shadow-lg flex-shrink-0 group-hover:scale-110 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]`}>
                          {t.avatar}
                        </div>
                        <div>
                          <p className="text-[13px] sm:text-[14px] font-bold text-heading">
                            {t.name}
                          </p>
                          <p className="text-[11px] sm:text-[12px] text-muted">
                            {t.role} · {t.company}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </ScrollReveal>

        {/* Dot indicators removed for cleaner design */}

        {/* Social proof bar */}
        <ScrollReveal delay={200} className="mt-14">
          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-10 text-[13px] text-muted font-medium">
            <div className="flex items-center gap-2">
              <div className="flex -space-x-2">
                {["from-violet-500 to-purple-600", "from-sky-500 to-blue-600", "from-emerald-500 to-teal-600", "from-amber-500 to-orange-600"].map((bg, i) => (
                  <div key={i} className={`w-7 h-7 rounded-full bg-gradient-to-br ${bg} border-2 border-surface flex items-center justify-center text-white text-[8px] font-bold`}>
                    {["SM","JR","PS","DC"][i]}
                  </div>
                ))}
              </div>
              <span>500+ happy teams</span>
            </div>
            <div className="hidden sm:block w-px h-5 bg-white/[0.08]" />
            <div className="flex items-center gap-1.5">
              <div className="flex gap-0.5">
                {[...Array(5)].map((_, i) => (
                  <svg key={i} className="w-4 h-4" viewBox="0 0 20 20">
                    {i < 4 ? (
                      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" fill="#fbbf24" />
                    ) : (
                      <>
                        <defs>
                          <linearGradient id="star-partial">
                            <stop offset="90%" stopColor="#fbbf24" />
                            <stop offset="90%" stopColor="#374151" />
                          </linearGradient>
                        </defs>
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" fill="url(#star-partial)" />
                      </>
                    )}
                  </svg>
                ))}
              </div>
              <span>4.9/5 average rating</span>
            </div>
            <div className="hidden sm:block w-px h-5 bg-white/[0.08]" />
            <div className="flex items-center gap-1.5">
              <svg className="w-4 h-4 text-emerald-400" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
              <span>Verified reviews</span>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
