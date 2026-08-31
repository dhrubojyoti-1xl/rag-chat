"use client";

import { useState } from "react";
import ScrollReveal from "./ScrollReveal";
import MagneticButton from "./MagneticButton";
import config from "../config";

export default function Contact() {
  const [formData, setFormData] = useState({ name: "", email: "", phone: "", subject: "", message: "" });
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const validate = () => {
    const e = {};
    if (!formData.name.trim()) e.name = "Full Name is required.";
    else if (formData.name.trim().length < 2) e.name = "Please enter a valid Full Name (2–50 characters, letters only).";
    else if (formData.name.trim().length > 50) e.name = "Please enter a valid Full Name (2–50 characters, letters only).";
    else if (!/^[a-zA-Z\s'.()-]+$/.test(formData.name.trim())) e.name = "Please enter a valid Full Name (2–50 characters, letters only).";
    if (!formData.email.trim()) e.email = "Email ID is required.";
    else if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(formData.email.trim())) e.email = "Please enter a valid Email ID.";
    if (!formData.phone.trim()) e.phone = "Contact Number is required.";
    else if (!/^[6-9]\d{9}$/.test(formData.phone.trim())) e.phone = "Please enter a valid 10-digit Indian number starting with 6-9.";
    if (!formData.subject) e.subject = "Please select a Subject.";
    if (!formData.message.trim()) e.message = "Message is required.";
    else if (formData.message.trim().length < 10) e.message = "Message must be at least 10 characters.";
    else if (formData.message.trim().length > 500) e.message = "Message must not exceed 500 characters.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await fetch(`${config.apiUrl}/public/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Something went wrong. Please try again.");
      }
      setSubmitted(true);
      setFormData({ name: "", email: "", phone: "", subject: "", message: "" });
      setTimeout(() => setSubmitted(false), 6000);
    } catch (err) {
      setSubmitError(err?.message || "Failed to send your message. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleChange = (ev) => {
    const { name, value } = ev.target;
    // Allow only digits for phone field
    if (name === "phone" && value !== "" && !/^\d*$/.test(value)) return;
    // Block invalid characters for name field (only allow letters, spaces, apostrophes, periods, hyphens, parentheses)
    if (name === "name" && value !== "" && !/^[a-zA-Z\s'.()-]*$/.test(value)) {
      setErrors((p) => ({ ...p, name: "Please enter a valid Full Name (2–50 characters, letters only)." }));
      return;
    }
    setFormData((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: "" }));
  };

  const inputCls = (field) =>
    `w-full px-5 py-3.5 rounded-xl text-[15px] text-heading placeholder:text-gray-400 border outline-none transition-all duration-300 bg-surface-alt/50 ${
      errors[field]
        ? "border-rose-500/40 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500/50"
        : "border-white/[0.06] focus:ring-2 focus:ring-primary/20 focus:border-primary/30 hover:border-white/[0.1] focus:shadow-[0_0_0_4px_rgba(99,102,241,0.08)]"
    }`;

  return (
    <section id="contact" className="relative py-16 sm:py-28 lg:py-36">
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0B0F19] via-[#0F1424] to-[#0B0F19]" />
      <div className="absolute top-1/2 right-0 w-80 h-80 bg-primary/[0.03] rounded-full blur-[100px] -z-10" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-start">
          <ScrollReveal className="text-center lg:text-left lg:sticky lg:top-32">
            <span className="inline-block text-[13px] font-bold text-primary-light uppercase tracking-[0.15em] mb-4">Contact Us</span>
            <h2 className="text-[1.75rem] sm:text-[2.75rem] font-extrabold tracking-tight text-heading leading-tight">
              Let&apos;s talk about{" "}
              <span className="gradient-text">your needs</span>
            </h2>
            <p className="mt-5 text-base sm:text-lg text-body leading-relaxed">
              Have questions about Dizola? Want a demo or need help getting started? Drop us a message and our 24/7 support team will get back to you as soon as possible.
            </p>
          </ScrollReveal>

          <ScrollReveal delay={120}>
            <form onSubmit={handleSubmit} noValidate className="dark-card rounded-2xl p-6 sm:p-8">
              {submitted && (
                <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[14px] font-medium flex items-center gap-2.5 animate-fade-in-up">
                  <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  Thank you! We&apos;ll get back to you soon.
                </div>
              )}
              {submitError && (
                <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[14px] font-medium animate-fade-in-up">
                  {submitError}
                </div>
              )}
              <div className="space-y-4 sm:space-y-5">
                {[
                  { id: "name", label: "Full Name", type: "text", placeholder: "Full Name", maxLength: 50 },
                  { id: "email", label: "Email ID", type: "email", placeholder: "Email ID" },
                  { id: "phone", label: "Contact Number", type: "tel", placeholder: "Contact Number", maxLength: 10, inputMode: "numeric", pattern: "[0-9]*" },
                ].map((f) => (
                  <div key={f.id}>
                    <div className="flex items-center justify-between mb-2">
                      <label htmlFor={f.id} className="block text-[13px] font-semibold text-heading">{f.label}<span className="text-rose-400 ml-0.5">*</span></label>
                      {f.maxLength && (
                        <span className={`text-[11px] font-medium ${formData[f.id].length > f.maxLength ? "text-rose-400" : "text-muted"}`}>
                          {formData[f.id].length}/{f.maxLength}
                        </span>
                      )}
                    </div>
                    <input type={f.type} id={f.id} name={f.id} value={formData[f.id]} onChange={handleChange} placeholder={f.placeholder} maxLength={f.maxLength || undefined} inputMode={f.inputMode || undefined} pattern={f.pattern || undefined} onKeyDown={f.id === "phone" ? (e) => { if (!/[\d\b]/.test(e.key) && !["Backspace","Delete","Tab","ArrowLeft","ArrowRight","Home","End"].includes(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault(); } : undefined} className={inputCls(f.id)} />
                    {errors[f.id] && <p className="mt-1 text-[12px] text-rose-400 font-medium animate-fade-in">{errors[f.id]}</p>}
                  </div>
                ))}
                <div>
                  <label htmlFor="subject" className="block text-[13px] font-semibold text-heading mb-2">
                    Subject<span className="text-rose-400 ml-0.5">*</span>
                  </label>
                  <select
                    id="subject"
                    name="subject"
                    value={formData.subject}
                    onChange={handleChange}
                    className={`${inputCls("subject")} appearance-none cursor-pointer ${!formData.subject ? "text-muted" : ""}`}
                    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' viewBox='0 0 24 24' stroke='%236b7280' stroke-width='2'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7'/%3E%3C/svg%3E")`, backgroundRepeat: "no-repeat", backgroundPosition: "right 1rem center" }}
                  >
                    <option value="" className="bg-[#1a1f2e] text-gray-400">Subject</option>
                    <option value="general" className="bg-[#1a1f2e] text-white">General Enquiry</option>
                    <option value="demo" className="bg-[#1a1f2e] text-white">Request a Demo</option>
                    <option value="pricing" className="bg-[#1a1f2e] text-white">Pricing &amp; Plans</option>
                    <option value="support" className="bg-[#1a1f2e] text-white">Technical Support</option>
                    <option value="enterprise" className="bg-[#1a1f2e] text-white">Enterprise / Custom Plan</option>
                    <option value="partnership" className="bg-[#1a1f2e] text-white">Partnership</option>
                  </select>
                  {errors.subject && <p className="mt-1 text-[12px] text-rose-400 font-medium animate-fade-in">{errors.subject}</p>}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="message" className="block text-[13px] font-semibold text-heading">Message<span className="text-rose-400 ml-0.5">*</span></label>
                    <span className={`text-[11px] font-medium ${formData.message.length > 500 ? "text-rose-400" : "text-muted"}`}>
                      {formData.message.length}/500
                    </span>
                  </div>
                  <textarea id="message" name="message" value={formData.message} onChange={handleChange} rows={4} maxLength={500} placeholder="Message" className={`${inputCls("message")} resize-none block mb-0`} />
                  {errors.message && <p className="mt-1 text-[12px] text-rose-400 font-medium animate-fade-in">{errors.message}</p>}
                </div>
                <button type="submit" disabled={submitting} className="btn-spring w-full px-8 py-4 rounded-xl bg-gradient-to-r from-primary-dark via-primary to-secondary text-white font-semibold text-[15px] shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 focus:outline-none focus:ring-4 focus:ring-primary/15 disabled:opacity-60 disabled:cursor-not-allowed">
                  {submitting ? "Sending..." : "Send Message"}
                </button>
              </div>
            </form>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}
