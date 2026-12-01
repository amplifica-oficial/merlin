import type {FormFieldType} from '@merlin/types';

import {OPAQUE_TAGS} from './opaque-tags';

export const HTML_FORM_IMPORT_ATTR = 'data-merlin-import-id';
export const HTML_FORM_ID_ATTR = 'data-merlin-form';
export const HTML_FORM_EMAIL_ATTR = 'data-merlin-field';
export const HTML_FORM_EMAIL_VALUE = 'email';
export const HTML_FORM_CUSTOM_FIELD_LIMIT = 20;
export const HTML_FORM_OPTIONS_LIMIT = 42;

const SKIPPED_INPUT_TYPES = new Set(['submit', 'button', 'reset', 'image', 'file', 'hidden']);
const DIRECT_TYPES = new Set<FormFieldType>(['text', 'email', 'number', 'tel', 'url', 'date', 'checkbox']);
const FIELD_KEY = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const OPAQUE_ANCESTOR = [...OPAQUE_TAGS].filter(tag => tag !== 'form').join(',');

export interface DetectedHtmlField {
  /** Original `name` in the imported HTML. Rewritten only when the form is created. */
  sourceName: string;
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
  /** The select had more options than a Merlin form accepts. Applying the draft drops the rest. */
  optionsTruncated?: boolean;
  included: boolean;
}

export interface DetectedHtmlForm {
  importId: string;
  index: number;
  existingPublicId?: string;
  hasSuccess: boolean;
  hasError: boolean;
  valid: boolean;
  warning?: string;
  emailLabel?: string;
  emailName?: string;
  emailPlaceholder?: string;
  fields: DetectedHtmlField[];
}

interface ControlGroup {
  name: string;
  elements: Element[];
  kind: 'radio' | 'single';
}

function clip(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.slice(0, max);
}

function inputType(element: Element): string {
  const tag = element.tagName.toLowerCase();
  if (tag === 'select' || tag === 'textarea') {
    return tag;
  }
  return (element.getAttribute('type') || 'text').toLowerCase();
}

function isSkipped(element: Element): boolean {
  return element.tagName.toLowerCase() === 'input' && SKIPPED_INPUT_TYPES.has(inputType(element));
}

function collectGroups(form: Element): ControlGroup[] {
  const groups: ControlGroup[] = [];
  const radios = new Map<string, ControlGroup>();
  const singles = new Set<string>();

  for (const element of form.querySelectorAll('input, select, textarea')) {
    if (isSkipped(element)) {
      continue;
    }
    const name = element.getAttribute('name')?.trim();
    if (!name) {
      continue;
    }
    if (inputType(element) === 'radio') {
      const existing = radios.get(name);
      if (existing) {
        existing.elements.push(element);
      } else {
        const group: ControlGroup = {name, elements: [element], kind: 'radio'};
        radios.set(name, group);
        groups.push(group);
      }
      continue;
    }
    if (singles.has(name)) {
      continue;
    }
    singles.add(name);
    groups.push({name, elements: [element], kind: 'single'});
  }

  return groups;
}

function emailScore(group: ControlGroup): number {
  const type = inputType(group.elements[0]!);
  const name = group.name.toLowerCase();
  if (type === 'email') {
    return 3;
  }
  if (name === 'email') {
    return 2;
  }
  if (name.includes('email')) {
    return 1;
  }
  return 0;
}

function controlLabel(element: Element, form: Element, fallback: string): string {
  const id = element.getAttribute('id');
  if (id) {
    const label = form.querySelector(`label[for="${CSS.escape(id)}"]`);
    const text = label?.textContent ? clip(label.textContent, 100) : '';
    if (text) {
      return text;
    }
  }
  const wrapping = element.closest('label');
  if (wrapping && form.contains(wrapping)) {
    const text = clip(wrapping.textContent ?? '', 100);
    if (text) {
      return text;
    }
  }
  const aria = element.getAttribute('aria-label');
  if (aria?.trim()) {
    return clip(aria, 100);
  }
  const placeholder = element.getAttribute('placeholder');
  if (placeholder?.trim()) {
    return clip(placeholder, 100);
  }
  return clip(fallback, 100) || 'Field';
}

function isRequired(elements: Element[]): boolean {
  return elements.some(element => element.hasAttribute('required'));
}

function placeholderOf(element: Element): string | undefined {
  const value = element.getAttribute('placeholder')?.trim();
  if (!value) {
    return undefined;
  }
  return clip(value, 200);
}

function optionValues(elements: Element[]): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const trimmed = value.trim().slice(0, 100);
    if (!trimmed || seen.has(trimmed) || values.length >= HTML_FORM_OPTIONS_LIMIT) {
      return;
    }
    seen.add(trimmed);
    values.push(trimmed);
  };

  for (const element of elements) {
    if (element.tagName.toLowerCase() === 'select') {
      for (const option of element.querySelectorAll('option')) {
        push(option.getAttribute('value') ?? option.textContent ?? '');
      }
      continue;
    }
    const value = element.getAttribute('value') || controlLabel(element, element.closest('form') ?? element, '');
    push(value);
  }

  return values;
}

function normalizeKey(name: string): string {
  let key = name
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!key || !/^[a-zA-Z]/.test(key)) {
    key = `field_${key}`.replace(/_+$/g, '');
  }
  key = key.slice(0, 50).replace(/_+$/g, '');
  if (!FIELD_KEY.test(key)) {
    return 'field';
  }
  return key;
}

