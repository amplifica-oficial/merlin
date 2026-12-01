import {defaultFormFeedbackHtml, FormSchemas, LandingPageAiSchemas} from '@merlin/shared';
import type {FormField, PuckData} from '@merlin/types';

import {network} from '../../../network';

import {hasFormBlock, readFormBlockHtml, stripImportIds, updateFormBlock, withMerlinForm} from './attach-form';
import {
  HTML_FORM_EMAIL_ATTR,
  HTML_FORM_EMAIL_VALUE,
  type DetectedHtmlField,
  type DetectedHtmlForm,
} from './detect-forms';

export interface HtmlFormDraftField extends DetectedHtmlField {
  originalOptions?: string[];
}

export type HtmlFormDraftMode = 'skip' | 'create' | 'link';

export interface HtmlFormDraft {
  importId: string;
  mode: HtmlFormDraftMode;
  name: string;
  slug: string;
  successMessage: string;
  redirectUrl: string;
  createSegment: boolean;
  existingPublicId?: string;
  emailName?: string;
  emailPlaceholder?: string;
  fields: HtmlFormDraftField[];
}

export function slugifyFormName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return slug || 'formulario';
}

export function draftsFromDetected(forms: DetectedHtmlForm[], pageName: string): HtmlFormDraft[] {
  const baseName = pageName.trim() || 'Formulário';
  const baseSlug = slugifyFormName(baseName);
  return forms.map((form, index) => {
    const suffix = forms.length > 1 ? `-${index + 1}` : '';
    return {
      importId: form.importId,
      mode: form.valid && !form.existingPublicId ? 'create' : 'skip',
      name: (forms.length > 1 ? `${baseName} ${index + 1}` : baseName).slice(0, 100),
      slug: `${baseSlug.slice(0, Math.max(1, 50 - suffix.length))}${suffix}`,
      successMessage: 'Inscrição confirmada.',
      redirectUrl: '',
      createSegment: false,
      existingPublicId: form.existingPublicId,
      emailName: form.emailName,
      emailPlaceholder: form.emailPlaceholder,
      fields: form.fields.map(field => ({
        ...field,
        options: field.options ? [...field.options] : undefined,
        originalOptions: field.options ? [...field.options] : undefined,
      })),
    };
  });
}

function optionsChanged(field: HtmlFormDraftField): boolean {
  if (field.type !== 'select') {
    return false;
  }
  return (field.options ?? []).join('\n') !== (field.originalOptions ?? []).join('\n');
}

function syncSelectOptions(select: Element, options: string[]) {
  const empty = Array.from(select.querySelectorAll('option')).find(
    option => !(option.getAttribute('value') ?? '').trim(),
  );
  const placeholder = empty?.textContent?.trim() || 'Selecione';
  select.innerHTML = '';
  const blank = select.ownerDocument.createElement('option');
  blank.setAttribute('value', '');
  blank.textContent = placeholder;
  select.appendChild(blank);
  for (const option of options) {
    const element = select.ownerDocument.createElement('option');
    element.setAttribute('value', option);
    element.textContent = option;
    select.appendChild(element);
  }
}

function assignMissingRadioValues(elements: Element[], options: string[]) {
  elements.forEach((element, index) => {
    if (element.tagName.toLowerCase() !== 'input') {
      return;
    }
    if ((element.getAttribute('type') || '').toLowerCase() !== 'radio') {
      return;
    }
    if ((element.getAttribute('value') || '').trim()) {
      return;
    }
    const option = options[index];
    if (option) {
      element.setAttribute('value', option);
    }
  });
}

export function applyDraftToFormHtml(html: string, fields: HtmlFormDraftField[], emailName?: string): string {
  const document = new DOMParser().parseFromString(`<form>${html}</form>`, 'text/html');
  const form = document.querySelector('form');
  if (!form) {
    return html;
  }

  // Resolve every control before renaming. A key like `a_b` must not also match `a-b` after it is rewritten.
  const fieldElements = fields.map(field => ({
    field,
    elements: Array.from(form.querySelectorAll(`[name="${CSS.escape(field.sourceName)}"]`)),
  }));
  const emailElements = emailName ? Array.from(form.querySelectorAll(`[name="${CSS.escape(emailName)}"]`)) : [];

  for (const {field, elements} of fieldElements) {
    for (const element of elements) {
      if (field.included) {
        element.removeAttribute('data-merlin-ignore');
      } else {
        // The control stays in the HTML, but it must not be submitted or block native validation.
        element.setAttribute('data-merlin-ignore', '');
        element.removeAttribute('required');
      }
      if (field.sourceName !== field.key) {
        element.setAttribute('name', field.key);
      }
    }
    if (field.options && (optionsChanged(field) || field.optionsTruncated)) {
      const select = elements.find(element => element.tagName.toLowerCase() === 'select');
      if (select) {
        syncSelectOptions(select, field.options);
      }
    }
    if (field.type === 'select' && field.options) {
      assignMissingRadioValues(elements, field.options);
    }
  }

  for (const element of emailElements) {
    element.setAttribute(HTML_FORM_EMAIL_ATTR, HTML_FORM_EMAIL_VALUE);
  }

  return form.innerHTML;
}

