function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function defaultFormFeedbackHtml(successMessage: string): string {
  const message = escapeHtml(successMessage.trim() || 'Inscrição confirmada.');
  return `<p data-merlin-success hidden style="margin-top:14px;color:inherit">${message}</p><p data-merlin-error hidden style="margin-top:14px;color:inherit"></p>`;
}

const UNSAFE_FEEDBACK = /<\s*(?:script|iframe|object|embed|style|link|meta|base|form|svg|math)\b|\bsrcdoc\s*=/i;

function stripDangerousHtml(html: string): string {
  let current = html;
  let previous = '';
  // Repeat so `<scr<script></script>ipt>` does not collapse back into a script tag.
  while (current !== previous) {
    previous = current;
    current = current
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/[\s/]+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript\s*:/gi, '');
  }
  return current;
}

function hasHiddenAttribute(attrs: string): boolean {
  const withoutQuoted = attrs.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ' ');
  return /(?:^|[\s/])hidden(?:\s*=|\s|\/|$)/i.test(withoutQuoted);
}

function ensureHidden(element: string): string {
  return element.replace(/^(<[a-z][a-z0-9]*)([^>]*)>/i, (match, start: string, attrs: string) => {
    if (hasHiddenAttribute(attrs)) {
      return match;
    }
    return `${start}${attrs} hidden>`;
  });
}

function nestsSameTag(element: string, tag: string): boolean {
  const opens = element.match(new RegExp(`<${tag}\\b`, 'gi'));
  return (opens?.length ?? 0) > 1;
}

export function extractFeedbackElement(
  html: string,
  attribute: 'data-merlin-success' | 'data-merlin-error',
): string | null {
  const pattern = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\b${attribute}\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'i');
  const match = stripDangerousHtml(html).match(pattern);
  const element = match?.[0];
  const tag = match?.[1];
  if (!element || !tag || nestsSameTag(element, tag) || UNSAFE_FEEDBACK.test(element)) {
    return null;
  }
  return ensureHidden(element);
}

/** Keeps only the success and error elements. Anything else, including scripts, is dropped. */
export function sanitizeFormFeedback(raw: string, successMessage: string): {html: string; usedFallback: boolean} {
  const success = extractFeedbackElement(raw, 'data-merlin-success');
  const error = extractFeedbackElement(raw, 'data-merlin-error');
  if (!success || !error) {
    return {html: defaultFormFeedbackHtml(successMessage), usedFallback: true};
  }
  return {html: `${success}${error}`, usedFallback: false};
}
