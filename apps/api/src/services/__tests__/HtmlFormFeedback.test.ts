import {describe, expect, it} from 'vitest';
import {defaultFormFeedbackHtml, sanitizeFormFeedback} from '../../../../../packages/shared/src/form-feedback';

describe('sanitizeFormFeedback', () => {
  it('keeps only the success and error elements', () => {
    const raw = `<div data-merlin-success hidden style="color:#111">Pronto</div><script>alert(1)</script><p data-merlin-error hidden onclick="alert(1)">falhou</p>`;
    const result = sanitizeFormFeedback(raw, 'Ignorado');
    expect(result.usedFallback).toBe(false);
    expect(result.html).toContain('data-merlin-success');
    expect(result.html).toContain('data-merlin-error');
    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('onclick');
  });

  it('falls back when the model answer is not two feedback elements', () => {
    const result = sanitizeFormFeedback('aqui está uma div qualquer', 'Inscrição confirmada.');
    expect(result.usedFallback).toBe(true);
    expect(result.html).toBe(defaultFormFeedbackHtml('Inscrição confirmada.'));
    expect(result.html).toContain('Inscrição confirmada.');
    expect(result.html).not.toContain('<script');
  });

  it('hides feedback elements when the model omits the hidden attribute', () => {
    const raw = '<p data-merlin-success style="color:#111">Pronto</p><span data-merlin-error>falhou</span>';
    const result = sanitizeFormFeedback(raw, 'Ignorado');
    expect(result.usedFallback).toBe(false);
    expect(result.html).toMatch(/<p\b[^>]*\bhidden\b[^>]*>Pronto<\/p>/);
    expect(result.html).toMatch(/<span\b[^>]*\bhidden\b[^>]*>falhou<\/span>/);
  });

  it('strips event handlers written without a space', () => {
    const raw = '<p data-merlin-success hidden>ok<img/onerror=alert(1)></p><p data-merlin-error hidden></p>';
    const result = sanitizeFormFeedback(raw, 'Ignorado');
    expect(result.usedFallback).toBe(false);
    expect(result.html.toLowerCase()).not.toContain('onerror');
  });

  it('falls back when a feedback element nests the same tag', () => {
    const raw = '<div data-merlin-success hidden><div>inner</div></div><p data-merlin-error hidden></p>';
    const result = sanitizeFormFeedback(raw, 'Pronto');
    expect(result.usedFallback).toBe(true);
    expect(result.html).toBe(defaultFormFeedbackHtml('Pronto'));
  });

  it('adds hidden when the word only appears inside a style or class', () => {
    const raw =
      '<p data-merlin-success style="overflow:hidden" class="hidden-sm">ok</p><span data-merlin-error class="hidden-note">x</span>';
    const result = sanitizeFormFeedback(raw, 'Ignorado');
    expect(result.usedFallback).toBe(false);
    expect(hasHiddenAttribute(result.html, 'p')).toBe(true);
    expect(hasHiddenAttribute(result.html, 'span')).toBe(true);
  });

  it('removes a script tag rebuilt around another script tag', () => {
    const raw =
      '<p data-merlin-success hidden><scr<script></script>ipt>alert(1)</script></p><p data-merlin-error hidden></p>';
    const result = sanitizeFormFeedback(raw, 'Ignorado');
    expect(result.usedFallback).toBe(false);
    expect(result.html.toLowerCase()).not.toContain('script');
    expect(result.html).not.toContain('alert');
  });

  it('falls back when a feedback element contains an unclosed script', () => {
    const raw = '<p data-merlin-success hidden><script>alert(1)//</p><p data-merlin-error hidden></p>';
    const result = sanitizeFormFeedback(raw, 'Pronto');
    expect(result.usedFallback).toBe(true);
    expect(result.html).toBe(defaultFormFeedbackHtml('Pronto'));
    expect(result.html).not.toContain('<script');
  });

  it('falls back when a feedback element contains an unsafe tag or srcdoc', () => {
    const iframe =
      '<div data-merlin-success hidden><iframe src="https://evil.test"></iframe></div><p data-merlin-error hidden></p>';
    expect(sanitizeFormFeedback(iframe, 'Pronto').usedFallback).toBe(true);
    const srcdoc = '<p data-merlin-success hidden srcdoc="<b></b>">ok</p><p data-merlin-error hidden></p>';
    expect(sanitizeFormFeedback(srcdoc, 'Pronto').usedFallback).toBe(true);
    const svg = '<p data-merlin-success hidden><svg><g></g></svg></p><p data-merlin-error hidden></p>';
    expect(sanitizeFormFeedback(svg, 'Pronto').html).toBe(defaultFormFeedbackHtml('Pronto'));
  });
});

function hasHiddenAttribute(html: string, tag: string): boolean {
  const opening = html.match(new RegExp(`<${tag}\\b[^>]*>`, 'i'))?.[0] ?? '';
  const attrs = opening.replace(/"[^"]*"|'[^']*'/g, ' ');
  return /(?:^|[\s/])hidden(?:\s*=|\s|\/|>|$)/i.test(attrs);
}
