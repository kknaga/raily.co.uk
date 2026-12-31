'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import './FeedbackWidget.css';

export interface FeedbackWidgetProps {
  site: string;
  locale?: string;
  endpoint?: string;
}

type Sentiment = 'up' | 'down' | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_MESSAGE_CHARS = 2000;
const DEFAULT_ENDPOINT = 'https://lolskin.info/api/feedback';
export const OPEN_FEEDBACK_DIALOG_EVENT = 'open-feedback-dialog';

export function openFeedbackDialog(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_FEEDBACK_DIALOG_EVENT));
  }
}

export interface FeedbackTriggerButtonProps {
  label?: string;
  ariaLabel?: string;
  className?: string;
  children?: React.ReactNode;
}

export function FeedbackTriggerButton({
  label = 'Feedback',
  ariaLabel,
  className,
  children,
}: FeedbackTriggerButtonProps) {
  return (
    <button
      type="button"
      onClick={openFeedbackDialog}
      aria-label={ariaLabel}
      className={className}
    >
      {children ?? label}
    </button>
  );
}

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) {
    return cachedDisplayTransitionSupport;
  }
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText =
    'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

export function FeedbackWidget({
  site,
  locale,
  endpoint = DEFAULT_ENDPOINT,
}: FeedbackWidgetProps) {
  const uid = useId();
  const headingId = `${uid}-heading`;
  const msgId = `${uid}-msg`;
  const emailPanelId = `${uid}-email-panel`;
  const emailId = `${uid}-email`;
  const emailHelpId = `${uid}-email-help`;
  const emailErrId = `${uid}-email-err`;
  const hpId = `${uid}-hp`;

  const dialogRef = useRef<HTMLDialogElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const autoCloseTimerRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const pendingOpenRef = useRef(false);
  const openTrackedRef = useRef(false);

  const [dialogMounted, setDialogMounted] = useState(false);
  const [sentiment, setSentiment] = useState<Sentiment>(null);
  const [message, setMessage] = useState('');
  const [showEmail, setShowEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const clearAutoClose = useCallback(() => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  }, []);

  const resetForm = useCallback(() => {
    clearAutoClose();
    setSentiment(null);
    setMessage('');
    setShowEmail(false);
    setEmail('');
    setEmailError(null);
    setHoneypot('');
    setFormError(null);
    setSubmitting(false);
    setSubmitted(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = '';
    }
  }, [clearAutoClose]);

  const closeDialog = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open || closingRef.current) return;
    clearAutoClose();
    closingRef.current = true;

    try {
      if (!supportsTopLayerExit()) {
        dialog.setAttribute('data-closing', '');
        const animations = dialog.getAnimations({ subtree: true });
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((resolve) => window.setTimeout(resolve, 600)),
          ]);
        }
        if (!dialog.hasAttribute('data-closing')) {
          return;
        }
        dialog.removeAttribute('data-closing');
      }
      if (dialog.open) {
        dialog.close();
      }
    } finally {
      closingRef.current = false;
    }
  }, [clearAutoClose]);

  const openDialog = useCallback(() => {
    if (!openTrackedRef.current) {
      openTrackedRef.current = true;
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ site, action: 'open' }),
        keepalive: true,
      }).catch(() => {});
    }
    if (!dialogMounted) {
      pendingOpenRef.current = true;
      setDialogMounted(true);
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialog.open) {
      dialog.removeAttribute('data-closing');
      return;
    }
    if (submitted) {
      resetForm();
    } else {
      clearAutoClose();
      setFormError(null);
    }
    dialog.showModal();
  }, [clearAutoClose, dialogMounted, endpoint, resetForm, site, submitted]);

  useEffect(() => {
    if (!dialogMounted || !pendingOpenRef.current) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    pendingOpenRef.current = false;
    if (!dialog.open) {
      dialog.showModal();
    }
  }, [dialogMounted]);

  useEffect(() => {
    const handleOpen = () => {
      openDialog();
    };
    window.addEventListener(OPEN_FEEDBACK_DIALOG_EVENT, handleOpen);
    return () => {
      window.removeEventListener(OPEN_FEEDBACK_DIALOG_EVENT, handleOpen);
    };
  }, [openDialog]);

  useEffect(() => {
    return () => clearAutoClose();
  }, [clearAutoClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialogMounted || !dialog) return;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      void closeDialog();
    };
    dialog.addEventListener('cancel', handleCancel);

    let cleanupPointerDismiss: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) {
          void closeDialog();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupPointerDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      cleanupPointerDismiss?.();
    };
  }, [dialogMounted, closeDialog]);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setMessage(next);
    if (formError) setFormError(null);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  const validateEmailField = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setEmailError(null);
      return true;
    }
    if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
      setEmailError('Enter a valid email address or leave this blank.');
      return false;
    }
    setEmailError(null);
    return true;
  };

  const submitFeedback = async () => {
    if (submitting) return;
    setFormError(null);

    const trimmedMsg = message.trim();
    if (!sentiment && !trimmedMsg) {
      setFormError('Tap a rating or type a quick note first.');
      textareaRef.current?.focus();
      return;
    }

    if (showEmail && !validateEmailField(email)) {
      emailInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const detectedLocale =
        locale ||
        (typeof document !== 'undefined' ? document.documentElement.lang : '') ||
        '';
      const viewport =
        typeof window !== 'undefined'
          ? `${window.innerWidth}x${window.innerHeight}`
          : '';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site,
          sentiment,
          message: trimmedMsg,
          email: showEmail ? email.trim() : '',
          pageUrl: typeof window !== 'undefined' ? window.location.href : '',
          locale: detectedLocale,
          viewport,
          website: honeypot,
        }),
      });

      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setFormError(payload?.error || 'Could not send feedback. Please try again.');
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      setSubmitted(true);
      clearAutoClose();
      autoCloseTimerRef.current = window.setTimeout(() => {
        void closeDialog();
      }, 2400);
    } catch {
      setFormError('Network error while sending feedback. Please try again.');
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitFeedback();
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void submitFeedback();
    }
  };

  const toggleEmailPanel = () => {
    setShowEmail((prev) => {
      const next = !prev;
      if (!next) {
        setEmailError(null);
      }
      return next;
    });
  };

  return (
    <div data-nosnippet>
      <button
        type="button"
        onClick={openDialog}
        className="fb-trigger"
        aria-label="Send feedback"
      >
        <svg
          className="fb-trigger-icon"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 16 15H8.5L4.5 17.5V15H4A1.5 1.5 0 0 1 2.5 13.5V6A1.5 1.5 0 0 1 4 4.5Z" />
        </svg>
        <span className="fb-trigger-label">Feedback</span>
      </button>

      {dialogMounted && (
        <dialog
          ref={dialogRef}
          className="fb-dialog"
          aria-labelledby={headingId}
          {...({ closedby: 'any' } as Record<string, string>)}
        >
          <div className="fb-header">
            <p id={headingId} className="fb-title">
              Quick feedback
            </p>
          <button
            type="button"
            onClick={() => void closeDialog()}
            className="fb-close"
            aria-label="Close feedback"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>

        {submitted ? (
          <div className="fb-done" role="status">
            <div className="fb-done-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="fb-done-title">Thanks for your feedback!</p>
            <p className="fb-done-sub">It helps make the site better.</p>
            <div className="fb-done-actions">
              <button
                type="button"
                onClick={resetForm}
                className="fb-btn-secondary"
              >
                Send another
              </button>
              <button
                type="button"
                onClick={() => void closeDialog()}
                className="fb-btn-primary"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="fb-form" noValidate>
            <div className="fb-field">
              <span className="fb-label">How&apos;s this site?</span>
              <div className="fb-sentiment-row" role="group" aria-label="Site rating">
                <button
                  type="button"
                  aria-pressed={sentiment === 'up'}
                  onClick={() => {
                    setSentiment((prev) => (prev === 'up' ? null : 'up'));
                    if (formError) setFormError(null);
                  }}
                  className="fb-sentiment-btn"
                >
                  <span aria-hidden="true">👍</span>
                  <span>Good</span>
                </button>
                <button
                  type="button"
                  aria-pressed={sentiment === 'down'}
                  onClick={() => {
                    setSentiment((prev) => (prev === 'down' ? null : 'down'));
                    if (formError) setFormError(null);
                  }}
                  className="fb-sentiment-btn"
                >
                  <span aria-hidden="true">👎</span>
                  <span>Not great</span>
                </button>
              </div>
            </div>

            <div className="fb-field">
              <div className="fb-label-row">
                <label htmlFor={msgId} className="fb-label">
                  {sentiment ? 'Anything to share?' : 'Share an idea, bug, or thought'}
                </label>
                {sentiment && <span className="fb-optional">Optional</span>}
              </div>
              <textarea
                ref={textareaRef}
                id={msgId}
                name="message"
                rows={2}
                maxLength={MAX_MESSAGE_CHARS}
                value={message}
                onChange={handleTextareaChange}
                onKeyDown={handleTextareaKeyDown}
                placeholder={
                  sentiment
                    ? 'Tell us more if you want…'
                    : 'Found a bug, missing data, or have an idea?'
                }
                className="fb-textarea"
              />
              {message.length >= 1500 && (
                <div className="fb-char-count">
                  {message.length} / {MAX_MESSAGE_CHARS}
                </div>
              )}
            </div>

            <div>
              <button
                type="button"
                onClick={toggleEmailPanel}
                aria-expanded={showEmail}
                aria-controls={emailPanelId}
                className="fb-email-toggle"
              >
                {showEmail ? '− Hide email' : '+ Want a reply? Add email (optional)'}
              </button>

              {showEmail ? (
                <div id={emailPanelId} className="fb-email-panel">
                  <div className="fb-label-row">
                    <label htmlFor={emailId} className="fb-label">
                      Email <span className="fb-optional">(optional)</span>
                    </label>
                  </div>
                  <input
                    ref={emailInputRef}
                    id={emailId}
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    inputMode="email"
                    enterKeyHint="done"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) setEmailError(null);
                    }}
                    onBlur={(e) => validateEmailField(e.target.value)}
                    placeholder="you@example.com"
                    aria-invalid={emailError ? 'true' : undefined}
                    aria-describedby={emailError ? `${emailHelpId} ${emailErrId}` : emailHelpId}
                    className="fb-input"
                  />
                  <span id={emailHelpId} className="fb-help">
                    Only used if you&apos;d like a reply.
                  </span>
                  {emailError && (
                    <span id={emailErrId} role="alert" className="fb-field-error">
                      {emailError}
                    </span>
                  )}
                </div>
              ) : (
                <p className="fb-reassurance">
                  Anonymous by default — no account or email needed.
                </p>
              )}
            </div>

            <div className="fb-hp" aria-hidden="true">
              <label htmlFor={hpId}>Website</label>
              <input
                id={hpId}
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            {formError && (
              <div role="status" className="fb-form-error">
                {formError}
              </div>
            )}

            <div className="fb-actions">
              <button
                type="submit"
                disabled={submitting}
                className="fb-btn-primary fb-submit-btn"
              >
                {submitting ? 'Sending…' : 'Send feedback'}
              </button>
            </div>
          </form>
        )}
        </dialog>
      )}
    </div>
  );
}

export default FeedbackWidget;
