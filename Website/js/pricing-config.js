// ─────────────────────────────────────────────────────────────
// Membership pricing + Stripe Payment Links.
// Kevin: paste your three Stripe Payment Link URLs below (create them
// in the Stripe Dashboard — see "Membership Pricing Strategy.md" for
// step-by-step). Until a link is filled in, the button routes to the
// contact section so the page never shows a dead button.
//
// In Stripe, set each Payment Link's "After payment" to redirect to:
//   https://plainsightpracticeadvisory.com/welcome.html?session_id={CHECKOUT_SESSION_ID}
// so paying clients land on the automated welcome/onboarding page, which
// verifies the payment and creates their account with the correct tier.
// ─────────────────────────────────────────────────────────────
window.MERIDIAN_PRICING = {
  fallback: "/index.html#contact",
  tiers: {
    bronze: { stripeLink: "https://buy.stripe.com/test_7sY8wPc5RfIP5en8bp6Na06" },   // TEST — one-time $795
    silver: { stripeLink: "https://buy.stripe.com/test_aFa5kD5Ht68fbCL63h6Na07" },   // TEST — $2,950 onboarding + $595/mo
    gold:   { stripeLink: "https://buy.stripe.com/test_00w6oHd9V2W39uD77l6Na08" }    // TEST — $14,500 onboarding + $2,950/mo, plus travel
  }
  // NOTE: these are Stripe TEST links. Before going live, swap in the three
  // live (buy.stripe.com/…, no "test_") links and set Netlify's STRIPE_SECRET_KEY
  // + webhook to their live-mode values.
};