function includedFields(draft: HtmlFormDraft): FormField[] {
  return draft.fields
    .filter(field => field.included)
    .map(field => ({
      key: field.key,
      label: field.label.trim() || field.key,
      type: field.type,
      required: field.required,
      ...(field.placeholder ? {placeholder: field.placeholder} : {}),
      ...(field.type === 'select' ? {options: field.options ?? []} : {}),
    }));
}

function createPayload(draft: HtmlFormDraft) {
  const fields = includedFields(draft);
  return {
    name: draft.name.trim(),
    slug: draft.slug,
    fields,
    settings: {
      ...(draft.successMessage.trim() ? {successMessage: draft.successMessage.trim()} : {}),
      ...(draft.redirectUrl.trim() ? {redirectUrl: draft.redirectUrl.trim()} : {}),
      ...(draft.emailPlaceholder ? {emailPlaceholder: draft.emailPlaceholder} : {}),
      fieldOrder: ['$email', ...fields.map(field => field.key)],
    },
    enabled: true,
    createSegment: draft.createSegment,
  };
}

function assertCreateDrafts(drafts: HtmlFormDraft[]) {
  for (const draft of drafts) {
    if (draft.mode !== 'create') {
      continue;
    }
    const parsed = FormSchemas.create.safeParse(createPayload(draft));
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map(issue => {
          const path = issue.path.map(String).join('.');
          return path ? `${path}: ${issue.message}` : issue.message;
        })
        .join('; ');
      const name = draft.name.trim() || 'sem nome';
      throw new Error(`O formulário "${name}" está inválido. ${detail}`);
    }
  }
}

async function createMerlinForm(draft: HtmlFormDraft): Promise<{publicId: string}> {
  const payload = FormSchemas.create.parse(createPayload(draft));

  try {
    return await network.fetch<{publicId: string}, typeof FormSchemas.create>('POST', '/forms', payload);
  } catch (error) {
    if (!(error instanceof Error) || !/slug/i.test(error.message)) {
      throw error;
    }
    const suffix = Math.random().toString(36).slice(2, 6);
    const slug = `${draft.slug.slice(0, 44)}-${suffix}`.replace(/-+$/g, '');
    return network.fetch<{publicId: string}, typeof FormSchemas.create>('POST', '/forms', {
      ...payload,
      slug,
    });
  }
}

async function requestFormFeedback(
  formHtml: string,
  css: string,
  successMessage: string,
): Promise<{html: string; usedFallback: boolean}> {
  try {
    return await network.fetch<{html: string; usedFallback: boolean}, typeof LandingPageAiSchemas.formFeedback>(
      'POST',
      '/landing-pages/ai/form-feedback',
      {
        formHtml: formHtml.slice(0, 20_000),
        css: css.slice(0, 20_000),
        successMessage,
      },
    );
  } catch {
    return {html: defaultFormFeedbackHtml(successMessage), usedFallback: true};
  }
}

export async function bindHtmlForms(input: {
  data: PuckData;
  headHtml: string;
  drafts: HtmlFormDraft[];
  createdPublicIds: Record<string, string>;
  onProgress?: (message: string) => void;
}): Promise<{data: PuckData; createdPublicIds: Record<string, string>; warning?: string}> {
  assertCreateDrafts(input.drafts);

  let data = input.data;
  const createdPublicIds = {...input.createdPublicIds};
  const warnings: string[] = [];

  for (const draft of input.drafts) {
    if (draft.mode === 'skip') {
      continue;
    }

    if (!hasFormBlock(data, draft.importId)) {
      warnings.push('Um formulário detectado não virou um bloco próprio e não foi criado.');
      continue;
    }

    data = updateFormBlock(data, draft.importId, props => ({
      ...props,
      html: applyDraftToFormHtml(typeof props.html === 'string' ? props.html : '', draft.fields, draft.emailName),
    }));

    const html = readFormBlockHtml(data, draft.importId);
    let generated: string | undefined;
    if (!html.includes('data-merlin-success') || !html.includes('data-merlin-error')) {
      input.onProgress?.('Criando feedback de sucesso com IA…');
      const feedback = await requestFormFeedback(`<form>${html}</form>`, input.headHtml, draft.successMessage);
      generated = feedback.html;
      if (feedback.usedFallback) {
        warnings.push('A IA não gerou o feedback. Usamos uma mensagem padrão, no estilo da página.');
      }
    }

    let publicId = draft.mode === 'link' ? draft.existingPublicId : createdPublicIds[draft.importId];
    if (draft.mode === 'create') {
      input.onProgress?.('Criando formulário…');
      if (!publicId) {
        const created = await createMerlinForm(draft);
        publicId = created.publicId;
        createdPublicIds[draft.importId] = publicId;
        input.createdPublicIds[draft.importId] = publicId;
      }
    }

    if (!publicId) {
      continue;
    }

    input.onProgress?.('Vinculando formulário…');
    const linkedId = publicId;
    data = updateFormBlock(data, draft.importId, props =>
      withMerlinForm(props, linkedId, draft.successMessage, generated),
    );
  }

  return {
    data: stripImportIds(data),
    createdPublicIds,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  };
}
