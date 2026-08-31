"use client";

import { useState } from "react";
import ScrollReveal from "./ScrollReveal";

const faqs = [
  {
    question: "What is Dizola and how does it work?",
    answer:
      "Dizola is a centralised document management platform for uploading, organising, tracking, and signing documents. It streamlines your entire document lifecycle — from creation to archival — with features like folder management, expiry tracking, e-signatures, and role-based access control.",
  },
  {
    question: "Is my data secure with Dizola?",
    answer:
      "Absolutely. Dizola uses 256-bit AES encryption for data at rest and TLS 1.3 for data in transit. We also offer role-based access controls, audit logs, two-factor authentication, and regular security audits to ensure your documents remain protected at all times.",
  },
  {
    question: "Can I try Dizola for free before purchasing?",
    answer:
      "Yes. We offer a 14-day free trial with full access to all features — no credit card required. You can explore the platform, invite team members, and test workflows before making a commitment.",
  },
  {
    question: "How does the e-signature feature work?",
    answer:
      "Our built-in e-signature tool lets you send documents for signing to internal or external parties. Recipients receive a secure link, review the document, and sign electronically. All signatures are legally binding and come with a full audit trail for compliance.",
  },
  {
    question: "What happens when a document is about to expire?",
    answer:
      "Dizola automatically tracks expiry dates for all your documents. You'll receive smart notifications via email and in-app alerts well before a document expires, giving you enough time to renew, review, or take necessary action.",
  },
  {
    question: "Can I control who accesses specific documents?",
    answer:
      "Yes. Dizola provides granular role-based access control. You can assign roles like viewer, editor, or admin at the folder or document level, ensuring that only authorised team members can view, edit, or manage sensitive documents.",
  },
  {
    question: "Does Dizola integrate with other tools?",
    answer:
      "Dizola integrates with popular tools like Google Workspace, Microsoft 365, Slack, and more. We also provide a REST API for custom integrations, allowing you to connect Dizola with your existing workflows seamlessly.",
  },
  {
    question: "What kind of support do you offer?",
    answer:
      "We offer email support for all plans, with priority support and a dedicated account manager available on our Enterprise plan. Our help center includes detailed guides, video tutorials, and a community forum to help you get the most out of Dizola.",
  },
];

function FAQItem({ faq, isOpen, onToggle, index }) {
  return (
    <ScrollReveal delay={index * 60}>
      <div className="dark-card rounded-xl overflow-hidden">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-xl transition-colors duration-200"
          aria-expanded={isOpen}
        >
          <span className="text-[14px] sm:text-[15px] font-semibold text-heading leading-snug pr-2">
            {faq.question}
          </span>
          <span
            className={`flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-300 ${
              isOpen
                ? "bg-primary/20 rotate-180"
                : "bg-white/[0.04]"
            }`}
          >
            <svg
              className={`w-4 h-4 transition-colors duration-300 ${isOpen ? "text-primary-light" : "text-muted"}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </span>
        </button>
        <div
          className="overflow-hidden transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{
            maxHeight: isOpen ? "300px" : "0px",
            opacity: isOpen ? 1 : 0,
          }}
        >
          <div className="px-5 sm:px-6 pb-5 sm:pb-6">
            <div className="h-px bg-white/[0.06] mb-4" />
            <p className="text-[13px] sm:text-[14px] text-body leading-relaxed">
              {faq.answer}
            </p>
          </div>
        </div>
      </div>
    </ScrollReveal>
  );
}

export default function FAQ() {
  const [openIndex, setOpenIndex] = useState(null);

  const toggle = (i) => setOpenIndex(openIndex === i ? null : i);

  return (
    <section id="faqs" className="relative py-16 sm:py-28 lg:py-36">
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0B0F19] via-[#0F1424] to-[#0B0F19]" />
      <div className="absolute top-1/3 left-0 w-80 h-80 bg-primary/[0.03] rounded-full blur-[100px] -z-10" />
      <div className="absolute bottom-1/4 right-0 w-64 h-64 bg-secondary/[0.03] rounded-full blur-[100px] -z-10" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <ScrollReveal className="text-center mb-12 sm:mb-16">
          <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">
            FAQs
          </span>
          <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
            Frequently asked{" "}
            <span className="gradient-text">questions</span>
          </h2>
          <p className="mt-4 text-base sm:text-lg text-body leading-relaxed max-w-2xl mx-auto">
            Everything you need to know about Dizola. Can&apos;t find the answer
            you&apos;re looking for? Reach out to our support team.
          </p>
        </ScrollReveal>

        {/* FAQ Grid — two independent columns on large screens */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 max-w-5xl mx-auto" style={{ alignItems: "start" }}>
          {/* Left column */}
          <div className="flex flex-col gap-3 sm:gap-4">
            {faqs.filter((_, i) => i % 2 === 0).map((faq, fi) => {
              const i = fi * 2;
              return (
                <FAQItem
                  key={i}
                  faq={faq}
                  index={i}
                  isOpen={openIndex === i}
                  onToggle={() => toggle(i)}
                />
              );
            })}
          </div>
          {/* Right column */}
          <div className="flex flex-col gap-3 sm:gap-4">
            {faqs.filter((_, i) => i % 2 === 1).map((faq, fi) => {
              const i = fi * 2 + 1;
              return (
                <FAQItem
                  key={i}
                  faq={faq}
                  index={i}
                  isOpen={openIndex === i}
                  onToggle={() => toggle(i)}
                />
              );
            })}
          </div>
        </div>

        {/* CTA below FAQ */}
        <ScrollReveal delay={200} className="text-center mt-12 sm:mt-16">
          <p className="text-[14px] sm:text-[15px] text-body">
            Still have questions?{" "}
            <a
              href="#contact"
              className="text-primary-light font-semibold hover:underline underline-offset-4 transition-colors duration-200"
            >
              Contact our team
            </a>
          </p>
        </ScrollReveal>
      </div>
    </section>
  );
}
