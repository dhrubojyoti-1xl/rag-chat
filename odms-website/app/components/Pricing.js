"use client";

import { useState, useEffect } from "react";
import ScrollReveal from "./ScrollReveal";
import config from "../config.js";

const API_BASE = config.apiUrl;

const PLAN_STYLES = {
  free:         { gradient: "from-slate-500 to-slate-600", glowColor: "rgba(148,163,184,0.08)", borderColor: "rgba(148,163,184,0.12)", highlighted: false },
  starter:      { gradient: "from-indigo-500 to-violet-500", glowColor: "rgba(99,102,241,0.12)", borderColor: "rgba(99,102,241,0.2)", highlighted: false },
  professional: { gradient: "from-violet-500 to-purple-600", glowColor: "rgba(139,92,246,0.18)", borderColor: "rgba(139,92,246,0.4)", highlighted: true },
  enterprise:   { gradient: "from-amber-500 to-orange-500", glowColor: "rgba(251,191,36,0.08)", borderColor: "rgba(251,191,36,0.2)", highlighted: false },
};

const DEFAULT_PLANS = [
  {
    key: "free",
    name: "Free",
    description: "Perfect for individuals or small teams getting started.",
    monthlyPriceINR: 0,
    yearlyPriceINR: 0,
    monthlyPriceUSD: 0,
    yearlyPriceUSD: 0,
    features: ["Up to 5 Users", "10 GB Storage", "Basic Document Management", "Folder Organisation", "Email Notifications", "Email Support"],
    isPopular: false,
    ctaLabel: "Get Started Free",
  },
  {
    key: "starter",
    name: "Starter",
    description: "For growing teams that need more power and collaboration.",
    monthlyPriceINR: 999,
    yearlyPriceINR: 799,
    monthlyPriceUSD: 12,
    yearlyPriceUSD: 10,
    features: ["Up to 25 Users", "50 GB Storage", "E-Signatures", "Expiry & Renewal Tracking", "Role-Based Access", "Priority Support"],
    isPopular: false,
    ctaLabel: "Start Free Trial",
  },
  {
    key: "professional",
    name: "Professional",
    description: "For organisations that need full control and compliance.",
    monthlyPriceINR: 2999,
    yearlyPriceINR: 2399,
    monthlyPriceUSD: 35,
    yearlyPriceUSD: 28,
    features: ["Up to 100 Users", "200 GB Storage", "Everything in Starter", "Advanced Roles & Permissions", "Audit Logs", "2FA Security", "Document Watermarking", "Dedicated Account Manager"],
    isPopular: true,
    ctaLabel: "Start Free Trial",
  },
  {
    key: "enterprise",
    name: "Enterprise",
    description: "Custom solutions for large organisations with unique needs.",
    monthlyPriceINR: 0,
    yearlyPriceINR: 0,
    monthlyPriceUSD: 0,
    yearlyPriceUSD: 0,
    features: ["Unlimited Users", "Unlimited Storage", "Everything in Professional", "SSO Integration", "Custom Integrations (API)", "SLA Agreement", "On-Premise Option", "24/7 Dedicated Support"],
    isPopular: false,
    ctaLabel: "Contact Sales",
  },
];

// Currency → display symbol. Used when the resolver returns prices in
// any currency the country dropdown can land on (CAD, MXN, BRL, NZD,
// etc.) — falls back to the raw ISO code when a currency isn't in the
// table so a newly-added currency reads "XYZ 100" instead of silently
// rendering "$100".
const CURRENCY_SYMBOL = {
  USD: "$", INR: "₹", GBP: "£", EUR: "€", JPY: "¥",
  CAD: "CA$", AUD: "A$", AED: "AED ", SGD: "S$",
  BRL: "R$", MXN: "MX$", ZAR: "R", NZD: "NZ$",
};

function formatPrice(amount, currency) {
  const symbol = CURRENCY_SYMBOL[currency] || `${currency} `;
  // INR uses the Indian grouping style (1,00,000). Every other
  // currency in the table groups in thousands per en-US conventions.
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return `${symbol}${Number(amount || 0).toLocaleString(locale)}`;
}

