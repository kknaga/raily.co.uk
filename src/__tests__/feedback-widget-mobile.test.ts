import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();

describe("mobile FeedbackWidget migration invariants", () => {
  it("hides floating .fb-trigger on mobile, enforces 44px touch targets, and respects safe areas", () => {
    const css = fs.readFileSync(
      path.join(ROOT, "src/components/FeedbackWidget.css"),
      "utf8",
    );
    assert.match(
      css,
      /@media\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.fb-trigger\s*\{[\s\S]*?display:\s*none\s*!important;/,
    );
    assert.match(css, /env\(safe-area-inset-top/);
    assert.match(css, /env\(safe-area-inset-bottom/);
    assert.match(
      css,
      /\.fb-close\s*\{[\s\S]*?min-width:\s*44px;[\s\S]*?min-height:\s*44px;/,
    );
    assert.match(
      css,
      /\.fb-email-toggle\s*\{[\s\S]*?min-width:\s*44px;[\s\S]*?min-height:\s*44px;/,
    );
  });

  it("listens for open-feedback-dialog and wires triggers in mobile drawer and footer", () => {
    const widget = fs.readFileSync(
      path.join(ROOT, "src/components/FeedbackWidget.tsx"),
      "utf8",
    );
    const header = fs.readFileSync(
      path.join(ROOT, "src/components/SiteHeader.tsx"),
      "utf8",
    );
    const footer = fs.readFileSync(
      path.join(ROOT, "src/components/SiteFooter.tsx"),
      "utf8",
    );

    assert.match(widget, /open-feedback-dialog/);
    assert.match(widget, /window\.addEventListener\(OPEN_FEEDBACK_DIALOG_EVENT/);
    assert.match(header, /openFeedbackDialog\(\)/);
    assert.match(footer, /<FeedbackTriggerButton/);
  });
});
