import {Checkbox, Input, Label, Textarea} from '@merlin/ui';
import type {FormFieldType} from '@merlin/types';
import {useEffect, useRef, useState} from 'react';

import {FORM_FIELD_TYPE_OPTIONS, selectClassName} from '../formPreviewShared';
import {stripImportIds} from '../../lib/puck/html/import/attach-form';
import {
  bindHtmlForms,
  draftsFromDetected,
  type HtmlFormDraft,
  type HtmlFormDraftField,
} from '../../lib/puck/html/import/bind-forms';
import type {DetectedHtmlForm} from '../../lib/puck/html/import/detect-forms';
import type {HtmlImportResult} from '../../lib/puck/html/import/html-to-puck';
import type {PuckData} from '@merlin/types';

export interface ExistingHtmlForm {
  publicId: string;
  name: string;
  fields?: Array<{key: string; required?: boolean}>;
}

export function useHtmlFormDrafts(result: HtmlImportResult | null, pageName: string) {
  const [drafts, setDrafts] = useState<HtmlFormDraft[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const createdIds = useRef<Record<string, string>>({});

  useEffect(() => {
    setTouched(false);
    createdIds.current = {};
    setDrafts(result ? draftsFromDetected(result.forms, pageName.trim() || 'Formulário') : []);
    // Reseed only when a new HTML document is parsed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => {
    if (touched || !result) {
      return;
    }
    setDrafts(draftsFromDetected(result.forms, pageName.trim() || 'Formulário'));
  }, [pageName, result, touched]);

  const edit = (next: HtmlFormDraft[]) => {
    setTouched(true);
    setDrafts(next);
  };

  const bind = async (): Promise<{data: PuckData; warning?: string} | null> => {
    if (!result) {
      return null;
    }
    if (!drafts.some(draft => draft.mode !== 'skip')) {
      return {data: stripImportIds(result.data)};
    }
    const headHtml = typeof result.data.root.props?.headHtml === 'string' ? result.data.root.props.headHtml : '';
    const bound = await bindHtmlForms({
      data: result.data,
      headHtml,
      drafts,
      createdPublicIds: createdIds.current,
      onProgress: setProgress,
    });
    return bound;
  };

  return {drafts, setDrafts: edit, progress, bind, detected: result?.forms ?? []};
}

function updateDraft(drafts: HtmlFormDraft[], importId: string, patch: Partial<HtmlFormDraft>): HtmlFormDraft[] {
  return drafts.map(draft => (draft.importId === importId ? {...draft, ...patch} : draft));
}

const FIELD_KEY = /^[a-zA-Z][a-zA-Z0-9_]*$/;

function missingRequiredKeys(draft: HtmlFormDraft, existingForms: ExistingHtmlForm[] | undefined): string[] {
  if (draft.mode !== 'link' || !draft.existingPublicId || !existingForms) {
    return [];
  }
  const existing = existingForms.find(form => form.publicId === draft.existingPublicId);
  if (!existing?.fields) {
    return [];
  }
  const present = new Set(draft.fields.filter(field => field.included).map(field => field.key));
  return existing.fields
    .filter(field => field.required && field.key && !present.has(field.key))
    .map(field => field.key);
}

function fieldKeyMessage(draft: HtmlFormDraft, index: number): string | null {
  const field = draft.fields[index];
  if (!field?.included) {
    return null;
  }
  if (!FIELD_KEY.test(field.key) || field.key.length > 50) {
    return 'A key precisa começar com letra e ter só letras, números e _.';
  }
  if (field.key === 'email' || field.key === 'hp') {
    return 'Essa key é reservada.';
  }
  const duplicate = draft.fields.some(
    (other, otherIndex) => otherIndex !== index && other.included && other.key === field.key,
  );
  if (duplicate) {
    return 'Key repetida.';
  }
  return null;
}

function updateField(
  drafts: HtmlFormDraft[],
  importId: string,
  index: number,
  patch: Partial<HtmlFormDraftField>,
): HtmlFormDraft[] {
  return drafts.map(draft => {
    if (draft.importId !== importId) {
      return draft;
    }
    return {
      ...draft,
      fields: draft.fields.map((field, fieldIndex) => (fieldIndex === index ? {...field, ...patch} : field)),
    };
  });
}

export function HtmlFormReview({
  detected,
  drafts,
  onChange,
  progress,
  existingForms,
}: {
  detected: DetectedHtmlForm[];
  drafts: HtmlFormDraft[];
  onChange: (drafts: HtmlFormDraft[]) => void;
  progress?: string | null;
  existingForms?: ExistingHtmlForm[];
}) {
  if (detected.length === 0) {
    return null;
  }

  return (
    <div className="max-h-96 space-y-4 overflow-y-auto rounded-md border border-neutral-200 p-4">
      <div>
        <p className="font-medium text-neutral-900">Formulário no HTML</p>
        <p className="text-sm text-neutral-500">
          O visual do HTML não muda. Os campos abaixo viram um formulário do Merlin, ligado a este form.
        </p>
      </div>
      {progress ? <p className="text-sm text-neutral-700">{progress}</p> : null}
      {detected.map(form => {
        const draft = drafts.find(item => item.importId === form.importId);
        if (!draft) {
          return null;
        }
        const missingKeys = missingRequiredKeys(draft, existingForms);
        return (
          <div key={form.importId} className="space-y-3 border-t border-neutral-100 pt-3">
            {form.warning ? <p className="text-sm text-amber-700">{form.warning}</p> : null}
            {form.existingPublicId ? (
              <p className="text-sm text-neutral-600">
                Este formulário já está ligado ao Merlin ({form.existingPublicId}).
              </p>
            ) : null}
            {form.valid ? (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={draft.mode === 'create'}
                    onCheckedChange={checked =>
                      onChange(updateDraft(drafts, form.importId, {mode: checked === true ? 'create' : 'skip'}))
                    }
                  />
                  Criar formulário a partir deste HTML
                </label>
                {existingForms && existingForms.length > 0 ? (
                  <div className="space-y-1">
                    <Label>Ou usar um formulário existente</Label>
                    <select
                      className={selectClassName}
                      value={draft.mode === 'link' ? (draft.existingPublicId ?? '') : ''}
                      onChange={event => {
                        const publicId = event.target.value;
                        onChange(
                          updateDraft(drafts, form.importId, {
                            mode: publicId ? 'link' : 'create',
                            existingPublicId: publicId || form.existingPublicId,
                          }),
                        );
                      }}
                    >
                      <option value="">Criar um novo</option>
                      {existingForms.map(existing => (
                        <option key={existing.publicId} value={existing.publicId}>
                          {existing.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                {missingKeys.length > 0 ? (
                  <p className="text-sm text-amber-700">
                    Este formulário exige {missingKeys.join(', ')}, que não estão neste HTML. O envio vai falhar nesses
                    campos.
                  </p>
                ) : null}
                {draft.mode !== 'skip' ? (
                  <div className="space-y-3">
                    {draft.mode === 'create' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label>Nome</Label>
                          <Input
                            value={draft.name}
                            onChange={event => onChange(updateDraft(drafts, form.importId, {name: event.target.value}))}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>Slug</Label>
                          <Input
                            value={draft.slug}
                            onChange={event => onChange(updateDraft(drafts, form.importId, {slug: event.target.value}))}
                          />
                        </div>
                      </div>
                    ) : null}
                    <div className="space-y-1">
                      <Label>Mensagem de sucesso</Label>
                      <Input
                        value={draft.successMessage}
                        onChange={event =>
                          onChange(updateDraft(drafts, form.importId, {successMessage: event.target.value}))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Redirect URL (opcional)</Label>
                      <Input
                        value={draft.redirectUrl}
                        placeholder="https://"
                        onChange={event =>
                          onChange(updateDraft(drafts, form.importId, {redirectUrl: event.target.value}))
                        }
                      />
                    </div>
                    {draft.mode === 'create' ? (
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={draft.createSegment}
                          onCheckedChange={checked =>
                            onChange(updateDraft(drafts, form.importId, {createSegment: checked === true}))
                          }
                        />
                        Criar um segmento para este formulário
                      </label>
                    ) : null}
                    <div className="space-y-2">
                      {draft.fields.map((field, index) => {
                        const keyError = fieldKeyMessage(draft, index);
                        return (
                          <div
                            key={`${field.sourceName}-${index}`}
                            className="grid gap-2 rounded-md bg-neutral-50 p-2 sm:grid-cols-[auto_1fr_1fr_8rem_auto]"
                          >
                            <Checkbox
                              checked={field.included}
                              onCheckedChange={checked =>
                                onChange(updateField(drafts, form.importId, index, {included: checked === true}))
                              }
                              aria-label={`Incluir ${field.label}`}
                            />
                            <Input
                              value={field.label}
                              onChange={event =>
                                onChange(updateField(drafts, form.importId, index, {label: event.target.value}))
                              }
                            />
                            <Input
                              value={field.key}
                              onChange={event =>
                                onChange(updateField(drafts, form.importId, index, {key: event.target.value}))
                              }
                            />
                            <select
                              className={selectClassName}
                              value={field.type}
                              onChange={event =>
                                onChange(
                                  updateField(drafts, form.importId, index, {
                                    type: event.target.value as FormFieldType,
                                  }),
                                )
                              }
                            >
                              {FORM_FIELD_TYPE_OPTIONS.filter(option => option.value !== 'email').map(option => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            <label className="flex items-center gap-1 text-xs text-neutral-600">
                              <Checkbox
                                checked={field.required}
                                onCheckedChange={checked =>
                                  onChange(updateField(drafts, form.importId, index, {required: checked === true}))
                                }
                              />
                              Obrigatório
                            </label>
                            {field.type === 'select' ? (
                              <Textarea
                                className="sm:col-span-5"
                                value={(field.options ?? []).join('\n')}
                                onChange={event =>
                                  onChange(
                                    updateField(drafts, form.importId, index, {
                                      options: event.target.value
                                        .split('\n')
                                        .map(option => option.trim())
                                        .filter(Boolean)
                                        .slice(0, 42),
                                    }),
                                  )
                                }
                              />
                            ) : null}
                            {keyError ? <p className="text-xs text-red-600 sm:col-span-5">{keyError}</p> : null}
                          </div>
                        );
                      })}
                    </div>
                    {form.emailLabel ? (
                      <p className="text-xs text-neutral-500">
                        E-mail: {form.emailLabel}. Esse campo já é obrigatório.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