function CheckIcon({ color }) {
  return (
    <svg
      className="w-4 h-4 flex-shrink-0 mt-0.5"
      style={{ color }}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.5}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

function PlanCard({ plan, billing, currency, index, packages }) {
  const styles = PLAN_STYLES[plan.key] || PLAN_STYLES.free;

  const isEnterprise = plan.key === "enterprise";
  const isFree = plan.key === "free";
  const hasPricing = !isEnterprise;

  // Per-country price lines for THIS plan (mirrors the admin Plan cards).
  // Filtered to non-default countries with a non-zero price for this plan.
  const countryLines = (packages || [])
    .filter((pkg) => !pkg.isDefault && pkg.prices && pkg.prices[plan.key])
    .map((pkg) => ({
      code: pkg.countryCode,
      currency: (pkg.currency || "").toUpperCase(),
      monthly: pkg.prices[plan.key]?.monthly ?? 0,
      yearly: pkg.prices[plan.key]?.yearly ?? 0,
    }))
    .filter((r) => r.monthly > 0 || r.yearly > 0);

  // Prefer the backend's per-country resolved prices when present
  // (countryPackage.service.resolvePackage stamps `priceMonthly` /
  // `priceYearly` onto every plan in the response). This is the path
  // used when the country dropdown picks something other than the
  // default — e.g. Mexico → `priceMonthly` is the MXN amount the
  // admin configured, not the USD or INR legacy field. Fall back to
  // the legacy INR/USD pair only when the resolver didn't supply a
  // per-country price (older API responses, hard fallback).
  const monthlyPrice = plan.priceMonthly != null
    ? plan.priceMonthly
    : (currency === "INR" ? plan.monthlyPriceINR : plan.monthlyPriceUSD);
  const yearlyPrice = plan.priceYearly != null
    ? plan.priceYearly
    : (currency === "INR" ? plan.yearlyPriceINR : plan.yearlyPriceUSD);
  const price = billing === "yearly" ? yearlyPrice : monthlyPrice;

  const savePct =
    billing === "yearly" && monthlyPrice > 0
      ? Math.round(((monthlyPrice - yearlyPrice) / monthlyPrice) * 100)
      : 0;

  return (
    <ScrollReveal delay={index * 80}>
      <div
        className="relative flex flex-col h-full rounded-2xl p-6 transition-all duration-300"
        style={{
          background: styles.highlighted
            ? "linear-gradient(135deg, rgba(139,92,246,0.12) 0%, rgba(99,102,241,0.08) 100%)"
            : "rgba(20, 25, 41, 0.7)",
          border: `1px solid ${styles.borderColor}`,
          boxShadow: styles.highlighted
            ? `0 0 40px ${styles.glowColor}, 0 0 80px ${styles.glowColor}`
            : `0 0 20px ${styles.glowColor}`,
          backdropFilter: "blur(12px)",
        }}
      >
        {/* Popular badge */}
        {plan.isPopular && (
          <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
            <span className="inline-block px-4 py-1 rounded-full text-[11px] font-bold uppercase tracking-widest bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg">
              Most Popular
            </span>
          </div>
        )}

        {/* Plan name + description */}
        <div className="mb-5">
          <span
            className="inline-block text-[11px] font-bold uppercase tracking-[0.15em] mb-2 px-2.5 py-1 rounded-md"
            style={{
              background: `${styles.glowColor}`,
              color: styles.highlighted ? "#c4b5fd" : "#94a3b8",
              border: `1px solid ${styles.borderColor}`,
            }}
          >
            {plan.name}
          </span>
          <p className="text-[13px] text-muted leading-relaxed mt-2">{plan.description}</p>
        </div>

        {/* Price */}
        <div className="mb-6">
          {hasPricing ? (
            <>
              <div className="flex items-end gap-1.5">
                <span
                  className="text-[2.6rem] font-extrabold leading-none tracking-tight"
                  style={{
                    background: `linear-gradient(135deg, ${styles.highlighted ? "#c4b5fd, #818cf8" : "#f1f5f9, #94a3b8"})`,
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  {isFree ? "Free" : formatPrice(price, currency)}
                </span>
                {!isFree && (
                  <span className="text-muted text-[13px] pb-1.5">
                    / mo
                  </span>
                )}
              </div>
              {billing === "yearly" && price > 0 && savePct > 0 && (
                <p className="text-[12px] text-emerald-400 mt-1 font-medium">
                  Save {savePct}% · billed annually
                </p>
              )}
              {billing === "monthly" && price > 0 && (
                <p className="text-[12px] text-muted mt-1">
                  or {formatPrice(yearlyPrice, currency)}/mo billed yearly
                </p>
              )}
              {isFree && (
                <p className="text-[12px] text-muted mt-1">No credit card required</p>
              )}
              {countryLines.length > 0 && (
                <div className="mt-2 space-y-0.5">
                  {countryLines.map((r) => (
                    <p key={r.code} className="text-[11px] text-muted leading-relaxed">
                      <span style={{ color: "#64748b", marginRight: 4 }}>{r.code}:</span>
                      Monthly <span className="text-body font-semibold">{formatPrice(r.monthly, r.currency)}</span>
                      {r.yearly > 0 && (
                        <> / Yearly <span className="text-body font-semibold">{formatPrice(r.yearly, r.currency)}</span></>
                      )}
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <span
                className="text-[2.2rem] font-extrabold leading-none tracking-tight"
                style={{
                  background: "linear-gradient(135deg, #fbbf24, #f97316)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
              >
                Custom
              </span>
              <p className="text-[12px] text-muted mt-1">Tailored to your needs</p>
            </>
          )}
        </div>

        {/* Divider */}
        <div className="h-px mb-5" style={{ background: styles.borderColor }} />

        {/* Features */}
        <ul className="space-y-2.5 flex-1 mb-6">
          {plan.features.map((f) => (
            <li key={f} className="flex items-start gap-2.5">
              <CheckIcon color={styles.highlighted ? "#a78bfa" : "#6366f1"} />
              <span className="text-[13px] text-body leading-snug">{f}</span>
            </li>
          ))}
        </ul>

        {/* CTA Button */}
        <a
          href={plan.key === "enterprise" ? "#contact" : config.registerUrl}
          className="block w-full text-center py-3 rounded-xl text-[14px] font-semibold transition-all duration-300"
          style={
            styles.highlighted
              ? {
                  background: "linear-gradient(135deg, #7c3aed, #4f46e5)",
                  color: "#fff",
                  boxShadow: "0 4px 20px rgba(124,58,237,0.4)",
                }
              : {
                  background: "rgba(255,255,255,0.05)",
                  color: "#f1f5f9",
                  border: `1px solid ${styles.borderColor}`,
                }
          }
          onMouseEnter={(e) => {
            if (!styles.highlighted) {
              e.currentTarget.style.background = "rgba(255,255,255,0.1)";
            }
          }}
          onMouseLeave={(e) => {
            if (!styles.highlighted) {
              e.currentTarget.style.background = "rgba(255,255,255,0.05)";
            }
          }}
        >
          {plan.ctaLabel}
        </a>
      </div>
    </ScrollReveal>
  );
}

export default function Pricing() {
  const [billing, setBilling] = useState("monthly");
  // Display currency comes from the backend's geo-resolved country (falls back
  // to USD). The card amounts use each plan's resolved priceMonthly/priceYearly,
  // so the symbol must match the resolved currency, not a fixed "$" (bug 0013691).
  const [currency, setCurrency] = useState("USD");
  const [plans, setPlans] = useState(DEFAULT_PLANS);
  const [packages, setPackages] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);

  // Let the backend geo-detect the visitor's country (CDN header, else IP-based
  // geolocation) and return that country's currency + prices, so the pricing
  // reflects the visitor's locale instead of a fixed USD default (bug 0013691).
  // Falls back to the USD default package when the country can't be resolved.
  // Per-country prices are still listed as extra lines under each card from the
  // `packages` list.
  const fetchPlans = () => {
    return fetch(`${API_BASE}/public/plans`)
      .then((res) => res.json())
      .then((data) => {
        const apiPlans = data?.data?.plans;
        if (Array.isArray(apiPlans) && apiPlans.length > 0) setPlans(apiPlans);
        const packages = Array.isArray(data?.data?.packages) ? data.data.packages : [];
        setPackages(packages);
        // Currency the resolver picked for the detected country (e.g. GBP for a
        // UK visitor). Drives the price symbol on every card.
        setCurrency(String(data?.data?.currency || "USD").toUpperCase());
        return data;
      })
      .catch(() => {
        // API unavailable — keep DEFAULT_PLANS silently.
      });
  };

  useEffect(() => {
    fetchPlans().finally(() => setPlansLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section id="pricing" className="relative py-16 sm:py-28 lg:py-36">
      {/* Background */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0F1424] via-[#0B0F19] to-[#0F1424]" />
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
      <div className="absolute top-1/3 right-0 w-96 h-96 bg-violet-500/[0.04] rounded-full blur-[120px] -z-10" />
      <div className="absolute bottom-1/4 left-0 w-80 h-80 bg-indigo-500/[0.04] rounded-full blur-[100px] -z-10" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <ScrollReveal className="text-center mb-12 sm:mb-16">
          <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">
            Pricing
          </span>
          <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
            Simple, transparent{" "}
            <span className="gradient-text">pricing</span>
          </h2>
          <p className="mt-4 text-base sm:text-lg text-body leading-relaxed max-w-2xl mx-auto">
            Choose the plan that fits your organisation. All plans include a 14-day free trial — no credit card required.
          </p>
        </ScrollReveal>

        {/* Controls — Country dropdown ABOVE Billing toggle.
            The country picker drives currency (we removed the
            INR/USD toggle since the dropdown's currency symbol now
            communicates the same information). Picking Mexico (MX$)
            triggers a re-fetch with ?country=MX and the prices /
            currency symbol update across every card. */}
        <ScrollReveal delay={80}>
          <div className="flex flex-col items-center justify-center gap-4 mb-12">
            {/* Billing toggle */}
            <div
              className="flex items-center gap-1 p-1 rounded-xl"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
            >
              <button
                onClick={() => setBilling("monthly")}
                className="px-5 py-2 rounded-lg text-[13px] font-semibold transition-all duration-200"
                style={
                  billing === "monthly"
                    ? { background: "rgba(99,102,241,0.2)", color: "#818cf8", border: "1px solid rgba(99,102,241,0.3)" }
                    : { color: "#94a3b8", border: "1px solid transparent" }
                }
              >
                Monthly
              </button>
              <button
                onClick={() => setBilling("yearly")}
                className="px-5 py-2 rounded-lg text-[13px] font-semibold transition-all duration-200 flex items-center gap-2"
                style={
                  billing === "yearly"
                    ? { background: "rgba(99,102,241,0.2)", color: "#818cf8", border: "1px solid rgba(99,102,241,0.3)" }
                    : { color: "#94a3b8", border: "1px solid transparent" }
                }
              >
                Yearly
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                  style={{ background: "rgba(52,211,153,0.15)", color: "#34d399" }}
                >
                  Save 20%
                </span>
              </button>
            </div>
          </div>
        </ScrollReveal>

        {/* Plan cards */}
        {plansLoading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
            {plans.map((plan, i) => (
              <PlanCard
                key={plan.key}
                plan={plan}
                billing={billing}
                currency={currency}
                index={i}
                packages={packages}
              />
            ))}
          </div>
        )}

        {/* Bottom note */}
        <ScrollReveal delay={200} className="text-center mt-10 sm:mt-14">
          <p className="text-[13px] text-muted">
            All plans include a{" "}
            <span className="text-primary-light font-semibold">14-day free trial</span>.
            Need help choosing?{" "}
            <a href="#contact" className="text-primary-light font-semibold hover:underline underline-offset-4 transition-colors duration-200">
              Talk to our team
            </a>
          </p>
        </ScrollReveal>
      </div>
    </section>
  );
}