function uniqueKey(base: string, used: Set<string>): string {
  const root = base.slice(0, 50);
  if (!used.has(root)) {
    used.add(root);
    return root;
  }
  for (let index = 2; index < 1000; index += 1) {
    const suffix = `_${index}`;
    const next = `${root.slice(0, 50 - suffix.length)}${suffix}`;
    if (!used.has(next)) {
      used.add(next);
      return next;
    }
  }
  return root;
}

function fieldType(group: ControlGroup): FormFieldType {
  if (group.kind === 'radio') {
    return 'select';
  }
  const element = group.elements[0]!;
  const tag = element.tagName.toLowerCase();
  if (tag === 'textarea') {
    return 'textarea';
  }
  if (tag === 'select') {
    return 'select';
  }
  const type = inputType(element);
  if (DIRECT_TYPES.has(type as FormFieldType) && type !== 'email') {
    return type as FormFieldType;
  }
  return 'text';
}

function detectOne(form: Element, index: number): DetectedHtmlForm {
  const importId = `html-form-${index}`;
  form.setAttribute(HTML_FORM_IMPORT_ATTR, importId);
  const existingPublicId = form.getAttribute(HTML_FORM_ID_ATTR)?.trim() || undefined;
  const groups = collectGroups(form);
  let emailGroup: ControlGroup | undefined;
  let bestScore = 0;
  for (const group of groups) {
    const score = emailScore(group);
    if (score > bestScore) {
      bestScore = score;
      emailGroup = group;
    }
  }

  const warnings: string[] = [];
  const nestedInOpaque = Boolean(OPAQUE_ANCESTOR && form.parentElement?.closest(OPAQUE_ANCESTOR));
  if (nestedInOpaque) {
    warnings.push('Este formulário está dentro de um elemento que o Merlin não separa, então ele não será criado.');
  }
  if (!emailGroup) {
    warnings.push('Este formulário não tem um campo de e-mail, então ele não será criado no Merlin.');
  }

  const used = new Set<string>(['email', 'hp']);
  if (emailGroup) {
    used.add(emailGroup.name);
    used.add(normalizeKey(emailGroup.name));
  }
  const fields: DetectedHtmlField[] = [];
  for (const group of groups) {
    if (group === emailGroup) {
      continue;
    }
    const type = fieldType(group);
    const options = type === 'select' ? optionValues(group.elements) : undefined;
    if (type === 'select' && (!options || options.length === 0)) {
      warnings.push(`O campo "${group.name}" não tem opções e foi ignorado.`);
      continue;
    }
    const rawOptions = type === 'select' ? optionValuesUncapped(group.elements) : 0;
    const optionsTruncated = type === 'select' && rawOptions > HTML_FORM_OPTIONS_LIMIT;
    if (optionsTruncated) {
      warnings.push(
        `O campo "${group.name}" tinha mais de ${HTML_FORM_OPTIONS_LIMIT} opções. As primeiras foram mantidas e as demais saem do HTML.`,
      );
    }
    const key = uniqueKey(normalizeKey(group.name), used);
    const element = group.elements[0]!;
    fields.push({
      sourceName: group.name,
      key,
      label: controlLabel(element, form, group.name),
      type,
      required: isRequired(group.elements),
      placeholder: group.kind === 'single' ? placeholderOf(element) : undefined,
      options,
      optionsTruncated: optionsTruncated || undefined,
      included: true,
    });
  }

  if (fields.length > HTML_FORM_CUSTOM_FIELD_LIMIT) {
    warnings.push(
      `Há ${fields.length} campos além do e-mail. O Merlin aceita ${HTML_FORM_CUSTOM_FIELD_LIMIT}; os demais ficam desmarcados.`,
    );
    fields.forEach((field, fieldIndex) => {
      field.included = fieldIndex < HTML_FORM_CUSTOM_FIELD_LIMIT;
    });
  }

  const emailElement = emailGroup?.elements[0];
  return {
    importId,
    index,
    existingPublicId,
    hasSuccess: Boolean(form.querySelector('[data-merlin-success]')),
    hasError: Boolean(form.querySelector('[data-merlin-error]')),
    valid: Boolean(emailGroup) && !nestedInOpaque,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
    emailLabel: emailElement ? controlLabel(emailElement, form, 'Email') : undefined,
    emailName: emailGroup?.name,
    emailPlaceholder: emailElement ? placeholderOf(emailElement) : undefined,
    fields,
  };
}

function optionValuesUncapped(elements: Element[]): number {
  let count = 0;
  for (const element of elements) {
    if (element.tagName.toLowerCase() === 'select') {
      for (const option of element.querySelectorAll('option')) {
        const value = (option.getAttribute('value') ?? option.textContent ?? '').trim();
        if (value) {
          count += 1;
        }
      }
      continue;
    }
    if ((element.getAttribute('value') || '').trim()) {
      count += 1;
    }
  }
  return count;
}

/**
 * Finds forms in a parsed document.
 * Adds `data-merlin-import-id` so the review can match each form later.
 * Field names and styling stay as they are until the user creates the form.
 */
export function detectHtmlForms(document: Document): DetectedHtmlForm[] {
  return Array.from(document.querySelectorAll('form')).map((form, index) => detectOne(form, index));
}
