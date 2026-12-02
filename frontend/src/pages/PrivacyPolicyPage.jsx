/**
 * OmniMarket AI - Public Privacy Policy (/privacy-policy)
 * Required by Meta to publish the Facebook app. Also holds the
 * data deletion instructions (#data-deletion) used as the
 * "User data deletion" URL in the Meta app settings.
 */

import React from 'react';
import { Link } from 'react-router-dom';

const LAST_UPDATED = 'December 3, 2026';

function Section({ id, title, children }) {
  return (
    <section id={id} className="space-y-3 scroll-mt-6">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{title}</h2>
      <div className="space-y-3 text-slate-700 dark:text-slate-300 leading-relaxed">{children}</div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 px-4 py-10">
      <article className="mx-auto max-w-3xl space-y-8 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-10 shadow-sm">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">Privacy Policy</h1>
          <p className="text-sm text-slate-500">Last updated: {LAST_UPDATED}</p>
          <p className="text-slate-700 dark:text-slate-300">
            OmniMarket AI ("we", "the app") helps online sellers create marketing posts with AI,
            publish them to their own Facebook Pages, and automatically reply to comments and
            Messenger messages on those Pages. This policy explains what data we use and why.
          </p>
        </header>

        <Section title="Information we collect">
          <ul className="list-disc pl-6 space-y-2">
            <li>
              <strong>Account data:</strong> your name, email address and password (stored as a
              secure hash) if you register with email.
            </li>
            <li>
              <strong>Facebook data (only if you choose "Continue with Facebook"):</strong> your
              Facebook user ID, name and profile picture, the list of Facebook Pages you manage,
              and the access tokens Facebook gives us for you and those Pages.
            </li>
            <li>
              <strong>Page activity:</strong> comments on your Page posts and messages sent to your
              Page, including the sender's name and Page-scoped ID, so the app can send the
              automatic replies you configure.
            </li>
            <li>
              <strong>Content you create:</strong> product details, prompts, generated captions,
              images and photocards, and the history of posts published through the app.
            </li>
          </ul>
        </Section>

        <Section title="How we use it">
          <ul className="list-disc pl-6 space-y-2">
            <li>To sign you in and keep your session.</li>
            <li>To publish the posts you approve to the Facebook Page you select.</li>
            <li>To send the comment replies, private replies and Messenger messages you turn on.</li>
            <li>To show your post history, insights and auto-reply statistics on your dashboard.</li>
          </ul>
          <p>We do not sell your data and we do not use it for advertising.</p>
        </Section>

        <Section title="Services we share data with">
          <ul className="list-disc pl-6 space-y-2">
            <li><strong>Meta (Facebook)</strong>, to publish posts and send replies on your Page.</li>
            <li>
              <strong>AI providers (Google Gemini, OpenAI)</strong>, which receive your product
              details and prompts to generate captions and images.
            </li>
            <li><strong>Cloudinary</strong>, to store generated images.</li>
            <li><strong>MongoDB Atlas and Vercel</strong>, which host our database and servers.</li>
          </ul>
        </Section>

        <Section title="Storage and security">
          <p>
            Facebook access tokens are encrypted (AES-256-GCM) before they are stored and are never
            sent to your browser. All traffic uses HTTPS. Webhook requests from Meta are verified
            with Meta's signature before they are processed.
          </p>
        </Section>

        <Section title="How long we keep data">
          <p>
            We keep your data while your account is active. Facebook tokens and Page data are
            deleted when you ask us to delete your data as described below.
          </p>
        </Section>

        <Section id="data-deletion" title="How to delete your data">
          <ol className="list-decimal pl-6 space-y-2">
            <li>
              Remove the app from Facebook: Facebook <strong>Settings &amp; privacy →
              Settings → Business integrations</strong>, select the app and click <strong>Remove</strong>. The app can then no longer access your
              Facebook account or Pages.
            </li>
            <li>
              To delete your stored Facebook data, your account and all content, send a request
              through the contact below with the name or email you signed up with. We delete it
              within 30 days and confirm when it is done.
            </li>
          </ol>
        </Section>

        <Section title="Contact">
          <p>
            Questions or deletion requests: message the OmniMarket AI team through the Facebook Page
            connected to this app, or contact the app administrator listed on Meta's app page.
          </p>
        </Section>

        <footer className="pt-4 border-t border-slate-200 dark:border-slate-800">
          <Link to="/login" className="text-indigo-600 hover:underline">Back to sign in</Link>
        </footer>
      </article>
    </div>
  );
}
